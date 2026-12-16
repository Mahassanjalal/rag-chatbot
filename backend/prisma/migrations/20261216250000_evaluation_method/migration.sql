-- Record which evaluator produced the scores; legacy rows are marked lexical_only.
ALTER TABLE "evaluation_evaluationresult"
  ADD COLUMN IF NOT EXISTS "evaluation_method" VARCHAR(32) NOT NULL DEFAULT 'lexical_only';
