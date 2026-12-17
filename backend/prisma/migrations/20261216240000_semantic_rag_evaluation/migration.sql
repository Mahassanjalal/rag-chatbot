-- Nullable scores preserve historical evaluation rows without inventing retrospective judgments.
ALTER TABLE "evaluation_evaluationresult"
  ADD COLUMN IF NOT EXISTS "faithfulness" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "context_relevance" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "answer_relevance" DOUBLE PRECISION;
