import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { env } from "../config/env.js";
import { resolveUploadPath } from "../shared/upload-path.js";
import { DOCUMENT_LEASE_MS } from "../shared/document-lease.js";

vi.mock("../ai/embeddings.js", () => ({
  embedText: vi.fn(async () => Array(384).fill(0.125))
}));
vi.mock("../ai/chunker.js", () => ({
  getEmbeddingTokenizer: vi.fn(async () => ({ encode: (text: string) => text.split(/\s+/).filter(Boolean), decode: (tokens: string[]) => tokens.join(" ") })),
  chunkTextByTokens: vi.fn((text: string) => text.trim() ? [text.trim()] : [])
}));

function createTextPdf(text: string): Buffer {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
  ];
  let source = "%PDF-1.4\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(source));
    source += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(source);
  source += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) source += `${String(offset).padStart(10, "0")} 00000 n \n`;
  source += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(source);
}

const enabled = process.env.RUN_WORKER_INTEGRATION_TESTS === "true";
describe.skipIf(!enabled)("document worker integration (PostgreSQL, Redis and ChromaDB)", () => {
  let prisma: typeof import("../config/prisma.js").prisma | undefined;
  let redis: typeof import("../config/redis.js").redis | undefined;
  let queue: typeof import("../queues/document-queue.js").documentQueue | undefined;
  let worker: typeof import("../queues/worker.js").worker | undefined;
  let userId: bigint | undefined;
  const documentIds: bigint[] = [];
  const storedFiles: string[] = [];
  let retryFile = "";

  beforeAll(async () => {
    const [db, redisModule, queueModule] = await Promise.all([
      import("../config/prisma.js"),
      import("../config/redis.js"),
      import("../queues/document-queue.js")
    ]);
    prisma = db.prisma;
    redis = redisModule.redis;
    queue = queueModule.documentQueue;
    const user = await prisma.user.create({
      data: { username: `worker-integration-${randomUUID()}`, email: `worker-${randomUUID()}@example.test`, password: "not-used-by-this-test" }
    });
    userId = user.id;
    await mkdir(env.UPLOAD_DIR, { recursive: true });

    const normalFile = `${randomUUID()}.pdf`;
    storedFiles.push(normalFile);
    await writeFile(resolveUploadPath(normalFile), createTextPdf("RAG worker integration test document with searchable content."));
    const normalDocument = await prisma.document.create({
      data: { userId: user.id, title: "Worker integration fixture", file: normalFile, fileType: "pdf", status: "pending" }
    });
    documentIds.push(normalDocument.id);

    const staleFile = `${randomUUID()}.pdf`;
    storedFiles.push(staleFile);
    await writeFile(resolveUploadPath(staleFile), createTextPdf("Recovered stale worker document content."));
    const staleDocument = await prisma.document.create({
      data: {
        userId: user.id, title: "Stale worker fixture", file: staleFile, fileType: "pdf",
        status: "processing", processingToken: randomUUID(),
        updatedAt: new Date(Date.now() - DOCUMENT_LEASE_MS - 5_000)
      }
    });
    documentIds.push(staleDocument.id);

    retryFile = `${randomUUID()}.pdf`;
    storedFiles.push(retryFile);
    const retryDocument = await prisma.document.create({
      data: { userId: user.id, title: "BullMQ retry fixture", file: retryFile, fileType: "pdf", status: "pending" }
    });
    documentIds.push(retryDocument.id);

    const workerModule = await import("../queues/worker.js");
    worker = workerModule.worker;
    await queue.add("process", { documentId: normalDocument.id.toString() }, { jobId: `worker-integration-${normalDocument.id}-${randomUUID()}` });
    await queue.add("process", { documentId: retryDocument.id.toString() }, { jobId: `worker-retry-${retryDocument.id}-${randomUUID()}` });
  });

  afterAll(async () => {
    if (worker) await worker.close();
    if (documentIds.length) {
      const { deleteDocumentVectors } = await import("../ai/vector-store.js");
      for (const id of documentIds) {
        await deleteDocumentVectors(id.toString()).catch(() => undefined);
        await prisma!.document.deleteMany({ where: { id } });
      }
    }
    for (const file of storedFiles) await unlink(resolveUploadPath(file)).catch(() => undefined);
    if (userId !== undefined) await prisma!.user.deleteMany({ where: { id: userId } });
    if (queue) await queue.close();
    if (prisma) await prisma.$disconnect();
    if (redis) await redis.quit();
  });

  it("ingests PDFs, recovers an expired lease and retries a transient BullMQ failure", async () => {
    const retryId = documentIds[2]!;
    let retryFailed = false;
    for (let attempt = 0; attempt < 120; attempt++) {
      const retryDoc = await prisma!.document.findUnique({ where: { id: retryId }, select: { status: true } });
      if (retryDoc?.status === "failed") { retryFailed = true; break; }
      if (retryDoc?.status === "processed") break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    expect(retryFailed).toBe(true);
    // The first attempt failed because the media file was temporarily unavailable.
    // Restore it before BullMQ's exponential-backoff retry is due.
    await writeFile(resolveUploadPath(retryFile), createTextPdf("Recovered after transient worker failure."));

    const finalStatuses: string[] = [];
    for (let attempt = 0; attempt < 160; attempt++) {
      const docs = await prisma!.document.findMany({ where: { id: { in: documentIds } }, select: { id: true, status: true } });
      finalStatuses.splice(0, finalStatuses.length, ...documentIds.map(id => docs.find(doc => doc.id === id)?.status ?? "missing"));
      if (finalStatuses.every(status => status === "processed")) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    expect(finalStatuses).toEqual(["processed", "processed", "processed"]);

    for (const id of documentIds) {
      const chunks = await prisma!.documentChunk.findMany({ where: { documentId: id } });
      expect(chunks).toHaveLength(1);
      const persisted = await prisma!.document.findUnique({ where: { id } });
      expect(persisted?.processingToken).toBeNull();
    }

    const normalChunks = await prisma!.documentChunk.findMany({ where: { documentId: documentIds[0] } });
    const { searchVectors } = await import("../ai/vector-store.js");
    const matches = await searchVectors(Array(384).fill(0.125), userId!.toString(), 20);
    expect(matches.documents?.[0]).toContain(normalChunks[0]!.content);
    const recoveredStale = await prisma!.document.findUnique({ where: { id: documentIds[1] } });
    expect(recoveredStale?.status).toBe("processed");
  }, 60_000);
});
