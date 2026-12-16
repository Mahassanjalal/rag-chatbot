# RAG Chatbot

A full-stack Retrieval-Augmented Generation chatbot. The backend is being migrated from Django REST Framework/Python to **Node.js + Express + TypeScript**. The existing HTML/CSS/JavaScript frontend is retained.

## Stack

- Express 5 + TypeScript
- PostgreSQL + Prisma (mapped to the existing Django table names)
- Redis + BullMQ document-processing worker
- ChromaDB vector store
- Hugging Face Transformers.js embeddings
- PDF.js text extraction
- Google Gemini generation
- Docker Compose

## Run locally

1. Copy `backend/.env.example` to `backend/.env`.
2. Set strong `JWT_SECRET`, `POSTGRES_PASSWORD`, and `REDIS_PASSWORD` values. Add `GEMINI_API_KEY`.
3. Ensure `DATABASE_URL` and `REDIS_URL` include the matching credentials.
4. Start services: `docker compose up --build`.
5. Generate Prisma client and validate the schema against the existing database:
   `docker compose exec api npx prisma db pull` (review the resulting schema before committing), then `docker compose exec api npx prisma generate`.
6. API: `http://localhost:8000`; liveness: `/health/`; readiness: `/health/ready/`.

For a local non-Docker run: `cd backend && npm install && npx prisma generate && npm run dev`. Start a worker separately with `npm run worker`.

## API compatibility

The existing frontend paths are retained:

- `POST /api/auth/register/`, `POST /api/auth/login/`, `POST /api/auth/logout/`, `GET /api/auth/me/`
- `GET|POST /api/documents/`, `GET|DELETE /api/documents/:id/`
- `POST /api/chat/`, `GET /api/chat/history/`, `GET|DELETE /api/chat/:id/`
- `POST /api/evaluation/`

The API accepts both legacy `Authorization: Token <token>` and standard `Authorization: Bearer <jwt>` header formats. New sessions return a JWT in the existing `token` response property.

## Database and file migration

Prisma models map to the existing Django tables (`auth_user`, `documents_document`, `documents_documentchunk`, `chat_chatmessage`, and evaluation tables). Back up PostgreSQL before cutover. Validate the mapped schema against a restored copy using `prisma db pull`; do not run `prisma db push` against production. Django PBKDF2 password hashes are verified at first login and upgraded to bcrypt after successful authentication.

Django media files must be copied into the configured Node upload directory, preserving a mapping from each document's `file` value. Do not delete the original media volume until checksums and document access have been verified.

## Embedding compatibility — important

The old service used FastEmbed's `snowflake/snowflake-arctic-embed-xs`. The Node implementation loads the configured model through Transformers.js. **Do not query the old Chroma collection with new vectors unless model revision, tokenizer, pooling, normalization, and dimensions are verified identical.** The default new collection is `document_chunks_v2`; after validating the ONNX model and vector dimensions, reprocess/re-embed all documents into that collection. The previous collection remains untouched for rollback.

## Known migration limitations to close before production

- OCR is not yet implemented. Image-only/scanned PDFs fail with a clear message; enable an OCR worker/service before accepting scanned PDFs.
- Evaluation endpoint currently provides basic keyword/retrieval metrics, not a full RAGAS/DeepEval suite.
- JWT logout is stateless: clients must discard the token. Add a revocation/refresh-token store before deployments requiring immediate server-side revocation.
- Existing source citations include document/page/chunk identifiers. Citation titles and quoted evidence can be added once the frontend contract is extended.

## Security and operations

Keep PostgreSQL, Redis and ChromaDB on private networks. Use unique secrets, TLS at the ingress, backups, rate limits, and monitoring. Never commit `.env` files or production credentials.
