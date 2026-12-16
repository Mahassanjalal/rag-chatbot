import { ChromaClient } from "chromadb";
import { env } from "../config/env.js";

const client = new ChromaClient({ path: env.CHROMA_URL });
let collectionPromise: ReturnType<ChromaClient["getOrCreateCollection"]> | undefined;
async function collection() {
  collectionPromise ??= client.getOrCreateCollection({ name: env.CHROMA_COLLECTION, metadata: { "hnsw:space": "cosine" } });
  return collectionPromise;
}

export type VectorRecord = {
  id: string;
  content: string;
  embedding: number[];
  metadata: Record<string, string | number>;
};

export async function addVectors(vectors: VectorRecord[]) {
  if (!vectors.length) return;
  const c = await collection();
  await c.upsert({
    ids: vectors.map(vector => vector.id),
    documents: vectors.map(vector => vector.content),
    embeddings: vectors.map(vector => vector.embedding),
    metadatas: vectors.map(vector => vector.metadata)
  });
}

export async function deleteDocumentVectors(documentId: string, processingToken?: string) {
  const c = await collection();
  const where = processingToken
    ? { $and: [{ document_id: documentId }, { processing_token: processingToken }] }
    : { document_id: documentId };
  await c.delete({ where: where as any });
}

export async function searchVectors(embedding: number[], userId: string, topK: number) {
  const c = await collection();
  return c.query({ queryEmbeddings: [embedding], nResults: topK, where: { user_id: userId }, include: ["documents", "metadatas", "distances"] });
}

export async function pingVectorStore() { await client.heartbeat(); }
