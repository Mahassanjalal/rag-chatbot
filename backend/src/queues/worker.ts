import { Worker } from "bullmq";
import { readFile } from "node:fs/promises";
import { redis } from "../config/redis.js";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { extractPdfPages } from "../ai/pdf.js";
import { chunkText } from "../ai/chunker.js";
import { embedText } from "../ai/embeddings.js";
import { addVector, deleteDocumentVectors } from "../ai/vector-store.js";
import { resolveUploadPath } from "../shared/upload-path.js";

const worker = new Worker("document-processing", async job => {
  const rawId = String(job.data.documentId);
  if (!/^\d+$/.test(rawId)) throw new Error("Invalid document id in queue payload.");
  const documentId = BigInt(rawId);
  const doc = await prisma.document.findUnique({ where: { id: documentId } });
  if (!doc) return;
  await prisma.document.update({ where: { id: documentId }, data: { status: "processing" } });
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
    await deleteDocumentVectors(Number(documentId));
    const chunks = await prisma.documentChunk.findMany({ where: { documentId }, orderBy: { chunkIndex: "asc" } });
    for (const chunk of chunks) {
      const item = staged[chunk.chunkIndex]!;
      await addVector(chunk.id.toString(), chunk.content, item.embedding, {
        user_id: Number(doc.userId), document_id: Number(documentId), page: item.page, chunk_index: item.index
      });
    }
    await prisma.document.update({ where: { id: documentId }, data: { status: "processed" } });
  } catch (error) {
    await deleteDocumentVectors(Number(documentId)).catch(() => undefined);
    await prisma.document.update({ where: { id: documentId }, data: { status: "failed" } }).catch(() => undefined);
    throw error;
  }
}, { connection: redis, concurrency: 2 });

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
