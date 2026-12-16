import { Worker } from "bullmq";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { redis } from "../config/redis.js";
import { prisma } from "../config/prisma.js";
import { extractPdfPages } from "../ai/pdf.js";
import { chunkText } from "../ai/chunker.js";
import { embedText } from "../ai/embeddings.js";
import { addVectors, deleteDocumentVectors } from "../ai/vector-store.js";
import { resolveUploadPath } from "../shared/upload-path.js";
import {
  DOCUMENT_HEARTBEAT_MS,
  DOCUMENT_RECOVERY_INTERVAL_MS,
  staleDocumentCutoff
} from "../shared/document-lease.js";
import { documentQueue } from "./document-queue.js";

async function recoverStaleDocuments() {
  const cutoff = staleDocumentCutoff();
  const stale = await prisma.document.findMany({
    where: { status: "processing", updatedAt: { lt: cutoff } },
    orderBy: { updatedAt: "asc" },
    take: 100,
    select: { id: true }
  });

  for (const document of stale) {
    // The cutoff is part of the compare-and-swap: a live heartbeat wins this race.
    const reset = await prisma.document.updateMany({
      where: { id: document.id, status: "processing", updatedAt: { lt: cutoff } },
      data: { status: "pending", processingToken: null }
    });
    if (reset.count === 0) continue;

    try {
      await documentQueue.add(
        "process",
        { documentId: document.id.toString() },
        { jobId: `recover-${document.id}-${randomUUID()}` }
      );
      console.info("Recovered stale document job", document.id.toString());
    } catch (error) {
      await prisma.document.updateMany({
        where: { id: document.id, status: "pending", processingToken: null },
        data: { status: "failed" }
      }).catch(() => undefined);
      console.error("Could not requeue stale document", document.id.toString(), error);
    }
  }
}

const worker = new Worker("document-processing", async job => {
  const rawId = String(job.data.documentId);
  if (!/^\d+$/.test(rawId)) throw new Error("Invalid document id in queue payload.");
  const documentId = BigInt(rawId);
  const processingToken = randomUUID();

  // Only one worker can transition a document into processing. The token fences
  // all subsequent writes, including workers that resume after losing their lease.
  const claim = await prisma.document.updateMany({
    where: { id: documentId, status: { in: ["pending", "processed", "failed"] } },
    data: { status: "processing", processingToken, updatedAt: new Date() }
  });
  if (claim.count === 0) return;

  let leaseLost = false;
  let heartbeatInFlight = false;
  const renewLease = async () => {
    if (leaseLost) throw new Error("Document processing lease has been lost.");
    const renewed = await prisma.document.updateMany({
      where: { id: documentId, status: "processing", processingToken },
      data: { updatedAt: new Date() }
    });
    if (renewed.count !== 1) {
      leaseLost = true;
      throw new Error("Document processing lease has been lost.");
    }
  };

  const heartbeat = setInterval(() => {
    if (heartbeatInFlight || leaseLost) return;
    heartbeatInFlight = true;
    void renewLease()
      .catch(error => {
        leaseLost = true;
        console.error("Document lease heartbeat failed", documentId.toString(), error);
      })
      .finally(() => { heartbeatInFlight = false; });
  }, DOCUMENT_HEARTBEAT_MS);
  heartbeat.unref();

  try {
    const doc = await prisma.document.findFirst({
      where: { id: documentId, status: "processing", processingToken }
    });
    if (!doc) return;

    const bytes = await readFile(resolveUploadPath(doc.file));
    const pages = await extractPdfPages(bytes);
    const staged: Array<{ content: string; page: number; index: number; embedding: number[] }> = [];
    let index = 0;
    for (const page of pages) {
      for (const content of chunkText(page.text)) {
        await renewLease();
        staged.push({
          content,
          page: page.pageNumber,
          index: index++,
          embedding: await embedText(content)
        });
      }
    }
    if (!staged.length) throw new Error("PDF did not produce any text chunks.");

    await prisma.$transaction(async tx => {
      const ownsLease = await tx.document.updateMany({
        where: { id: documentId, status: "processing", processingToken },
        data: { updatedAt: new Date() }
      });
      if (ownsLease.count !== 1) throw new Error("Document processing lease has been lost.");
      await tx.documentChunk.deleteMany({ where: { documentId } });
      await tx.documentChunk.createMany({
        data: staged.map(item => ({
          documentId,
          content: item.content,
          chunkIndex: item.index,
          pageNumber: item.page,
          metadata: { page: item.page, source: doc.title }
        }))
      });
    });

    await renewLease();
    // Clear the previous generation only while this worker still owns the document.
    await deleteDocumentVectors(documentId.toString());
    const chunks = await prisma.documentChunk.findMany({
      where: { documentId },
      orderBy: { chunkIndex: "asc" }
    });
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
          chunk_index: item.index,
          processing_token: processingToken
        }
      };
    });

    for (let offset = 0; offset < vectors.length; offset += 100) {
      await renewLease();
      await addVectors(vectors.slice(offset, offset + 100));
      await renewLease();
    }

    const completed = await prisma.document.updateMany({
      where: { id: documentId, status: "processing", processingToken },
      data: { status: "processed", processingToken: null }
    });
    if (completed.count !== 1) throw new Error("Document processing lease was lost before completion.");
  } catch (error) {
    // Remove only vectors written by this attempt; never delete a newer worker's index.
    await deleteDocumentVectors(documentId.toString(), processingToken).catch(() => undefined);
    await prisma.document.updateMany({
      where: { id: documentId, status: "processing", processingToken },
      data: { status: "failed", processingToken: null }
    }).catch(() => undefined);
    throw error;
  } finally {
    clearInterval(heartbeat);
  }
}, { connection: redis, concurrency: 1 });

worker.on("failed", (job, error) => console.error("Document job failed", job?.id, error));
worker.on("error", error => console.error("Document worker error", error));
console.log("Document processing worker started.");

void recoverStaleDocuments().catch(error => console.error("Initial stale-job recovery failed", error));
const recoveryTimer = setInterval(() => {
  void recoverStaleDocuments().catch(error => console.error("Stale-job recovery failed", error));
}, DOCUMENT_RECOVERY_INTERVAL_MS);
recoveryTimer.unref();

async function shutdown(signal: string) {
  console.log(`${signal} received; closing document worker`);
  clearInterval(recoveryTimer);
  await worker.close();
  await documentQueue.close();
  await prisma.$disconnect();
  await redis.quit();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
