import { pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";
import { env } from "../config/env.js";

let extractor: FeatureExtractionPipeline | undefined;
async function getExtractor() {
  // This model must produce the same vector dimension and compatible embedding space as the indexed collection.
  extractor ??= await pipeline("feature-extraction", env.EMBEDDING_MODEL, { dtype: "fp32" }) as FeatureExtractionPipeline;
  return extractor;
}
export async function embedText(text: string): Promise<number[]> {
  const model = await getExtractor();
  const output = await model(text, { pooling: "mean", normalize_embeddings: true });
  const vector = Array.from(output.data as Float32Array);
  if (vector.length !== env.EMBEDDING_DIMENSIONS) throw new Error(`Embedding dimension mismatch: expected ${env.EMBEDDING_DIMENSIONS}, got ${vector.length}`);
  return vector;
}
