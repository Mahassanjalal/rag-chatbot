# RAG Chatbot

A full-stack Retrieval-Augmented Generation (RAG) application. The API has been migrated from Django REST Framework to **Node.js 22, Express 5 and TypeScript**. The existing HTML/CSS/JavaScript frontend and PostgreSQL data model are retained.

## Features

- User registration, login and authenticated profile endpoints.
- Backward-compatible authentication for existing Django REST Framework tokens and Django PBKDF2 password hashes.
- PDF upload with file-size/type checks and asynchronous ingestion.
- PDF text extraction with page-level OCR fallback for scanned pages, overlapping token-aware chunking and embedding generation.
- Per-user vector retrieval through ChromaDB.
- Grounded Gemini answers with page-aware source labels.
- Chat history and deletion.
- Lexical and LLM-judged semantic RAG evaluation (faithfulness, context relevance and answer relevance).
- PostgreSQL persistence, Redis/BullMQ workers and Docker Compose.
- Liveness and dependency-readiness endpoints.

## Technology

| Area | Technology |
|---|---|
| API | Node.js 22, Express 5, TypeScript |
| Validation / security | Zod, Helmet, CORS, express-rate-limit |
| Database | PostgreSQL, Prisma |
| Queue | Redis, BullMQ |
| PDF | PDF.js |
| Embeddings | Transformers.js |
| Vector database | ChromaDB |
| Generation | Google Gemini |
| Tests | Vitest |
| Runtime | Docker Compose |

## Quick start with Docker

### 1. Configure secrets

Copy the root environment template and set strong values:

```bash
cp .env.example .env
```

Then copy the backend template:

```bash
cp backend/.env.example backend/.env
```

Update `backend/.env`:
- `DATABASE_URL`: use the same PostgreSQL user/password from the root `.env`; host must be `db`.
- `REDIS_URL`: use the same Redis password from the root `.env`; host must be `redis`.
- `JWT_SECRET`: generate a unique secret with at least 32 characters.
- `GEMINI_API_KEY`: add a valid Gemini API key.
- `CORS_ORIGIN`: set the exact frontend origin(s), comma-separated.
- `TRUST_PROXY_HOPS`: keep `0` when directly exposed; set the exact trusted reverse-proxy hop count (commonly `1`) when deployed behind a proxy so rate limiting uses the real client IP.

Do not commit either `.env` file.

### 2. Start the stack

```bash
docker compose up --build -d
docker compose ps
docker compose logs -f api worker
```

The API container runs `prisma migrate deploy`, then verifies the required legacy Django tables, columns and PostgreSQL types before starting the HTTP server. A schema mismatch stops startup rather than allowing a partially compatible database to serve requests. The worker starts only after the API readiness check succeeds.

- Frontend/API: http://localhost:8000
- Liveness: http://localhost:8000/health/
- Readiness: http://localhost:8000/health/ready/

Stop the stack without deleting persisted data:

```bash
docker compose down
```

Do not use `docker compose down -v` unless you intentionally want to delete PostgreSQL, Redis, ChromaDB and uploaded-file volumes.

## Local development

Start PostgreSQL, Redis and ChromaDB separately, then configure `backend/.env` with localhost service URLs.

```bash
cd backend
npm ci --legacy-peer-deps
npx prisma generate
npx prisma migrate deploy
npm run dev
```

In a second terminal:

```bash
cd backend
npm run worker:dev
```

Run validation:

```bash
cd backend
npx prisma validate
npx prisma generate
npm run build
npm test

For service-backed integration coverage, start PostgreSQL, Redis and ChromaDB, apply migrations, then run:

```bash
RUN_INTEGRATION_TESTS=true RUN_VECTOR_INTEGRATION_TESTS=true RUN_WORKER_INTEGRATION_TESTS=true RUN_OCR_INTEGRATION_TESTS=true npm run test:integration
```

## API contract

The trailing-slash routes used by the existing frontend are retained.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register/` | Register |
| POST | `/api/auth/login/` | Login |
| POST | `/api/auth/logout/` | Client logout |
| GET | `/api/auth/me/` | Current user |
| GET / POST | `/api/documents/` | List / upload PDF |
| GET | `/api/documents/:id/file/` | Download an owned PDF (authenticated) |
| GET / PUT / PATCH / DELETE | `/api/documents/:id/` | Read, replace/update and delete a document |
| POST | `/api/chat/` | Ask a document-grounded question |
| GET | `/api/chat/history/` | List recent chat messages |
| GET / DELETE | `/api/chat/:id/` | Read / delete a chat message |
| POST | `/api/evaluation/` | Run a basic evaluation |

Document upload uses multipart form data with a `file` field and optional `title`. The `file` response field points to the authenticated `/api/documents/:id/file/` download route; users can only download their own documents. Document `PATCH` accepts a title-only JSON update or multipart title/file replacement; `PUT` requires both title and a replacement PDF. Updates queue document reprocessing. Chat accepts JSON with a `question` string.

### Authentication compatibility

- Legacy clients may continue sending `Authorization: Token <DRF-token>`.
- New clients may send `Authorization: Bearer <JWT>`.
- The login/register response keeps the existing `token` property.
- Existing Django PBKDF2-SHA256 hashes are verified on login and upgraded to bcrypt after successful authentication.
- New JWTs carry a unique token ID (`jti`). Logout persists that ID in PostgreSQL, and authenticated requests reject revoked tokens until expiry. Expired revocation records are periodically pruned. JWTs issued before this change do not contain a `jti`; they remain valid until expiry and can only be logged out client-side. Legacy Django REST Framework tokens continue to be deleted server-side on logout.

## PostgreSQL schema and migrations

The Prisma schema maps the existing Django tables; it does not rename or drop them. Django 6.1 defaults to `BigAutoField`, so the mapped primary and foreign keys use PostgreSQL `BIGINT` / Prisma `BigInt`.

The initial Prisma migration is intentionally additive and idempotent:
- It creates the required tables when they do not exist (fresh Compose database).
- It leaves existing tables and rows untouched when run against a Django database.
- It does not drop tables, reset sequences, or rewrite passwords.

### Existing Django installation: safe cutover

1. **Back up first.** Take a consistent PostgreSQL backup and separately back up Django `MEDIA_ROOT` and the ChromaDB persistence directory.
2. Restore the backup into a staging PostgreSQL instance. Never test the first migration against production.
3. Compare the restored schema with the Django migration history and the models in `backend/prisma/schema.prisma`. Confirm the PK/FK columns are `BIGINT`, the table/column names match, and all expected evaluation tables exist.
4. Configure `DATABASE_URL` to point at the restored staging database.
5. Run `npx prisma migrate deploy` from `backend/`, then `npm run db:verify-schema`. The baseline uses `CREATE TABLE IF NOT EXISTS` so existing Django tables are preserved; the verifier checks required columns and types because that SQL alone cannot repair drift. Review the migration output and run `npx prisma migrate status`.
6. Test legacy DRF-token authentication, existing user login, document listing/download paths, chat history and deletion against staging.
7. Copy existing media files to the Node upload volume while preserving each database row's relative `file` path. For a local Django `MEDIA_ROOT` directory, start the Compose stack with the staging database configured, then copy its contents into the shared upload volume:
   ```bash
   docker compose cp ./media/. api:/app/backend/storage/
   docker compose exec -u root api chown -R node:node /app/backend/storage
   ```
   This preserves paths such as `documents/report.pdf` and grants the non-root API/worker user access. Confirm that every stored path resolves before switching traffic.
8. Rebuild the vector index into the new `document_chunks_v3` collection. The repository includes a paginated reindex command:
   ```bash
   docker compose exec api npm run reindex:documents -- --dry-run
   docker compose exec api npm run reindex:documents
   ```
   The first command previews affected documents; the second queues them for the running worker. You can restrict the run with `--user-id=<id>`. Monitor document status and worker logs until all eligible documents are processed. Validate SQL/vector chunk counts, user isolation, retrieval quality and citations before enabling the Node API for users.
9. Only after staging sign-off, schedule a production cutover with a final backup and rollback plan. Keep the Django deployment and original data volumes until the Node deployment is verified.

**Important:** the SQL migration is not a substitute for schema inspection. If your database has drifted from the checked-in Django migrations, reconcile that drift in staging first. Never run `prisma db push` or a destructive reset against production.

## Embedding and vector-index migration

The legacy Python service used FastEmbed with `snowflake/snowflake-arctic-embed-xs`. The Node implementation uses the model's documented Transformers.js inference contract: CLS pooling, normalized 384-dimensional vectors, and the query-only prefix `Represent this sentence for searching relevant passages: `. Document chunks are embedded without the query prefix. Model files are cached under `UPLOAD_DIR/model-cache` on the persistent upload volume so containers do not need to download the model on every restart.

The Node API defaults to a separate Chroma collection, `document_chunks_v3`. Keep the old collection intact. Reprocess and re-embed documents into the new collection, then compare:
- Total indexed chunks against SQL `documents_documentchunk`.
- Per-user retrieval isolation.
- Top-k relevance on a representative question set.
- Page numbers and source references in generated answers.
- Embedding output dimension against `EMBEDDING_DIMENSIONS`.
- Retrieval relevance using the same representative query set before and after migration; query/document prefixing and pooling must match the model's published recipe.

Do not point the Node service at the old collection until compatibility has been experimentally demonstrated. The new implementation deliberately uses a separate collection and requires a full reindex; it does not reuse vectors generated by the legacy FastEmbed pipeline.

## Background ingestion and recovery

Uploads are persisted in PostgreSQL and queued through BullMQ. The worker extracts page text, chunks and embeds it, persists chunk rows, then upserts deterministic chunk IDs into ChromaDB. Failed jobs are retried with exponential backoff and the document status is set to `failed` after a processing failure. Workers hold a database-backed processing token, renew a lease while embedding, and fence chunk/vector writes; a periodic recovery loop requeues documents whose lease expires after a worker crash.

PostgreSQL is the source of truth for document/chunk records; ChromaDB is a derived index. If indexing is interrupted, keep the source file and SQL rows, inspect the BullMQ failure, then requeue/reprocess the document. Do not delete the old vector collection as part of routine recovery.

## Known limitations

- OCR requires Poppler and Tesseract plus the configured language pack. Docker installs English OCR support; non-Docker deployments must install the same system packages.
- Ingestion now uses the embedding model's own Transformers.js tokenizer with configurable token chunk/overlap limits. This avoids word-count approximation, but model tokenizer behavior should still be verified against the deployed embedding model revision.
- Semantic RAG evaluation uses the configured Gemini model as an LLM judge. Scores are estimates, not calibrated ground truth; benchmark sets and human review are still required. It is not a full RAGAS or DeepEval implementation.
- JWTs issued before the `jti` rollout remain valid until their original expiry and cannot be retroactively revoked.
- Existing document media paths must be copied and validated during migration.
- Source references include document titles, document IDs, page numbers, chunk indexes and distances. Quoted evidence snippets are not currently returned to the frontend.

## Restored-database migration rehearsal

After restoring a copy of the Django PostgreSQL backup and copying the matching media directory into the configured `UPLOAD_DIR`, run the additive Prisma migrations and schema verifier, then run the read-only rehearsal:

```bash
cd backend
npm ci --legacy-peer-deps
npx prisma migrate deploy
npm run db:verify-schema
npm run build
npm run db:rehearse-migration
```

The rehearsal reports legacy table row counts, checks owner/document/evaluation references and document statuses, and verifies every stored document path resolves to an existing media file. It performs no writes. A passing result is a required staging gate, not evidence that production has been cut over. Keep the restored database and media snapshot unchanged for comparison, and record counts plus any exceptions before/after the rehearsal.

## Security and operations

- Keep PostgreSQL, Redis and ChromaDB on private networks; do not publish their ports in production.
- Use strong, unique secrets and TLS at the reverse proxy/load balancer.
- Restrict `CORS_ORIGIN` to trusted frontend origins.
- Configure persistent, tested backups for PostgreSQL, uploaded files and ChromaDB.
- Monitor API readiness, worker failures, queue depth, ingestion duration, Gemini errors and ChromaDB health.
- Review dependency updates and run CI before merging.
- Do not expose stack traces or secrets to clients; rotate credentials immediately if they are ever committed.
