import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { addVectors, deleteDocumentVectors, pingVectorStore, searchVectors } from "../ai/vector-store.js";

const enabled = process.env.RUN_VECTOR_INTEGRATION_TESTS === "true";
describe.skipIf(!enabled)("ChromaDB vector-store integration", () => {
  const documentId = randomUUID();
  const otherDocumentId = randomUUID();
  const userId = randomUUID();
  const otherUserId = randomUUID();
  const tokenA = randomUUID();
  const tokenB = randomUUID();
  const embedding = Array(384).fill(0.25);

  beforeAll(async () => {
    let ready = false;
    let lastError: unknown;
    for (let attempt = 0; attempt < 30; attempt++) {
      try { await pingVectorStore(); ready = true; break; }
      catch (error) {
        lastError = error;
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
    if (!ready) throw new Error("ChromaDB did not become ready for integration tests.", { cause: lastError });

    await addVectors([
      { id: randomUUID(), content: "first processing attempt", embedding, metadata: { user_id: userId, document_id: documentId, processing_token: tokenA } },
      { id: randomUUID(), content: "second processing attempt", embedding, metadata: { user_id: userId, document_id: documentId, processing_token: tokenB } },
      { id: randomUUID(), content: "another user's private content", embedding, metadata: { user_id: otherUserId, document_id: otherDocumentId, processing_token: randomUUID() } }
    ]);
  });

  afterAll(async () => {
    await deleteDocumentVectors(documentId).catch(() => undefined);
    await deleteDocumentVectors(otherDocumentId).catch(() => undefined);
  });

  it("filters results by user and deletes only vectors owned by the selected processing attempt", async () => {
    const before = await searchVectors(embedding, userId, 10);
    const beforeDocs = before.documents?.[0] ?? [];
    expect(beforeDocs).toContain("first processing attempt");
    expect(beforeDocs).toContain("second processing attempt");
    expect(beforeDocs).not.toContain("another user's private content");

    await deleteDocumentVectors(documentId, tokenA);
    const after = await searchVectors(embedding, userId, 10);
    const afterDocs = after.documents?.[0] ?? [];
    expect(afterDocs).not.toContain("first processing attempt");
    expect(afterDocs).toContain("second processing attempt");
  });
});
