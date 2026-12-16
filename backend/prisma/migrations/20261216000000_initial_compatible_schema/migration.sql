-- Baseline-compatible schema for a fresh Node deployment.
-- Every statement is idempotent so this can also be applied once to an existing
-- Django database: existing tables and data are left untouched.
CREATE TABLE IF NOT EXISTS "auth_user" (
  "id" BIGSERIAL PRIMARY KEY,
  "password" VARCHAR(128) NOT NULL,
  "last_login" TIMESTAMPTZ,
  "is_superuser" BOOLEAN NOT NULL DEFAULT FALSE,
  "username" VARCHAR(150) NOT NULL UNIQUE,
  "first_name" VARCHAR(150) NOT NULL DEFAULT '',
  "last_name" VARCHAR(150) NOT NULL DEFAULT '',
  "email" VARCHAR(254) NOT NULL DEFAULT '',
  "is_staff" BOOLEAN NOT NULL DEFAULT FALSE,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "date_joined" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "authtoken_token" (
  "key" VARCHAR(40) PRIMARY KEY,
  "created" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "user_id" BIGINT NOT NULL UNIQUE REFERENCES "auth_user"("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "documents_document" (
  "id" BIGSERIAL PRIMARY KEY,
  "title" VARCHAR(200) NOT NULL,
  "file" VARCHAR(100) NOT NULL,
  "file_type" VARCHAR(50) NOT NULL DEFAULT '',
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "user_id" BIGINT NOT NULL REFERENCES "auth_user"("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "documents_document_user_id_idx" ON "documents_document"("user_id");

CREATE TABLE IF NOT EXISTS "documents_documentchunk" (
  "id" BIGSERIAL PRIMARY KEY,
  "content" TEXT NOT NULL,
  "chunk_index" INTEGER NOT NULL CHECK ("chunk_index" >= 0),
  "page_number" INTEGER CHECK ("page_number" >= 0),
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "document_id" BIGINT NOT NULL REFERENCES "documents_document"("id") ON DELETE CASCADE,
  CONSTRAINT "unique_document_chunk" UNIQUE ("document_id", "chunk_index")
);
CREATE INDEX IF NOT EXISTS "documents_documentchunk_document_id_idx" ON "documents_documentchunk"("document_id");

CREATE TABLE IF NOT EXISTS "chat_chatmessage" (
  "id" BIGSERIAL PRIMARY KEY,
  "question" TEXT NOT NULL,
  "answer" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "user_id" BIGINT NOT NULL REFERENCES "auth_user"("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "chat_chatmessage_user_created_idx" ON "chat_chatmessage"("user_id", "created_at");

CREATE TABLE IF NOT EXISTS "evaluation_evaluationcase" (
  "id" BIGSERIAL PRIMARY KEY,
  "question" TEXT NOT NULL,
  "expected_answer" TEXT NOT NULL DEFAULT '',
  "expected_keywords" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "user_id" BIGINT NOT NULL REFERENCES "auth_user"("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "evaluation_evaluationcase_user_id_idx" ON "evaluation_evaluationcase"("user_id");

CREATE TABLE IF NOT EXISTS "evaluation_evaluationresult" (
  "id" BIGSERIAL PRIMARY KEY,
  "generated_answer" TEXT NOT NULL,
  "retrieved_chunks" INTEGER NOT NULL DEFAULT 0 CHECK ("retrieved_chunks" >= 0),
  "keyword_score" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "retrieval_score" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "evaluation_case_id" BIGINT NOT NULL REFERENCES "evaluation_evaluationcase"("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "evaluation_evaluationresult_case_idx" ON "evaluation_evaluationresult"("evaluation_case_id");
