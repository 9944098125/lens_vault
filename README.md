# LensVault

**LensVault** is a privacy-first document intelligence SaaS platform designed to let users securely upload their own documents, index them, and ask AI questions grounded strictly in their own data with verifiable source citations.

> **Current Status:** Production-Hardened Full-Stack Application. Authentication (HTTP-only JWT sessions, rotation, reuse detection, CSRF), private document upload & ZIP-bomb/magic-byte validation, PDF/DOCX extraction, structure-aware chunking, embedding generation, Atlas `$vectorSearch` retrieval, grounded RAG Q&A with verified citations, persisted multi-turn conversations, live dashboard summary, security headers, health/readiness probes, and Playwright end-to-end tests are implemented and verified. External deployment requires a valid `AI_API_KEY` and deploying `apps/backend/config/atlas-vector-search-index.json` on MongoDB Atlas.

---

## Core Architectural Priorities

- **Data Privacy & Strict User Isolation**: Every document, version, chunk, embedding, and conversation is strictly scoped to its authenticated owner.
- **Evidence-Based AI Responses**: Answers must be grounded in retrieved chunks with explicit source and page citations, or state clearly when evidence is insufficient.
- **Prompt Injection Defense**: Uploaded documents are treated strictly as untrusted data, isolated from system instructions.
- **Reliable Processing & Versioning**: Explicit document states (`uploading`, `processing`, `ready`, `failed`, `deleting`, `deleted`) and versioned retrieval isolation.
- **Complete Deletion**: Deletion workflows are designed to remove original files, extracted text, chunks, embeddings, and metadata.

---

## Technology Stack

### Monorepo & Tooling

- **pnpm workspaces** (`pnpm@12.18.0`, Corepack-compatible)
- **Node.js** (`>=22.0.0`)
- **TypeScript** (`^5.9.3`, strict mode)
- **ESLint 9** (flat config), **Prettier**, **Husky**, **lint-staged**, **Commitlint**
- **Vitest**, **Supertest**, **Playwright**

### Frontend (`apps/frontend`)

- **Next.js 16** (App Router) & **React 19**
- **Tailwind CSS v4** & **shadcn/ui** (`lucide-react`)
- **TanStack React Query**, **Axios**, **React Hook Form**, **Zod**
- **next-themes**, **Sonner**, **date-fns**, **clsx**, **tailwind-merge**, **class-variance-authority**

### Backend (`apps/backend`)

- **Express 5** & **TypeScript**
- **MongoDB** & **Mongoose** (prepared for MongoDB Atlas Vector Search)
- **Zod**, **jose** (JWT), **bcryptjs**, **cookie-parser**, **cors**, **helmet**, **express-rate-limit**
- **multer**, **pino** & **pino-http**, **dotenv**
- **OpenAI SDK**, **pdfjs-dist**, **mammoth** (prepared for upcoming ingestion & RAG tasks)

### Shared Packages (`packages/*`)

- `@lensvault/shared`: Shared TypeScript types, Zod schemas, enums, constants, and `SharedAppError`
- `@lensvault/typescript-config`: Base, Next.js, and Node.js TypeScript presets
- `@lensvault/eslint-config`: Base, Node.js, and Next.js ESLint flat configs

---

## Monorepo Structure

```text
lensvault/
├── apps/
│   ├── frontend/           # Next.js App Router frontend
│   └── backend/            # Express.js TypeScript backend
├── packages/
│   ├── shared/             # Shared schemas, types, enums, constants, errors
│   ├── typescript-config/  # Shared tsconfig presets
│   └── eslint-config/      # Shared ESLint flat configs
├── .agent/rules/           # Antigravity workspace rules
├── .husky/                 # Git pre-commit and commit-msg hooks
├── docs/                   # Architecture, API, DB, security, and dev docs
├── AGENTS.md               # Primary AI agent instructions
├── commitlint.config.js    # Conventional Commits enforcement
├── eslint.config.js        # Root ESLint configuration
├── pnpm-workspace.yaml     # Workspace definition
└── package.json            # Root orchestration scripts
```

---

## Prerequisites

- **Node.js**: `>=22.0.0` (recommended: active LTS `22.x` or `24.x`)
- **pnpm**: `>=10.0.0` (configured via `"packageManager": "pnpm@12.18.0"`; enable Corepack with `corepack enable` where available, or install `pnpm` globally)
- **MongoDB**: Local MongoDB (`mongodb://localhost:27017`) or MongoDB Atlas cluster

---

## Installation & Environment Setup

1. **Install workspace dependencies:**

   ```bash
   pnpm install
   ```

2. **Configure environment files:**

   Create `apps/frontend/.env` (`NEXT_PUBLIC_API_URL`, optional `NEXT_PUBLIC_MAX_FILE_SIZE_BYTES` defaulting to `10485760` = 10 MiB to match backend `MAX_FILE_SIZE`) and `apps/backend/.env` (`PORT`, `NODE_ENV`, `CLIENT_URL`, `MONGODB_URI`/`MONGO_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ACCESS_TOKEN_EXPIRY`, `REFRESH_TOKEN_EXPIRY`, `AI_API_KEY`, `AI_BASE_URL`, `UPLOAD_DIR`, `MAX_FILE_SIZE`). Never commit `.env` files.

   Generate cryptographically strong JWT secrets (64+ bytes hex) before production deployment:

   ```bash
   openssl rand -hex 64
   ```

   **Local vs. Production Cookie Behavior:** Locally (`NODE_ENV=development`), auth cookies (`lv_access_token`, `lv_refresh_token`, `lv_csrf_token`) use `SameSite=Lax` and `Secure=false` over `http://localhost`. In production (`NODE_ENV=production`), `Secure=true` is enforced over HTTPS; if frontend and API are deployed on separate origins, configure `COOKIE_SAME_SITE=none` over HTTPS alongside `CLIENT_URL`.

3. **Register and sign in locally:**
   Start both apps with `pnpm dev`, open `http://localhost:3000/signup` to create an account (redirecting to `/dashboard`), or sign in at `http://localhost:3000/login`.

### Frontend Application Routes & Navigation

- **Public Routes**:
  - `/` — Landing page (_"Your documents. Your answers. Always grounded."_)
  - `/login` — Sign-in page (`(auth)` route group; redirects authenticated users to `/dashboard`)
  - `/signup` — Registration page (`(auth)` route group; redirects authenticated users to `/dashboard`)
- **Authenticated Workspace Routes** (`(dashboard)` shell with collapsible `AppSidebar`, mobile drawer, `AppHeader`, theme switcher, and `UserMenu`):
  - `/dashboard` — Personalized welcome, workspace overview cards, recent activity empty/data states, and quick actions
  - `/documents` — Document management UI: search, file-type/status filters, sort controls, responsive table/cards, pagination UI, metadata inspection dialog (`DocumentDetailsDialog`), PDF/DOCX validation & drag-and-drop upload dialog (`DocumentUploadDialog`), and delete confirmation (`DeleteDocumentDialog`) gated honestly by backend API capabilities (`DOCUMENTS_API_CAPABILITIES`)
  - `/chat` — Grounded AI chat workspace foundation (conversation history sidebar, document context selector, message/citation display, and composer)
  - `/settings` — Read-only authenticated profile details, Light/Dark/System appearance controls, and logout / logout-all session management

---

## Development and Verification

### Development

```bash
pnpm dev             # Build @lensvault/shared and run shared watcher + frontend + backend concurrently
pnpm dev:frontend    # Run Next.js frontend only (http://localhost:3000)
pnpm dev:backend     # Run Express backend only (http://localhost:5050)
pnpm clean      # Remove build artifacts and caches across all workspaces
```

### Full Monorepo Verification

Run the complete verification pipeline (Prettier formatting check, ESLint with zero warnings allowed, TypeScript type checking, all workspace tests, and production builds):

```bash
pnpm verify
```

Individual monorepo verification stages:

```bash
pnpm format:check  # Check formatting across all supported files
pnpm format        # Format supported files with Prettier
pnpm lint          # Lint root configs and all workspaces (--max-warnings=0)
pnpm lint:fix      # Auto-fix ESLint issues across root and workspaces
pnpm typecheck     # Build @lensvault/shared and run tsc / next typegen checks
pnpm test          # Run Vitest unit and integration tests across all workspaces
pnpm build         # Build all workspaces in dependency order
pnpm test:e2e      # Run Playwright end-to-end tests in apps/frontend
```

### Individual Workspace Verification

Verify a single workspace without building or testing unrelated apps:

```bash
# Frontend (apps/frontend)
pnpm verify:frontend     # Prettier + ESLint + next typegen/tsc + Vitest + next build
pnpm lint:frontend
pnpm typecheck:frontend
pnpm test:frontend
pnpm build:frontend

# Backend (apps/backend)
pnpm verify:backend      # Prettier + ESLint + tsc + Vitest/Supertest + tsc build
pnpm lint:backend
pnpm typecheck:backend
pnpm test:backend
pnpm build:backend

# Shared contracts (packages/shared)
pnpm verify:shared  # Prettier + ESLint + tsc --noEmit + Vitest + tsc build
```

> **Test Environment Isolation:** Backend Vitest suites (`apps/backend/tests/setup.ts`) force `NODE_ENV=test` against isolated local `mongodb://127.0.0.1:27017/lensvault_test`; Playwright end-to-end tests (`pnpm test:e2e`) launch `apps/backend/tests/e2e-server.ts` against isolated `mongodb://127.0.0.1:27017/lensvault_e2e_test` with deterministic local embeddings/QA stubs and never touch production or Atlas databases. Frontend unit tests (`pnpm test:frontend`) run in `jsdom`, and shared tests run in Node.

> **Document Upload, Extraction, Chunking, Embedding, Retrieval, QA & Chat Configuration:** Backend uploads (`POST /api/v1/documents`) and client validation accept `.pdf` and `.docx` documents up to `MAX_FILE_SIZE` (`STORAGE_PROVIDER=local`, `UPLOAD_DIR`, `UPLOAD_TEMP_DIR`, `EXTRACTION_*`, `CHUNK_*`, `EMBEDDING_*`, `RETRIEVAL_*`, `QA_*`, `TRUST_PROXY`, `AI_API_KEY`, `AI_BASE_URL`, `AI_CHAT_MODEL`, and `AI_EMBEDDING_MODEL` in `apps/backend/.env`; see `.env.example`). Documents transition `uploaded` -> `extracting` -> `extracted` -> `chunking` -> `chunked` -> `embedding` -> `indexed` (with synchronous stage-prerequisite checks, stale-lock recovery, and per-stage retry routes).

---

## Operations, RAG Pipeline, Privacy & Deployment

### How RAG & Citations Work

1. **Retrieval (`POST /api/v1/retrieval/search`)**: Embeds the user's question with `AI_EMBEDDING_MODEL`, builds a mandatory `$vectorSearch` pre-filter (`ownerId`, active `documentVersionId`, optional `documentId`), validates dimensions and active version status, deduplicates near-identical chunks _within_ the same document (preserving conflicting evidence across distinct documents), and ranks candidates deterministically.
2. **Grounded Generation (`POST /api/v1/qa/answer` & `/api/v1/conversations/:id/messages`)**: Short-circuits with `insufficientEvidence: true` without an LLM call when retrieval yields no qualifying chunks; wraps retrieved excerpts in attribute-escaped `<untrusted_document_excerpts>` XML boundaries inside the user message only; validates every model-cited `chunkId` against retrieved chunks (stripping unknown IDs and keeping DOCX `pageNumber: null`); and returns/persists only server-verified citations linking back to `/documents?documentId=...`.

### Document Lifecycle, Complete Deletion & Privacy Decisions

- Uploaded `.pdf` and `.docx` binaries pass preliminary extension/MIME filtering, magic-byte & PDF trailer checks, OOXML ZIP-bomb caps (`50 MiB` uncompressed / `200:1` ratio), and SHA-256 checksums before private disk storage (`0o600` files under `<ownerId>/<uuid>.<ext>` outside public web roots).
- Deleting a document (`DELETE /api/v1/documents/:documentId`) marks both `Document` and all `DocumentVersion` records `deleting` so concurrent extraction/chunking workers abort safely, deletes binaries and extracted JSON artifacts, removes `DocumentChunk` and `DocumentVersion` rows, pulls the deleted ID from `Conversation.documentIds`, scrubs matching citations/chunk/version refs from `MessageModel`, and removes the `Document`.
- Auth tokens live strictly in `HttpOnly` cookies (never `localStorage`/`sessionStorage`), cross-user React Query caches are purged on login/signup/session expiry, Next.js attaches CSP/frame/content-type security headers, Pino redacts credentials/CSRF/query/prompts/document contents, and `docs/AI_DEVELOPMENT_LOG.md` records real development mistakes caught and fixed along with `.agent/rules/` and `AGENTS.md`.

### Health Probes, Known Limitations & Deployment Requirements

- **Observability & Probes**: Structured Pino logs include validated `X-Request-Id` correlation. `GET /api/v1/health/live` confirms process liveness; `GET /api/v1/health/ready` actively pings MongoDB and checks local storage access (returning `503` when dependencies are down). Health routes mount before global rate limiting.
- **Known Limitations & Intentional Non-Goals**:
  - Live Atlas Vector Search (`apps/backend/config/atlas-vector-search-index.json`) is prepared for deployment but not verified against a live Atlas cluster in local standalone MongoDB tests.
  - Rate limiters use in-memory storage and background ingestion uses in-process job queues; multi-instance clusters require a shared Redis store and setting `TRUST_PROXY`.
  - Intentionally deferred: OCR for scanned/image-only PDFs, SSE token streaming, standalone `/api/v1/dashboard` server aggregation (client composes `/documents` + `/conversations`), raw original-file download endpoints, and S3 storage adapter implementation.
- **Production Deployment Guardrails**: `env.ts` rejects startup in `NODE_ENV=production` if placeholder secrets remain, `JWT_ACCESS_SECRET === JWT_REFRESH_SECRET`, or `COOKIE_SAME_SITE=none` lacks `https://` `CLIENT_URL`. Deploy behind TLS/HTTPS with real `MONGODB_URI` (Atlas cluster + deployed vector index) and `AI_API_KEY`.

---

## Current Implementation Status

| Area                                                       | Status      | Notes                                                                                                                                                                                                                 |
| ---------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo & pnpm workspaces                                 | Implemented | Root scripts, shared TS & ESLint configs                                                                                                                                                                              |
| `@lensvault/shared`                                        | Implemented | Base enums, types, constants, Zod schemas (`retrievalSearchBodySchema`, `qaAnswerBodySchema`, conversation schemas), error class                                                                                      |
| `apps/frontend` App, Security Headers & E2E                | Implemented | CSP/security headers, cross-user cache clearing, `/dashboard`, `/documents`, `/chat` (`SafeMarkdown`, scope selector, citations, `?documentId=` deep links), `/settings`, Playwright full-stack E2E (`pnpm test:e2e`) |
| `apps/backend` Ingestion, Embeddings, Retrieval, QA & Chat | Implemented | Upload/validation, extraction, chunking, embeddings, retrieval, RAG QA, persisted `/api/v1/conversations` (`pnpm test:backend`)                                                                                       |
| `apps/backend` Core, Auth & Probes                         | Implemented | Express 5 query/body validation, timing-safe login, HTTP-only cookies, CSRF, CORS, per-route rate limiting, Pino redaction, `/api/v1/health/live` & `/ready`                                                          |
| Git hooks & quality gates                                  | Implemented | Husky pre-commit (`lint-staged`) & commit-msg (`commitlint`)                                                                                                                                                          |
| Atlas Index Deployment & Future Extensions                 | Planned     | Live MongoDB Atlas `$vectorSearch` deployment (`apps/backend/config/atlas-vector-search-index.json`), SSE token streaming, OCR for scanned PDFs, Redis rate-limit/job stores                                          |
