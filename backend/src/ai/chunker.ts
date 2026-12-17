import { mkdir } from "node:fs/promises";
import path from "node:path";
import { AutoTokenizer, env as transformersEnv } from "@huggingface/transformers";
import { env } from "../config/env.js";
type Tokenizer = {
  encode(text: string): number[];
  decode(tokens: number[], options?: { skip_special_tokens?: boolean }): string;
};
let tokenizerPromise: Promise<Tokenizer> | undefined;
export async function getEmbeddingTokenizer(): Promise<Tokenizer> {
  tokenizerPromise ??= (async () => {
    transformersEnv.cacheDir = path.resolve(env.UPLOAD_DIR, "model-cache");
    await mkdir(transformersEnv.cacheDir, { recursive: true });
    return AutoTokenizer.from_pretrained(env.EMBEDDING_MODEL) as Promise<Tokenizer>;
  })();
  try { return await tokenizerPromise; }
  catch (error) { tokenizerPromise = undefined; throw error; }
}
/** Uses the embedding model's tokenizer so chunks respect its real token context. */
export function chunkTextByTokens(input: string, tokenizer: Tokenizer, size = env.CHUNK_SIZE_TOKENS, overlap = env.CHUNK_OVERLAP_TOKENS): string[] {
  if (!Number.isInteger(size) || size <= 0 || !Number.isInteger(overlap) || overlap < 0 || overlap >= size) {
    throw new Error("Invalid token chunk size or overlap.");
  }
  const normalized = input.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const ids = tokenizer.encode(normalized);
  const chunks: string[] = [];
  for (let start = 0; start < ids.length;) {
    const end = Math.min(start + size, ids.length);
    const chunk = tokenizer.decode(ids.slice(start, end), { skip_special_tokens: true }).trim();
    if (chunk) chunks.push(chunk);
    if (end === ids.length) break;
    start = end - overlap;
  }
  return chunks;
}
// Kept as a deterministic word-based helper for backwards-compatible callers.
export function chunkText(input: string, size = 180, overlap = 25): string[] {
  if (size <= 0 || overlap < 0 || overlap >= size) throw new Error("Invalid chunk size or overlap.");
  const words = input.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const chunks: string[] = [];
  for (let start = 0; start < words.length;) {
    const end = Math.min(start + size, words.length);
    chunks.push(words.slice(start, end).join(" "));
    if (end === words.length) break;
    start = end - overlap;
  }
  return chunks;
}
