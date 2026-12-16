import "dotenv/config";
import { z } from "zod";
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8000),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default("1d"),
  COOKIE_SECURE: z.string().default("false").transform(v => v === "true"),
  CORS_ORIGIN: z.string().default("http://localhost:8000"),
  UPLOAD_DIR: z.string().default("./storage"),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  OCR_ENABLED: z.string().default("true").transform(v => v === "true"),
  OCR_LANGUAGE: z.string().regex(/^[a-zA-Z0-9_+.-]+$/).default("eng"),
  OCR_DPI: z.coerce.number().int().min(100).max(300).default(180),
  OCR_MAX_PAGES: z.coerce.number().int().min(1).max(100).default(30),
  CHROMA_URL: z.string().default("http://localhost:8000"),
  CHROMA_COLLECTION: z.string().default("document_chunks_v3"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),
  EMBEDDING_MODEL: z.string().default("Snowflake/snowflake-arctic-embed-xs"),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(384),
  CHUNK_SIZE_TOKENS: z.coerce.number().int().min(32).max(480).default(384),
  CHUNK_OVERLAP_TOKENS: z.coerce.number().int().min(0).max(200).default(48),
  RETRIEVAL_TOP_K: z.coerce.number().int().positive().default(8),
  RETRIEVAL_MAX_DISTANCE: z.coerce.number().positive().default(1.2),
}).refine(v => v.CHUNK_OVERLAP_TOKENS < v.CHUNK_SIZE_TOKENS, {
  message: "CHUNK_OVERLAP_TOKENS must be smaller than CHUNK_SIZE_TOKENS",
  path: ["CHUNK_OVERLAP_TOKENS"]
});
export const env = schema.parse(process.env);
