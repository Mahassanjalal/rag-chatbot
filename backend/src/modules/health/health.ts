import { Router } from "express";
import { prisma } from "../../config/prisma.js";
import { redis } from "../../config/redis.js";
import { pingVectorStore } from "../../ai/vector-store.js";
export const healthRouter = Router();
healthRouter.get("/health/", (_req, res) => res.json({ status: "ok" }));
healthRouter.get("/health/ready/", async (_req, res) => {
  const checks: Record<string,string> = {};
  try { await prisma.$queryRaw`SELECT 1`; checks.database = "ok"; } catch { checks.database = "error"; }
  try { await redis.ping(); checks.redis = "ok"; } catch { checks.redis = "error"; }
  try { await pingVectorStore(); checks.vectorStore = "ok"; } catch { checks.vectorStore = "error"; }
  const ready = Object.values(checks).every(value => value === "ok");
  res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "not_ready", checks });
});
