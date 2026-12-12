# LensVault

**LensVault** is a privacy-first document intelligence SaaS platform designed to let users securely upload their own documents, index them, and ask AI questions grounded strictly in their own data with verifiable source citations.

> **Current Status:** Implemented full-stack take-home application. Authentication (HTTP-only JWT sessions, rotation, reuse detection, CSRF), private document upload & ZIP-bomb/magic-byte validation, PDF/DOCX extraction, structure-aware chunking, embedding generation, Atlas `$vectorSearch` retrieval, grounded RAG Q&A with verified citations, persisted multi-turn conversations, live dashboard summary, security headers, health/readiness probes, and Playwright end-to-end tests are implemented and verified. A live deployment requires a valid `AI_API_KEY`, a reachable MongoDB deployment, and the configured vector index deployed on MongoDB Atlas.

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
- **MongoDB** & **Mongoose**, with MongoDB Atlas Vector Search retrieval
- **Zod**, **jose** (JWT), **bcryptjs**, **cookie-parser**, **cors**, **helmet**, **express-rate-limit**
- **multer**, **pino** & **pino-http**, **dotenv**
- **OpenAI SDK**, **pdfjs-dist**, **mammoth** for embeddings, PDF/DOCX extraction, and RAG workflows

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
├── .agent/
│   └── rules/              # Antigravity workspace rules
│       ├── backend-development.md
│       ├── frontend-development.md
│       ├── general-development.md
│       ├── rag-and-ai-development.md
│       ├── security-and-privacy.md
│       └── testing-and-code-quality.md
├── .husky/                 # Git pre-commit and commit-msg hooks
├── docs/                   # Architecture, API, DB, security, and development docs
│   └── AI_DEVELOPMENT_LOG.md # AI-assisted development decisions, errors, and corrections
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
  - `/chat` — Grounded AI chat workspace with persisted conversation history, document context selection, message rendering, and verified citations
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


## Product Scope and Take-Home Requirements

LensVault addresses the brief's core workflow: a user creates an account, uploads private documents, and asks natural-language questions whose answers are grounded in those documents. The first version prioritizes correctness, source traceability, privacy, and document lifecycle safety over breadth of features.

The implementation is designed around the user requirements in the brief:

- **Trustworthy answers:** return evidence-backed answers with source citations; when qualifying evidence is unavailable, return an insufficient-evidence result rather than inventing an answer.
- **Private documents:** enforce authenticated owner scoping throughout document, version, chunk, embedding, and conversation access.
- **Current document versions:** retrieval is filtered to the active document version so superseded content is not used as current evidence.
- **Long and structured PDFs:** extract PDF text and preserve available page context; use structure-aware chunking. Scanned/image-only PDF OCR is not currently included.
- **Untrusted uploaded content:** treat document text as data, not instructions, and isolate retrieved excerpts from system instructions.
- **Deletion expectations:** remove the source file and associated extracted artifacts, chunks, versions, and references during document deletion.

## Architecture and Request Lifecycle

The repository is a pnpm TypeScript monorepo. The Next.js frontend communicates with the Express API; the API owns authentication, authorization, document processing, retrieval, and answer generation. Shared contracts live in `packages/shared`.

### Document ingestion

1. The authenticated user uploads a PDF or DOCX file through the Documents page.
2. The API validates file metadata and file signatures, applies size/archive safety checks, and stores the original privately outside the public web root.
3. The backend extracts text and available page/structure metadata.
4. Extracted content is split into structure-aware chunks.
5. The backend generates embeddings and indexes chunks for vector retrieval.
6. The document moves through explicit processing states; stage prerequisites and retry behavior prevent later stages from running against incomplete earlier stages.

### Question answering

1. The API embeds the user's question.
2. Vector retrieval applies mandatory owner and active-version filters, plus an optional document scope.
3. Retrieved chunks are passed to the language model as untrusted excerpts, separated from system instructions.
4. The server validates model-provided citation references against the chunks actually retrieved.
5. The API returns an answer with verified source/page citations, or an insufficient-evidence response when the evidence does not meet the retrieval requirements.
6. Conversation messages and their verified citations are persisted for subsequent turns.

### Main system boundaries

- **Frontend:** authentication screens and the authenticated workspace (Dashboard, Documents, AI Chat, Settings).
- **Backend:** Express API, session and CSRF handling, document lifecycle, extraction/chunking/embedding, vector retrieval, grounded QA, conversation persistence, and health probes.
- **Database and vector index:** MongoDB/Mongoose stores application records; MongoDB Atlas Vector Search is the intended deployed vector-search service.
- **Shared package:** common TypeScript types, enums, Zod schemas, constants, and error contracts reduce frontend/backend contract drift.

## Key Decisions and Trade-offs

| Decision | Why it was chosen | Trade-off / consequence |
| --- | --- | --- |
| TypeScript monorepo with pnpm workspaces | Keeps frontend, backend, and shared contracts in one versioned repository with consistent tooling. | Requires workspace-aware scripts and dependency ordering. |
| Next.js frontend and Express API | Separates the user experience from API, ingestion, and AI responsibilities while using TypeScript end to end. | Two applications must be configured and deployed together. |
| MongoDB with Atlas Vector Search | Keeps document metadata and vector retrieval within the MongoDB ecosystem. | The Atlas vector index must be created in the target cluster; local standalone MongoDB tests do not verify live Atlas search behavior. |
| Private local file storage for the first version | Keeps uploaded originals outside public web roots and avoids introducing an object-storage dependency for the take-home. | Local disk is not a horizontally scalable production storage layer; an S3-compatible adapter remains future work. |
| Synchronous/in-process ingestion orchestration | Keeps the first version operationally simpler and makes processing stages explicit. | In-process jobs and locks are not a durable distributed queue; multi-instance operation needs shared coordination. |
| Server-verified citations | Prevents the model from inventing source references that were not among retrieved chunks. | Citation correctness depends on retrieval quality and the fidelity of extracted source metadata. |
| Insufficient-evidence behavior | A wrong answer is more harmful than an explicit inability to answer for this product. | Some questions that a human might answer with broader context may be declined if the indexed evidence is weak. |
| HTTP-only cookie sessions with CSRF protection | Avoids exposing session tokens to browser JavaScript and adds request-origin protection. | Cross-origin production deployments require deliberate cookie, CORS, HTTPS, and `SameSite` configuration. |

## What Is Intentionally Not Built Yet

The first version deliberately prioritizes the core upload-to-grounded-answer workflow. The following items are deferred rather than represented as completed capabilities:

- OCR for scanned or image-only PDFs.
- Server-sent event (SSE) token streaming.
- A dedicated server-side dashboard aggregation endpoint; the client currently composes data from existing APIs.
- Original-file download endpoints.
- An S3/object-storage adapter.
- Shared Redis-backed rate-limit storage and durable distributed ingestion workers for multi-instance deployments.
- Production verification of the Atlas Vector Search index against a live Atlas cluster (the index configuration is present in `apps/backend/config/atlas-vector-search-index.json`).

## Risks and Mitigations

| Risk | Why it matters | Current mitigation / remaining work |
| --- | --- | --- |
| Retrieval misses relevant evidence | The model may give an incomplete answer or decline a question. | Owner/version pre-filters, deterministic ranking, chunk deduplication, and insufficient-evidence handling are implemented. Retrieval evaluation on a broad external document set remains important. |
| Incorrect extraction from complex PDFs | Tables, columns, and unusual layouts can lose context. | PDF/DOCX extraction and structure-aware chunking are implemented; scanned PDFs need OCR, and complex table extraction requires further evaluation. |
| Prompt injection inside uploaded files | Document text could attempt to manipulate model behavior. | Retrieved text is treated as untrusted input and separated from system instructions; this remains a defense-in-depth area requiring adversarial testing. |
| Cross-user data exposure | Documents and answers contain private information. | Authenticated owner scoping, HTTP-only cookies, CSRF protection, cache clearing, and log redaction are implemented; authorization tests must remain part of regression testing. |
| Stale content after document replacement | Answers could cite an obsolete version. | Retrieval filters to the active document version; version replacement and deletion flows need continued integration testing. |
| Incomplete deletion | Residual files or derived records could retain private data. | Deletion removes binaries and derived records/references; production storage backups and retention policies must also be addressed. |
| Single-instance assumptions | In-memory rate limits and in-process jobs do not coordinate across replicas. | Current deployment should be treated as single-instance unless shared Redis/queue infrastructure is added. |
| External AI/database dependency outage | Upload indexing or chat may be unavailable. | Health/readiness probes expose dependency status; production monitoring, retry policy, and operational alerting remain deployment responsibilities. |

## AI-Assisted Development Setup

AI coding tools were used as development assistance; the application implementation and verification remain part of this repository. The repository-level guidance is organized as follows:

- `AGENTS.md` — primary agent instructions.
- `.agent/rules/general-development.md` — general development conventions.
- `.agent/rules/frontend-development.md` — frontend-specific conventions.
- `.agent/rules/backend-development.md` — backend-specific conventions.
- `.agent/rules/rag-and-ai-development.md` — retrieval, grounding, and AI behavior requirements.
- `.agent/rules/security-and-privacy.md` — security and privacy constraints.
- `.agent/rules/testing-and-code-quality.md` — testing and quality gates.
- `docs/AI_DEVELOPMENT_LOG.md` — development log, including AI-assisted mistakes and how they were detected and corrected.

**AI mistake and correction to present:** Choose one concrete entry from `docs/AI_DEVELOPMENT_LOG.md` and describe (1) what the AI suggested or changed incorrectly, (2) what test, review, or observed behavior exposed the issue, and (3) the correction made. Do not invent this example; the README should cite the actual log entry once selected.

## Running the Application for Review

The simplest local startup command is:

```bash
pnpm install
pnpm dev
```

Then open `http://localhost:3000`. Create an account at `/signup`, upload a PDF or DOCX document in `/documents`, wait until its processing status is ready/indexed, and ask a question in `/chat`. Use a question whose answer is present in the uploaded document, then inspect the citations. Also try a question that the document does not answer to verify the insufficient-evidence behavior.

For deployed review, provide the frontend URL and ensure its configured API URL points to the deployed backend. The backend needs a valid AI provider key, a reachable MongoDB deployment, and the Atlas vector index deployed before live vector retrieval can work.

## Suggested Demo Video Structure

Keep the demo short and show the end-to-end workflow rather than only describing the architecture:

1. Introduce LensVault and the problem it solves.
2. Sign up or sign in and show the authenticated workspace.
3. Upload a sample PDF or DOCX and show its processing status.
4. Ask a question answered by the document and open the returned source citation/page reference.
5. Ask a question that is not supported by the document and show the insufficient-evidence response.
6. Briefly show document management/versioning or deletion behavior and the privacy-oriented design.
7. End with the single technical/product decision you would defend most strongly: prioritizing evidence-backed answers, verified citations, and explicit abstention over fluent but unsupported responses.

## Take-Home Submission Checklist

The brief asks for the following deliverables alongside the application:

- [ ] Repository URL with commit history preserved.
- [ ] Deployed application URL, or clear one-command local startup instructions (`pnpm dev`).
- [ ] This README, covering setup, architecture/how it works, decisions and trade-offs, intentionally omitted scope, and major product risks.
- [ ] AI setup materials: `AGENTS.md`, the `.agent/rules/` files, and the primary prompts/rules used during development.
- [ ] One specific AI mistake and how it was caught, documented in `docs/AI_DEVELOPMENT_LOG.md` and explained in the submission.
- [ ] Short demo video, including the one decision you would defend hardest.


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
