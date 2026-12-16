import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./config/prisma.js";
import { redis } from "./config/redis.js";
import { documentQueue } from "./queues/document-queue.js";
const server = app.listen(env.PORT, () => console.log(`RAG API listening on :${env.PORT}`));
const revokedTokenCleanup = setInterval(() => {
  void prisma.revokedToken.deleteMany({ where: { expiresAt: { lte: new Date() } } })
    .catch(error => console.error("Expired JWT revocation cleanup failed", error));
}, 60 * 60 * 1000);
revokedTokenCleanup.unref();
async function shutdown(signal: string) {
  console.log(`${signal} received; shutting down`);
  clearInterval(revokedTokenCleanup);
  server.close(async () => {
    try {
      await documentQueue.close(); await prisma.$disconnect(); await redis.quit(); process.exit(0);
    } catch (error) { console.error("Graceful shutdown failed", error); process.exit(1); }
  });
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
