import { pipeline } from "@huggingface/transformers";
import { env } from "../config/env.js";

let extractor: any;
async function getExtractor() {
  // Verify this model's ONNX output, tokenizer, pooling and normalization before indexing.
  extractor ??= await pipeline("feature-extraction", env.EMBEDDING_MODEL, { dtype: "fp32" });
  return extractor;
}
export async function embedText(text: string): Promise<number[]> {
  const model = await getExtractor();
  const output = await model(text, { pooling: "mean", normalize_embeddings: true });
  const vector = Array.from(output.data as Float32Array);
  if (vector.length !== env.EMBEDDING_DIMENSIONS) throw new Error(`Embedding dimension mismatch: expected ${env.EMBEDDING_DIMENSIONS}, got ${vector.length}`);
  return vector;
}
