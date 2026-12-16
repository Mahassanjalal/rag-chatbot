import { Worker } from "bullmq";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { redis } from "../config/redis.js";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { extractPdfPages } from "../ai/pdf.js";
import { chunkText } from "../ai/chunker.js";
import { embedText } from "../ai/embeddings.js";
import { addVector, deleteDocumentVectors } from "../ai/vector-store.js";

const worker = new Worker("document-processing", async job => {
  const documentId = Number(job.data.documentId);
  const doc = await prisma.document.findUnique({ where: { id: documentId } });
  if (!doc) return;
  await prisma.document.update({ where: { id: documentId }, data: { status: "processing" } });
  try {
    const bytes = await readFile(path.join(env.UPLOAD_DIR, path.basename(doc.file)));
    const pages = await extractPdfPages(bytes);
    const staged: Array<{ content: string; page: number; index: number; embedding: number[] }> = [];
    let index = 0;
    for (const page of pages) {
      for (const content of chunkText(page.text)) {
        staged.push({ content, page: page.pageNumber, index: index++, embedding: await embedText(content) });
      }
    }
    if (!staged.length) throw new Error("PDF did not produce any text chunks.");

    // Persist SQL chunks transactionally. Vector upserts use deterministic SQL chunk IDs and are retry-safe.
    await prisma.$transaction(async tx => {
      await tx.documentChunk.deleteMany({ where: { documentId } });
      await tx.documentChunk.createMany({
        data: staged.map(item => ({
          documentId, content: item.content, chunkIndex: item.index, pageNumber: item.page,
          metadata: { page: item.page, source: doc.title }
        }))
      });
    });

    await deleteDocumentVectors(documentId);
    const chunks = await prisma.documentChunk.findMany({ where: { documentId }, orderBy: { chunkIndex: "asc" } });
    for (const chunk of chunks) {
      const item = staged[chunk.chunkIndex]!;
      await addVector(String(chunk.id), chunk.content, item.embedding, {
        user_id: doc.userId, document_id: documentId, page: item.page, chunk_index: item.index
      });
    }
    await prisma.document.update({ where: { id: documentId }, data: { status: "processed" } });
  } catch (error) {
    // Remove any partially indexed vectors so retrieval cannot use an incomplete document.
    await deleteDocumentVectors(documentId).catch(() => undefined);
    await prisma.document.update({ where: { id: documentId }, data: { status: "failed" } }).catch(() => undefined);
    throw error;
  }
}, { connection: redis, concurrency: 2 });

worker.on("failed", (job, error) => console.error("Document job failed", job?.id, error));
console.log("Document processing worker started.");
