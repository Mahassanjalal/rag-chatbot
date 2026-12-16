# RAG Chatbot

A full-stack Retrieval-Augmented Generation chatbot. The backend has been migrated from Django REST Framework/Python to **Node.js + Express + TypeScript**. The existing HTML/CSS/JavaScript frontend is retained.

## Stack

- Express 5 + TypeScript
- PostgreSQL + Prisma (mapped to the existing Django table names)
- Redis + BullMQ document-processing worker
- ChromaDB vector store
- Hugging Face Transformers.js embeddings
- PDF.js text extraction
- Google Gemini generation
- Docker Compose

## Run with Docker Compose

1. Copy the root `.env.example` to `.env` and set strong PostgreSQL and Redis passwords.
2. Copy `backend/.env.example` to `backend/.env`. Set `DATABASE_URL` and `REDIS_URL` to use the same credentials from step 1, set a unique JWT secret, and add your Gemini API key.
3. Back up your existing PostgreSQL database, media directory and ChromaDB persistence directory before cutover.
4. Build and start: `docker compose up --build`.
5. API: `http://localhost:8000`; liveness: `/health/`; readiness: `/health/ready/`.

For local development: `cd backend && npm install && npx prisma generate && npm run dev`. Run the worker in a second terminal using `npm run worker:dev`.

## API compatibility

Existing frontend paths are retained:

- `POST /api/auth/register/`, `POST /api/auth/login/`, `POST /api/auth/logout/`, `GET /api/auth/me/`
- `GET|POST /api/documents/`, `GET|DELETE /api/documents/:id/`
- `POST /api/chat/`, `GET /api/chat/history/`, `GET|DELETE /api/chat/:id/`
- `POST /api/evaluation/`

The API accepts both legacy `Authorization: Token <token>` and standard `Authorization: Bearer <jwt>` header formats. New sessions return a JWT in the existing `token` response property.

## Existing database and files

Prisma models map to the existing Django tables (`auth_user`, `documents_document`, `documents_documentchunk`, `chat_chatmessage`, and evaluation tables). This allows the existing relational data to be reused. Before cutover, restore a production backup into a staging database and validate the schema with `npx prisma db pull`; review the introspected schema before proceeding. Do not run `prisma db push` against production. Django PBKDF2 password hashes are verified at first login and upgraded to bcrypt after successful authentication.

Django media files must be copied into the configured Node upload directory. Preserve each row's `file` mapping and copy the referenced file bytes; do not delete the original media volume until document access and checksums have been verified.

## Embedding compatibility — mandatory before indexing

The old service used FastEmbed's `snowflake/snowflake-arctic-embed-xs`. The Node implementation loads the configured model through Transformers.js. Do not query the old Chroma collection with new vectors unless model revision, tokenizer, pooling, normalization and dimensions are verified identical. The new collection defaults to `document_chunks_v2`; verify the ONNX model and output dimensions, then reprocess/re-embed all documents into the new collection. The old collection should remain untouched until the new index is validated.

## Migration limitations to close before production

- OCR is not implemented; scanned/image-only PDFs return a clear extraction error.
- Evaluation currently provides basic keyword/retrieval metrics, not a full RAGAS/DeepEval suite.
- JWT logout is stateless; clients must discard the token. Add token revocation/refresh-token rotation if immediate server-side logout is required.
- Existing citations return document/page/chunk identifiers. Rich document titles and quoted evidence require a follow-up frontend contract change.

## Security and operations

Keep PostgreSQL, Redis and ChromaDB private to the Compose network. Use unique secrets, TLS at ingress, tested backups, monitoring and rate limits. Never commit `.env` files or production credentials.
