import { ChromaClient } from "chromadb";
import { env } from "../config/env.js";

const client = new ChromaClient({ path: env.CHROMA_URL });
let collectionPromise: ReturnType<ChromaClient["getOrCreateCollection"]> | undefined;
async function collection() {
  collectionPromise ??= client.getOrCreateCollection({ name: env.CHROMA_COLLECTION, metadata: { "hnsw:space": "cosine" } });
  return collectionPromise;
}
export async function addVector(id: string, content: string, embedding: number[], metadata: Record<string, string | number>) {
  const c = await collection();
  await c.upsert({ ids: [id], documents: [content], embeddings: [embedding], metadatas: [metadata] });
}
export async function deleteDocumentVectors(documentId: number) {
  const c = await collection();
  await c.delete({ where: { document_id: documentId } });
}
export async function searchVectors(embedding: number[], userId: number, topK: number) {
  const c = await collection();
  return c.query({ queryEmbeddings: [embedding], nResults: topK, where: { user_id: userId }, include: ["documents", "metadatas", "distances"] });
}
export async function pingVectorStore() { await client.heartbeat(); }
