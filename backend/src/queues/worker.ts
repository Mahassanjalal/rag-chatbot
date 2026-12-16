import { Worker } from "bullmq";
import { readFile } from "node:fs/promises";
import { redis } from "../config/redis.js";
import { prisma } from "../config/prisma.js";
import { extractPdfPages } from "../ai/pdf.js";
import { chunkText } from "../ai/chunker.js";
import { embedText } from "../ai/embeddings.js";
import { addVectors, deleteDocumentVectors } from "../ai/vector-store.js";
import { resolveUploadPath } from "../shared/upload-path.js";

const worker = new Worker("document-processing", async job => {
  const rawId = String(job.data.documentId);
  if (!/^\d+$/.test(rawId)) throw new Error("Invalid document id in queue payload.");
  const documentId = BigInt(rawId);
  // Claim eligible states. A retry may reclaim "processing" after a worker crash;
  // stale processing records can also be recovered after the 30-minute lease window.
  const staleBefore = new Date(Date.now() - 30 * 60_000);
  const claim = await prisma.document.updateMany({
    where: {
      id: documentId,
      OR: [
        { status: { in: ["pending", "processed", "failed"] } },
        ...(job.attemptsMade > 0 ? [{ status: "processing" }] : []),
        { status: "processing", updatedAt: { lt: staleBefore } }
      ]
    },
    data: { status: "processing" }
  });
  if (claim.count === 0) {
    const current = await prisma.document.findUnique({ where: { id: documentId }, select: { status: true } });
    if (current?.status === "deleting") throw new Error("Document deletion is in progress; retrying the job.");
    if (current?.status === "processing") throw new Error("Another worker owns this document; retrying the job.");
    return; // The document was deleted or is in a terminal/unsupported state.
  }
  const doc = await prisma.document.findUnique({ where: { id: documentId } });
  if (!doc) return;
  try {
    const bytes = await readFile(resolveUploadPath(doc.file));
    const pages = await extractPdfPages(bytes);
    const staged: Array<{ content: string; page: number; index: number; embedding: number[] }> = [];
    let index = 0;
    for (const page of pages) {
      for (const content of chunkText(page.text)) {
        staged.push({ content, page: page.pageNumber, index: index++, embedding: await embedText(content) });
      }
    }
    if (!staged.length) throw new Error("PDF did not produce any text chunks.");

    await prisma.$transaction(async tx => {
      await tx.documentChunk.deleteMany({ where: { documentId } });
      await tx.documentChunk.createMany({
        data: staged.map(item => ({
          documentId, content: item.content, chunkIndex: item.index, pageNumber: item.page,
          metadata: { page: item.page, source: doc.title }
        }))
      });
    });

    // IDs remain decimal strings in Chroma; SQL remains the source of truth.
    await deleteDocumentVectors(documentId.toString());
    const chunks = await prisma.documentChunk.findMany({ where: { documentId }, orderBy: { chunkIndex: "asc" } });
    const vectors = chunks.map(chunk => {
      const item = staged[chunk.chunkIndex];
      if (!item) throw new Error(`Missing embedding for document chunk ${chunk.chunkIndex}.`);
      return {
        id: chunk.id.toString(),
        content: chunk.content,
        embedding: item.embedding,
        metadata: {
          user_id: doc.userId.toString(),
          document_id: documentId.toString(),
          document_title: doc.title,
          page: item.page,
          chunk_index: item.index
        }
      };
    });
    // Batch writes keep ChromaDB HTTP overhead bounded for large PDFs.
    for (let offset = 0; offset < vectors.length; offset += 100) {
      await addVectors(vectors.slice(offset, offset + 100));
    }

    // A failed upload enqueue or external deletion may have removed the row while this job ran.
    const stillProcessing = await prisma.document.findFirst({
      where: { id: documentId, status: "processing" },
      select: { id: true }
    });
    if (!stillProcessing) {
      await deleteDocumentVectors(documentId.toString());
      return;
    }
    await prisma.document.update({ where: { id: documentId }, data: { status: "processed" } });
  } catch (error) {
    await deleteDocumentVectors(documentId.toString()).catch(() => undefined);
    await prisma.document.update({ where: { id: documentId }, data: { status: "failed" } }).catch(() => undefined);
    throw error;
  }
}, { connection: redis, concurrency: 1 });

worker.on("failed", (job, error) => console.error("Document job failed", job?.id, error));
worker.on("error", error => console.error("Document worker error", error));
console.log("Document processing worker started.");

async function shutdown(signal: string) {
  console.log(`${signal} received; closing document worker`);
  await worker.close();
  await prisma.$disconnect();
  await redis.quit();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
