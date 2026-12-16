import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { redis } from "../config/redis.js";
import { documentQueue } from "../queues/document-queue.js";

const dryRun = process.argv.includes("--dry-run");
const userArg = process.argv.find(arg => arg.startsWith("--user-id="));
const userId = userArg ? BigInt(userArg.slice("--user-id=".length)) : undefined;
const runId = randomUUID();
const batchSize = 100;

async function main() {
  let lastId = 0n;
  let total = 0;
  let enqueued = 0;

  while (true) {
    const documents = await prisma.document.findMany({
      where: {
        id: { gt: lastId },
        ...(userId === undefined ? {} : { userId })
      },
      orderBy: { id: "asc" },
      take: batchSize,
      select: { id: true, file: true, title: true }
    });
    if (!documents.length) break;

    for (const document of documents) {
      total += 1;
      lastId = document.id;
      if (dryRun) {
        console.log(`[dry-run] would reindex #${document.id}: ${document.title} (${document.file})`);
        continue;
      }

      const claim = await prisma.document.updateMany({
        where: {
          id: document.id,
          OR: [
            { status: { in: ["pending", "processed", "failed"] } },
            { status: "processing", updatedAt: { lt: new Date(Date.now() - 30 * 60_000) } }
          ]
        },
        data: { status: "pending" }
      });
      if (claim.count === 0) {
        console.log(`[skip] document #${document.id} is currently processing or deleting`);
        continue;
      }
      try {
        await documentQueue.add(
          "process",
          { documentId: document.id.toString() },
          { jobId: `reindex-${runId}-${document.id}` }
        );
        enqueued += 1;
      } catch (error) {
        await prisma.document.updateMany({
          where: { id: document.id, status: "pending" },
          data: { status: "failed" }
        }).catch(() => undefined);
        throw error;
      }
    }
  }

  console.log(dryRun
    ? `Dry run complete: ${total} document(s) would be queued.`
    : `Reindex queued: ${enqueued}/${total} document(s). Run id: ${runId}`);
}

main()
  .catch(error => {
    console.error("Document reindex failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await documentQueue.close();
    await prisma.$disconnect();
    await redis.quit();
  });
