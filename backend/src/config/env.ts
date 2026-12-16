import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default("1d"),
  COOKIE_SECURE: z.string().default("false").transform(v => v === "true"),
  CORS_ORIGIN: z.string().default("http://localhost:8000"),
  UPLOAD_DIR: z.string().default("./storage"),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  CHROMA_URL: z.string().default("http://localhost:8001"),
  CHROMA_COLLECTION: z.string().default("document_chunks_v2"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),
  EMBEDDING_MODEL: z.string().default("Snowflake/snowflake-arctic-embed-xs"),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(384),
  RETRIEVAL_TOP_K: z.coerce.number().int().positive().default(8),
  RETRIEVAL_MAX_DISTANCE: z.coerce.number().positive().default(1.2),
  OCR_ENABLED: z.string().default("false").transform(v => v === "true")
});

export const env = schema.parse(process.env);
