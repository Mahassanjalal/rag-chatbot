import { mkdir } from "node:fs/promises";
import path from "node:path";
import { env as transformersEnv, pipeline } from "@huggingface/transformers";
import { env } from "../config/env.js";

const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";
let extractorPromise: Promise<any> | undefined;

async function getExtractor() {
  // Keep model files on the persistent upload volume; the container image remains stateless.
  transformersEnv.cacheDir = path.resolve(env.UPLOAD_DIR, "model-cache");
  await mkdir(transformersEnv.cacheDir, { recursive: true });
  // Share initialization across concurrent requests; the model is loaded once per process.
  extractorPromise ??= pipeline("feature-extraction", env.EMBEDDING_MODEL, { dtype: "fp32" });
  return extractorPromise;
}

export async function embedText(text: string, task: "query" | "document" = "document"): Promise<number[]> {
  const model = await getExtractor();
  const input = task === "query" ? `${QUERY_PREFIX}${text}` : text;
  const output = await model(input, { pooling: "cls", normalize: true });
  const vector = Array.from(output.data as Float32Array);
  if (vector.length !== env.EMBEDDING_DIMENSIONS) {
    throw new Error(`Embedding dimension mismatch: expected ${env.EMBEDDING_DIMENSIONS}, got ${vector.length}`);
  }
  return vector;
}
