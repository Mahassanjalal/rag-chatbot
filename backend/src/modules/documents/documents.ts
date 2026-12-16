import { Router } from "express";
import multer from "multer";
import { access, mkdir, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../shared/errors.js";
import { documentQueue } from "../../queues/document-queue.js";
import { deleteDocumentVectors } from "../../ai/vector-store.js";
import { resolveUploadPath } from "../../shared/upload-path.js";
import { serializeId } from "../../shared/serialize-id.js";

export const documentsRouter = Router();
const storage = multer.diskStorage({
  destination: async (_req, _file, cb) => {
    try { await mkdir(env.UPLOAD_DIR, { recursive: true }); cb(null, env.UPLOAD_DIR); }
    catch (error) { cb(error as Error, env.UPLOAD_DIR); }
  },
  filename: (_req, file, cb) => cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
});
const upload = multer({
  storage,
  limits: { fileSize: env.MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== "application/pdf" || path.extname(file.originalname).toLowerCase() !== ".pdf") {
      cb(new AppError("Only PDF files are supported.", 400));
      return;
    }
    cb(null, true);
  }
});
const parseId = (raw: string): bigint => {
  if (!/^\d+$/.test(raw)) throw new AppError("Invalid document id.", 400);
  return BigInt(raw);
};
const serializeDocument = (doc: any) => ({
  id: serializeId(doc.id),
  title: doc.title,
  file: `/api/documents/${doc.id}/file/`,
  file_type: doc.fileType,
  status: doc.status,
  created_at: doc.createdAt,
  updated_at: doc.updatedAt
});
async function removeStoredFile(storedPath: string) {
  try {
    await unlink(resolveUploadPath(storedPath));
  } catch {
    // The database row is authoritative; a missing/invalid legacy file must not undo a successful delete/update.
  }
}

documentsRouter.use(requireAuth);
documentsRouter.get("/", async (req, res) => {
  const documents = await prisma.document.findMany({
    where: { userId: req.user!.id }, orderBy: { createdAt: "desc" },
    include: { _count: { select: { chunks: true } } }
  });
  res.json(documents.map(({ _count, ...doc }) => ({ ...serializeDocument(doc), chunk_count: _count.chunks })));
});
documentsRouter.post("/", upload.single("file"), async (req, res) => {
  if (!req.file) throw new AppError("A PDF file is required.", 400);
  let createdDocumentId: bigint | undefined;
  try {
    const title = z.string().min(1).max(200).parse(req.body.title ?? req.file.originalname);
    const bytes = await readFile(req.file.path);
    if (bytes.subarray(0, 5).toString() !== "%PDF-") throw new AppError("The uploaded file is not a valid PDF.", 400);
    const doc = await prisma.document.create({
      data: { userId: req.user!.id, title, file: path.basename(req.file.path), fileType: "pdf", status: "pending" }
    });
    createdDocumentId = doc.id;
    await documentQueue.add("process", { documentId: doc.id.toString() }, { jobId: `document-${doc.id}` });
    res.status(202).json({ ...serializeDocument(doc), chunk_count: 0, message: "Document accepted for processing." });
  } catch (error) {
    if (createdDocumentId !== undefined) {
      await prisma.document.delete({ where: { id: createdDocumentId } }).catch(() => undefined);
      await deleteDocumentVectors(createdDocumentId.toString()).catch(() => undefined);
    }
    await unlink(req.file.path).catch(() => undefined);
    throw error;
  }
});
documentsRouter.get("/:id/file/", async (req, res, next) => {
  const id = parseId(req.params.id);
  const doc = await prisma.document.findFirst({ where: { id, userId: req.user!.id } });
  if (!doc) throw new AppError("Document not found.", 404);

  const filePath = resolveUploadPath(doc.file);
  try {
    await access(filePath);
  } catch {
    throw new AppError("Stored document file was not found.", 404, "DOCUMENT_FILE_NOT_FOUND");
  }

  const baseName = doc.title.replace(/\.pdf$/i, "").replace(/[^a-zA-Z0-9._-]+/g, "_");
  const downloadName = `${baseName}.pdf`;
  res.download(filePath, downloadName, error => {
    if (error && !res.headersSent) next(error);
  });
});

documentsRouter.get("/:id/", async (req, res) => {
  const id = parseId(req.params.id);
  const doc = await prisma.document.findFirst({
    where: { id, userId: req.user!.id }, include: { _count: { select: { chunks: true } } }
  });
  if (!doc) throw new AppError("Document not found.", 404);
  const { _count, ...rest } = doc;
  res.json({ ...serializeDocument(rest), chunk_count: _count.chunks });
});
async function updateDocument(req: import("express").Request, res: import("express").Response, requireFullReplacement: boolean) {
  const id = parseId(String(req.params.id));
  const existing = await prisma.document.findFirst({ where: { id, userId: req.user!.id } });
  if (!existing) throw new AppError("Document not found.", 404);

  let newFilePath: string | undefined;
  let preserveUploadedFile = false;
  try {
    const titleInput = req.body?.title === undefined
      ? undefined
      : z.string().min(1).max(200).parse(req.body?.title);
    if (requireFullReplacement && (!req.file || titleInput === undefined)) {
      throw new AppError("PUT requires both a title and a replacement PDF file.", 400);
    }
    if (!req.file && titleInput === undefined) {
      throw new AppError("Provide a title or replacement PDF file.", 400);
    }

    if (req.file) {
      const bytes = await readFile(req.file.path);
      if (bytes.subarray(0, 5).toString() !== "%PDF-") {
        throw new AppError("The uploaded file is not a valid PDF.", 400);
      }
      newFilePath = path.basename(req.file.path);
    }

    const update = await prisma.document.updateMany({
      where: { id, userId: req.user!.id, OR: [
        { status: { in: ["pending", "processed", "failed"] } },
        { status: "processing", updatedAt: { lt: new Date(Date.now() - 30 * 60_000) } }
      ] },
      data: {
        ...(titleInput === undefined ? {} : { title: titleInput }),
        ...(newFilePath === undefined ? {} : { file: newFilePath, fileType: "pdf" }),
        status: "pending"
      }
    });
    if (update.count === 0) {
      throw new AppError("Document is currently being processed or deleted. Retry the update later.", 409, "DOCUMENT_BUSY");
    }

    const updated = await prisma.document.findUnique({
      where: { id },
      include: { _count: { select: { chunks: true } } }
    });
    if (!updated) throw new AppError("Document not found.", 404);

    try {
      await documentQueue.add(
        "process",
        { documentId: id.toString() },
        { jobId: `document-${id}-reprocess-${randomUUID()}` }
      );
    } catch (error) {
      const rollback = await prisma.document.updateMany({
        where: { id, status: "pending" },
        data: { title: existing.title, file: existing.file, fileType: existing.fileType, status: existing.status }
      }).catch(() => ({ count: 0 }));
      // An already queued worker may have claimed the new file before the queue call failed.
      if (rollback.count === 0 && req.file) preserveUploadedFile = true;
      throw error;
    }

    if (newFilePath) {
      await removeStoredFile(existing.file);
    }
    const { _count, ...doc } = updated;
    res.status(202).json({
      ...serializeDocument(doc),
      chunk_count: _count.chunks,
      message: "Document update accepted; reprocessing has been queued."
    });
  } catch (error) {
    if (req.file && !preserveUploadedFile) await unlink(req.file.path).catch(() => undefined);
    throw error;
  }
}

documentsRouter.patch("/:id/", upload.single("file"), async (req, res) => {
  await updateDocument(req, res, false);
});
documentsRouter.put("/:id/", upload.single("file"), async (req, res) => {
  await updateDocument(req, res, true);
});

documentsRouter.delete("/:id/", async (req, res) => {
  const id = parseId(req.params.id);
  const claim = await prisma.document.updateMany({
    where: { id, userId: req.user!.id, OR: [
        { status: { in: ["pending", "processed", "failed"] } },
        { status: "processing", updatedAt: { lt: new Date(Date.now() - 30 * 60_000) } }
      ] },
    data: { status: "deleting" }
  });
  if (claim.count === 0) {
    const exists = await prisma.document.findFirst({ where: { id, userId: req.user!.id }, select: { id: true } });
    if (!exists) throw new AppError("Document not found.", 404);
    throw new AppError("Document is currently being processed. Retry deletion when processing finishes.", 409, "DOCUMENT_BUSY");
  }

  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) throw new AppError("Document not found.", 404);
  try {
    // The deleting state prevents a queued worker from claiming this document.
    await deleteDocumentVectors(id.toString());
    await prisma.document.delete({ where: { id } });
    await removeStoredFile(doc.file);
    res.status(204).end();
  } catch (error) {
    await prisma.document.updateMany({
      where: { id, status: "deleting" },
      data: { status: doc.status }
    }).catch(() => undefined);
    throw error;
  }
});
