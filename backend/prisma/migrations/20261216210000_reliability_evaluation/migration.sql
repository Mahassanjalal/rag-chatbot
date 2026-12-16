-- Additive migration: processing_token fences concurrent ingestion workers.
ALTER TABLE "documents_document"
  ADD COLUMN IF NOT EXISTS "processing_token" VARCHAR(36);

-- Persist a real lexical answer-quality metric; existing results remain valid at 0.
ALTER TABLE "evaluation_evaluationresult"
  ADD COLUMN IF NOT EXISTS "answer_token_f1" DOUBLE PRECISION NOT NULL DEFAULT 0;

ALTER TABLE "evaluation_evaluationresult"
  ADD COLUMN IF NOT EXISTS "answer_exact_match" BOOLEAN NOT NULL DEFAULT FALSE;
