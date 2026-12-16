import { Redis } from "ioredis";
import { env } from "./env.js";
export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
  tls: env.REDIS_URL.startsWith("rediss://") ? {} : undefined
});
