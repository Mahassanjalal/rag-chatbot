import { Queue } from "bullmq";
import { redis } from "../config/redis.js";
export const documentQueue = new Queue("document-processing", { connection: redis, defaultJobOptions: {
  attempts: 4, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: 500, removeOnFail: 1000
} });
