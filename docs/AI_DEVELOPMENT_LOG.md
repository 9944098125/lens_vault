# AI Development Log

This log records AI-assisted engineering decisions, prompts, and observed issues during the development of LensVault. Entries are recorded factually as work occurs.

---

## Session 1 — Monorepo Foundation Initialization

- **Date**: 2026-12-11
- **AI Assistant**: Antigravity (Gemini 4 Hydrogen)
- **Scope**: Initialize pnpm monorepo foundation, shared packages, Next.js App Router frontend foundation, Express 5 TypeScript backend foundation, Husky/Commitlint hooks, Antigravity rules, and technical documentation.

### Key Architectural Decisions

- Checked live npm registry package versions and peer dependencies prior to installation to avoid tooling conflicts:
  - `eslint-plugin-react@7.37.5` specifies peer dependency `eslint: ^3 || ... || ^9.7`, whereas `eslint@latest` was `10.16.0`; pinned `eslint` to `^9.39.5` for compatibility with `eslint-config-next@16.5.1`.
  - `typescript-eslint@8.75.0` and `eslint-config-next@16.5.1` specify `typescript: >=4.8.4 <6.1.0`, whereas `typescript@latest` was `7.0.2`; pinned `typescript` to `^5.9.3`.
- Configured ESM (`"type": "module"` + `NodeNext`) across `@lensvault/shared` and `@lensvault/backend` to cleanly support ESM-native dependencies such as `jose@6` and `pdfjs-dist@6`.
- Separated Express app construction (`apps/backend/src/app.ts`) from process/database startup (`apps/backend/src/server.ts`) so Supertest API tests run deterministically without requiring live network sockets.
- Avoided remote Google Font fetching in `apps/frontend/src/app/layout.tsx` so Next.js production builds remain deterministic in offline or sandboxed environments.

### Issues Encountered & Resolutions

- **`pnpm` build script gating (`esbuild`)**: `pnpm install` blocked `esbuild@0.28.2` postinstall under pnpm v12 supply-chain defaults; explicitly allowed `esbuild: true` in `pnpm-workspace.yaml`.
- **TypeScript `TS2742` on Express `Router()` exports**: With `declaration: true` in `packages/typescript-config/node.json`, `healthRouter` and `v1Router` required explicit `: ExpressRouter` type annotations in `apps/backend/src/routes/`.
- **ESLint & Vitest/Node ESM warnings**: Converted `import rateLimit` to named `{ rateLimit }` in `apps/backend/src/middlewares/rate-limiter.ts`, renamed `apps/frontend/vitest.config.ts` to `vitest.config.mts`, added `"type": "module"` to root `package.json`, and ignored generated `next-env.d.ts` in `.gitignore` and `.prettierignore`.

---

## Session 2 — Modular Backend Architecture, MongoDB Integration & Database Models (Task 02)

- **Date**: 2026-12-11
- **AI Assistant**: Antigravity (Gemini 4 Hydrogen)
- **Scope**: Reorganize `apps/backend/src` into modular domain/common/integration layers, implement Mongoose connection lifecycle (`initializeDatabase` / `disconnectDatabase`), implement all six Mongoose models and ownership-scoped repositories, synchronize `@lensvault/shared` enums/contracts, and expand backend test coverage and documentation.

### Key Architectural Decisions

- **Modular Reorganization**: Migrated Task 01 flat directories (`controllers/`, `middlewares/`, `models/`, `services/`, `utils/`, `constants/`, `types/`) into `common/`, `config/`, `integrations/`, and `modules/` without keeping duplicate files.
- **Synchronized `@lensvault/shared` Contracts**: Updated `DocumentStatus` (`uploading`, `processing`, `ready`, `failed`, `deleting`, `deleted`), `CitationReference` (`documentVersionId`, `quotedText`, `relevanceScore`), and added `VersionProcessingStatus`, `ProcessingStageStatus`, `ChunkType`, `ExtractionMethod`, and `ErrorCode.DATABASE_ERROR` so frontend, backend, and tests share one contract.
- **Fail-Fast Database Initialization**: `src/server.ts` awaits `initializeDatabase()` before `app.listen(env.PORT)` so the API never accepts requests when MongoDB connection fails.
- **Application-Layer Ownership Enforcement**: Added `src/integrations/database/ownership.ts` and `src/integrations/database/vector-search.ts` (`buildVectorSearchPreFilter`) so repositories verify parent ownership (`Document`, `DocumentVersion`, `Conversation`) and isolate queries/vector filters by `ownerId` and active `documentVersionId`.
- **Index Discipline & Vector Search**: Kept standard Mongoose indexes strictly non-duplicated and excluded `embedding` from standard B-tree indexes, documenting the separate Atlas Vector Search index (`document_chunks_vector_index`) in `docs/DATABASE_DESIGN.md`.
- **Isolated Database Testing**: Configured `apps/backend/vitest.config.ts` with `fileParallelism: false` and `tests/setup.ts` targeting a local `lensvault_test` database (never touching the `.env` Atlas URI) with explicit `createIndexes()` calls for deterministic unique-index testing.

---

## Session 3 — Complete Authentication & Authorization (Task 03)

- **Date**: 2026-12-11
- **AI Assistant**: Antigravity (Gemini 4 Hydrogen)
- **Scope**: Implement end-to-end authentication and authorization across `@lensvault/shared`, `apps/backend` (`auth` module, `RefreshSession`, `authenticate`, `csrfProtection`, rate limiters, ownership helpers), and `apps/frontend` (`AuthProvider`, Axios refresh queue, `/login`, `/signup`, `/dashboard`, `/documents`, `/chat`, route guards), plus security/frontend tests and documentation.

### Key Architectural Decisions

- **Token & Session Rotation**: Used `jose` HS256 JWTs with distinct `type: 'access' | 'refresh'` claims, `iss`/`aud` verification, HTTP-only cookies (`lv_access_token` scoped to `/api/v1`, `lv_refresh_token` scoped to `/api/v1/auth`), and `RefreshSessionModel` storing SHA-256 `tokenHash`, `jti`, `familyId`, and atomic `markRotatedAtomically` rotation with family-wide revocation upon reuse or concurrent refresh races.
- **CSRF Defense-in-Depth**: Combined `SameSite` cookie policy with `Origin`/`Referer` validation against `CLIENT_URL` and timing-safe double-submit `lv_csrf_token` / `X-CSRF-Token` validation on cookie-authenticated state-changing requests.
- **Frontend Coalesced Refresh Queue**: Implemented `inFlightRefresh` promise sharing in `apps/frontend/src/lib/api-client.ts` so concurrent `401` responses trigger only one `/auth/refresh` call instead of causing false-positive token reuse revocations.
- **Route Protection & Security Boundary**: Added `ProtectedRoute` and `GuestOnlyRoute` in `apps/frontend` while keeping `authenticate` + `resolveAuthenticatedOwnerId(req)` on Express as the authoritative security boundary.

---

## Session 4 — SaaS Dashboard, Frontend Design System & Application Shell (Task 04)

- **Date**: 2026-12-11
- **AI Assistant**: Antigravity (Gemini 4 Hydrogen)
- **Scope**: Build the LensVault light-first design system, reusable component library, collapsible desktop/mobile `AppShell`, `(auth)` and `(dashboard)` route groups, and UI/service foundations for `/dashboard`, `/documents`, `/chat`, and `/settings`.

### Key Architectural Decisions

- **Restrained Light-First Design System**: Extended `src/styles/globals.css` with a single indigo-blue primary accent, semantic `success`/`warning`/`destructive` tokens, and dedicated `sidebar*` variables; set `defaultTheme="light"` in `AppProviders` while preserving full `next-themes` light/dark/system switching.
- **App Router Route Groups**: Separated public/auth routes (`/` + `(auth)/login`, `(auth)/signup` using `PublicShell`) from authenticated workspace routes (`(dashboard)/dashboard`, `/documents`, `/chat`, `/settings` using `ProtectedRoute` + `AppShell` with collapsible `AppSidebar`, `MobileSidebar` drawer, `AppHeader`, and `UserMenu`).
- **Truthful Feature Foundations (Zero Fake Data or 404s)**: Implemented typed Axios services and React Query hooks for `dashboard`, `documents`, and `conversations` gated by explicit `*_API_ENABLED = false` flags until backend routes exist, preventing console 404 errors and ensuring neutral empty states (`"—"` stats, empty lists, disabled upload/chat submit controls) instead of fabricated numbers or nonfunctional buttons.

### Issues Encountered & Resolutions

- **Radix `Dialog` Accessible Name & Trigger Testing**: `MobileSidebar` used `<DialogTitle>` (`"LensVault navigation menu"`), which takes precedence over `aria-label` in accessible name computation; aligned tests accordingly. Also updated `MobileSidebar` drawer classes to enforce solid `bg-background` and disabled dialog zoom scaling.
- **Post-Login `?next=` Redirect Race**: `GuestOnlyRoute` unconditionally redirected authenticated users to `/dashboard`, racing with `LoginForm`'s `?next=` redirect; updated `GuestOnlyRoute` to honor `getSafeRedirectPath` from `?next=` first.

---

## Session 5 — Document Management UI & Upload Experience (Prompt 05)

- **Date**: 2026-12-11
- **AI Assistant**: Antigravity (Gemini 4 Hydrogen)
- **Scope**: Build the `/documents` document management UX in `apps/frontend` (`DocumentDropzone`, `DocumentUploadDialog`, `DocumentDetails` / `DocumentDetailsDialog`, `DeleteDocumentDialog`, enhanced `DocumentList`/`DocumentTable`/`DocumentCard`/`DocumentActions`), extend client file validation & configurable size limit (`NEXT_PUBLIC_MAX_FILE_SIZE_BYTES`), update workspace configs for the `apps/web` -> `apps/frontend` and `apps/api` -> `apps/backend` directory rename, and add Vitest unit/integration tests.

### Key Architectural Decisions

- **Strict Backend Capability Boundary (`DOCUMENTS_API_CAPABILITIES`)**: Since `apps/backend/src/routes/index.ts` does not mount `/api/v1/documents` endpoints yet, split capabilities into `{ list, upload, details, delete }` (all `false` by default). React Query hooks and dialogs inspect capabilities at runtime so `DocumentUploadDialog` and `DeleteDocumentDialog` expose full client-side selection/validation/confirmation UX while disabling unimplemented server mutations cleanly without faking upload progress, success, or permanent cascade deletion.
- **Configured Upload Validation Matching Backend Limits**: Exposed optional `NEXT_PUBLIC_MAX_FILE_SIZE_BYTES` in `apps/frontend/src/lib/env.ts` defaulting to `DEFAULT_MAX_FILE_SIZE_BYTES` (`10 MiB`), matching `MAX_FILE_SIZE` in `apps/backend/src/config/env.ts`. Validated `.pdf` and `.docx` files on extension, compatible MIME type (tolerating empty/generic MIME types reported for `.docx` drops), non-empty byte size, and max size.

### Issues Encountered & Resolutions

- **Workspace Convention Alignment**: Updated workspace package names (`@lensvault/frontend`, `@lensvault/backend`), root scripts (`dev:frontend`, `dev:backend`, `verify:frontend`, `verify:backend`, `lint:*`, `typecheck:*`, `test:*`, `build:*`), root `tsconfig.json`, `.lintstagedrc.mjs`, documentation, and Antigravity rules cleanly to match the `apps/frontend` and `apps/backend` directories.

---

## Session 6 — Secure Backend Document Upload & Private Storage (Prompt 06)

- **Date**: 2026-12-11
- **AI Assistant**: Antigravity (Gemini 4 Hydrogen)
- **Scope**: Implement authenticated document upload, private local storage provider, server-side PDF/DOCX signature & container validation, paginated/filtered/sorted document listing, detail retrieval with version metadata, safe deletion ordering, shared `@lensvault/shared` contract alignment (`DocumentStatus.UPLOADED`, Zod query/param schemas), and live `apps/frontend` integration (`DOCUMENTS_API_CAPABILITIES.* = true`).

### Key Architectural Decisions

- **OOXML Container Inspection without Content Extraction**: Validated `.docx` archives beyond ZIP magic bytes by reading the ZIP End-of-Central-Directory and Central Directory directly via `fs.FileHandle` + bounded `zlib.inflateRawSync` on `[Content_Types].xml`, confirming `word/document.xml` and `application/vnd.openxmlformats-officedocument.wordprocessingml` without loading large files into RAM or performing text extraction.
- **Storage Abstraction & Exclusive Writes**: Added `StorageProvider` (`apps/backend/src/integrations/storage/`) with `LocalStorageProvider` generating random `<ownerId>/<uuid>.<ext>` keys, rejecting traversal, opening destinations with exclusive `wx` mode, and isolating storage behind a provider interface ready for future S3-compatible adapters.
- **Partial Failure & Retryable Deletion**: On upload, MongoDB persistence errors trigger compensating `storageProvider.delete(storageKey)` and structured Pino error logging. On delete, documents transition to `DocumentStatus.DELETING`, stored files are deleted first (handling `ENOENT` safely while propagating real I/O errors so failed deletes remain retryable), and `DocumentVersion` / `Document` records are removed last.

---

## Session 7 — PDF and DOCX Text Extraction & Normalization (Prompt 07)

- **Date**: 2026-12-11
- **AI Assistant**: Antigravity (Gemini 4 Hydrogen)
- **Scope**: Implement modular PDF (`pdfjs-dist/legacy/build/pdf.mjs`) and DOCX (`mammoth`) extraction, structured heading/table/page representation, conservative text normalization, private JSON extraction artifact persistence via `StorageProvider`, atomic concurrency claiming (`DocumentStatus.EXTRACTING` / `EXTRACTED` / `EXTRACTION_FAILED`), bounded in-process background runner (`DocumentExtractionJobRunner`), owner-checked retry endpoint (`POST /api/v1/documents/:documentId/extract`), frontend status/retry support, and unit/pipeline tests.

### Key Architectural Decisions

- **Private Extraction Storage over Embedded MongoDB Blobs**: Stored large normalized `ExtractionResult` JSON payloads via `StorageProvider.saveBuffer` (`<ownerId>/ext-<uuid>.json`) referenced by `DocumentVersion.extractionStorageKey` rather than embedding unbounded extracted text inside MongoDB documents (avoiding 16 MiB BSON limits while keeping `DocumentVersion` & `Document` summary metrics immediately queryable).
- **Verified `pdfjs-dist` v6 Resource Cleanup**: Inspected installed `pdfjs-dist@6.5.438` runtime APIs directly (`doc.destroy` does not exist; `page.cleanup()`, `doc.cleanup()`, and `loadingTask.destroy()` are the actual cleanup hooks) and disabled JS evaluation, remote fetching, and system font loading during sequential page extraction.
- **DOCX Table & Heading Preservation**: Used `mammoth.convertToHtml` (`externalFileAccess: false`, image placeholder token to skip embedded base64 media bloat) parsed deterministically into ordered `ExtractedBlock` paragraphs (`headingLevel`) and structured `table` (`rows: string[][]`) records rather than flattening tables into unstructured text.

---

## Session 8 — Document Chunking & Metadata Preparation (Prompt 08)

- **Date**: 2026-12-11
- **AI Assistant**: Antigravity (Gemini 4 Hydrogen)
- **Scope**: Implement structure-aware deterministic PDF/DOCX chunking (`apps/backend/src/modules/documents/chunking/`), table serialization with repeated headers, subword-aware `TokenEstimator` (`CHUNK_TARGET_TOKENS=800`, `CHUNK_MAX_TOKENS=1000`, `CHUNK_OVERLAP_TOKENS=120`), optional-embedding `DocumentChunkModel` with SHA-256 `contentHash`, standalone-MongoDB-compatible two-phase idempotent replacement (`replaceForVersionSafely` + `STAGING_CHUNK_INDEX_OFFSET`), `chunking` / `chunked` / `chunking_failed` lifecycle chained after extraction via `DocumentChunkingJobRunner`, owner-checked `POST /api/v1/documents/:documentId/chunk`, frontend status/retry support, and unit/integration tests.

### Key Architectural Decisions

- **Subword `TokenEstimator` Abstraction**: Implemented deterministic word/punctuation/alphanumeric subword estimation (~4 chars per subword piece) behind `TokenEstimator` rather than equating raw string length to tokens or adding unapproved dependencies, allowing future drop-in `tiktoken` replacement.
- **Standalone MongoDB Idempotency via Two-Phase Staging**: Because standalone local MongoDB does not support replica-set multi-document transactions, `DocumentChunkRepository.replaceForVersionSafely` inserts new chunks at `STAGING_CHUNK_INDEX_OFFSET + index`, deletes prior active chunks only after staging succeeds, and renumbers staged rows to `0..n-1`, rolling back staged writes cleanly on error and filtering `< STAGING_CHUNK_INDEX_OFFSET` on owner queries.
- **Pipeline Chaining Without Breaking Extraction Isolation**: Wired `onExtractionSuccess` on the singleton `documentExtractionJobRunner` -> `documentChunkingJobRunner.enqueue` so live uploads flow `uploaded -> extracting -> extracted -> chunking -> chunked`, while isolated runner unit instances remain testable per stage.

---

## Session 9 — Embedding Generation & Vector Search Indexing (Prompt 09)

- **Date**: 2026-12-11
- **AI Assistant**: Antigravity (Gemini 4 Hydrogen)
- **Scope**: Implement `EmbeddingProvider` + `OpenAIEmbeddingProvider` (`text-embedding-3-small` / `openai/text-embedding-3-small`, `1536` dimensions), strict finite/dimension vector validation, bounded exponential-backoff retry on transient failures, memory-bounded batch pagination & idempotent content-hash/model cache checking (`DocumentChunkModel.embeddingMetadata`), `embedding` / `indexed` / `embedding_failed` lifecycle chained after chunking via `DocumentEmbeddingJobRunner`, owner-checked `POST /api/v1/documents/:documentId/embed`, Atlas Vector Search index definition artifact (`apps/backend/config/atlas-vector-search-index.json`), frontend indexing status badges/retry UI, and comprehensive tests.

### Key Architectural Decisions

- **Metadata-First Bounded Scanning**: Used MongoDB aggregation projection (`findBatchForEmbedding`) to return `embeddingLength` (`$size`) and `embeddingMetadata` per `EMBEDDING_BATCH_SIZE` (`32`) page without deserializing full 1536-float arrays into Node memory for already-indexed chunks.
- **Model, Dimension & ContentHash Validation Lockstep**: Stored `{ model, dimensions, contentHash, generatedAt }` alongside each chunk's vector, verifying exact schema dimension parity (`EMBEDDING_DIMENSIONS`) without ever truncating or padding mismatched vectors, skipping valid batches on retry after partial failures, and regenerating whenever chunk content or embedding model/dimension settings change.
- **Honest Atlas Deployment Boundary**: Kept the Atlas Vector Search index artifact and `buildAtlasVectorSearchIndexDefinition()` ready for Atlas UI/CLI deployment while explicitly documenting that Atlas Vector Search is not yet deployed or verified against a live Atlas cluster in local test environments.

---

## Session 10 — Secure RAG Retrieval Pipeline (Prompt 10)

- **Date**: 2026-12-11
- **AI Assistant**: Antigravity (Gemini 4 Hydrogen)
- **Scope**: Implement shared retrieval Zod schema and response types (`@lensvault/shared`), validated `RETRIEVAL_*` configuration (`env.ts`), `DocumentRepository.resolveRetrievableDocumentsForOwner` supporting `INDEXED` + `READY` active versions, `AtlasVectorSearchExecutor` (`$vectorSearch` with `ownerId` and active `documentVersionId` inside `filter`), `RetrievalService`, deterministic near-duplicate removal + diversity-aware ranking (`retrieval-ranking.ts`), authenticated rate-limited CSRF-protected `POST /api/v1/retrieval/search`, and 5 automated unit/integration test suites (`tests/retrieval.test.ts`).

### Key Architectural Decisions

- **Prerequisite Fix for Indexed Status Continuity**: Updated `DocumentRepository.findReadyDocumentsForOwner` and added `resolveRetrievableDocumentsForOwner` to match both `DocumentStatus.INDEXED` and `DocumentStatus.READY` alongside `VersionProcessingStatus` and `ProcessingStageStatus.COMPLETED`, while rejecting any cross-user, missing, or deleted `documentIds` with uniform `404 NotFoundError`.
- **Fail-Safe Atlas `$vectorSearch` Boundary**: `AtlasVectorSearchExecutor` uses Mongoose's typed `PipelineStage.VectorSearch`, omits the 1536-dim vector array from projection, enforces defense-in-depth `$match` filtering, and fails safely with HTTP `503` (`VECTOR_SEARCH_UNAVAILABLE`) on local standalone MongoDB rather than substituting an unindexed MongoDB scan.
- **Model Compatibility & Explainable Ranking**: Validated stored `embeddingModel` and `embeddingDimensions` before vector comparison (`EMBEDDING_MODEL_MISMATCH`), deduplicated exact hashes and high-Jaccard duplicates without dropping partial overlaps, and preserved real cosine scores with bounded multi-document selection and `RETRIEVAL_MAX_CONTEXT_CHARS` clamping.

---

## Session 11 — Grounded RAG Answer Generation & Citations (Prompt 11)

- **Date**: 2026-12-11
- **AI Assistant**: Antigravity (Gemini 4 Hydrogen)
- **Scope**: Implement `AnswerGenerationProvider` + `OpenAIChatProvider` (`env.AI_CHAT_MODEL`), validated `QA_*` limits (`env.ts`, `qaAnswerBodySchema`, `QaAnswerResponse`), versioned grounded prompt (`qa-grounded-v1`) with XML delimiter injection escaping (`sanitizeDelimiterTags`), bounded context builder (`buildBoundedQaContext`), strict server-side citation verification (`parseAndValidateModelAnswer`), `QaService` delegating exclusively to `RetrievalService`, authenticated/CSRF/rate-limited `POST /api/v1/qa/answer`, and comprehensive unit/integration tests (`tests/qa.test.ts`).

### Key Architectural Decisions

- **Strict Retrieval-Only Orchestration & Zero-LLM Insufficient Evidence Short-Circuit**: `QaService` never queries `DocumentChunkModel` directly; it delegates to `RetrievalService` with `minScore: QA_MIN_RETRIEVAL_SCORE` (`0.25`) and skips the LLM call completely when zero eligible chunks are returned, saving cost and eliminating hallucinated answers on empty vaults.
- **Injection-Resistant Untrusted Delimiters & Citation Verification**: Document excerpts are XML-escaped (`&lt;/document_excerpt&gt;`, `&lt;/untrusted_document_excerpts&gt;`) and kept exclusively inside the user message under `<untrusted_document_excerpts>`, never in the system role. Every model-emitted chunk ID (`citedChunkIds` or `[source:<id>]`) is verified against context chunks; fabricated IDs are rejected, DOCX citations never receive page numbers, and prose answers lacking any verified citation fall back safely to `insufficientEvidence: true`.
- **Stateless QA Scope Boundary**: Kept `POST /api/v1/qa/answer` focused on grounded single-turn answering so `ConversationService` (`POST /api/v1/conversations/:conversationId/messages`) can compose `QaService.answerQuestion` directly without duplicating retrieval or prompt-defense logic.

### Prompt 12: Persisted Conversations API & Grounded Chat Experience

- **Conversation & Message Persistence**: Implemented `POST /api/v1/conversations`, `GET /api/v1/conversations`, `GET /api/v1/conversations/:conversationId`, `DELETE /api/v1/conversations/:conversationId`, and `POST /api/v1/conversations/:conversationId/messages` using `ConversationService`, `ConversationRepository`, and `MessageRepository`. Every operation enforces `ownerId` from `resolveAuthenticatedOwnerId(req)` and verifies selected `documentIds` are owned and non-deleted.
- **Sequential Consistency Tradeoff**: Because local standalone MongoDB runs without replica-set multi-document transactions, `ConversationService.sendMessage` persists the `USER` message before invoking `QaService.answerQuestion`. If LLM generation fails or times out, the `USER` message stays persisted (no fake assistant message is written), allowing clean UI retry.
- **Grounded Chat UI (`/chat`)**: Built `ChatView`, `ConversationSidebar` (search, create, delete confirmation, mobile drawer), `DocumentContextSelector` (`All ready` vs `Selected` scope, excluding processing/failed documents), `MessageList` (`SafeMarkdown` React-node parser avoiding `dangerouslySetInnerHTML`, insufficient-evidence banner, copy answer, retry trigger), `CitationList` (verified source badges, expandable excerpt preview, links to `/documents?documentId=...`), and `ChatComposer` (`Enter` submit, `Shift+Enter` newline, 2,000-character limit).

---

## Session 13 — Production Hardening, Security Audit & End-to-End Testing (Prompt 13)

- **Date**: 2026-12-11
- **AI Assistant**: Antigravity
- **Scope**: Full-stack security audit, middleware/observability hardening, document lifecycle race/cascade fixes, RAG retrieval/prompt hardening, frontend cache isolation & UX fixes, expanded Vitest/Supertest integration tests (`tests/hardening.test.ts`, `tests/hardening.test.tsx`), and full-stack Playwright E2E suite (`apps/backend/tests/e2e-server.ts` + `apps/frontend/tests/e2e/lensvault.spec.ts`).

### Hardening & Lifecycle Fixes

- **Middleware, Env & Observability**: Fixed Express 5 getter-only `req.query` assignment in `validateRequest`; added `body-parser` `400`/`413`/`415` handling and non-operational `AppError` message masking without logging raw `err.body`; expanded Pino log redaction (`x-csrf-token`, `req.query`, prompts, document content, filesystem paths); sanitized `X-Request-Id`; added production env guardrails (rejecting placeholder secrets, identical JWT access/refresh secrets, non-HTTPS `SameSite=None`); added `/api/v1/health/live` & `/api/v1/health/ready` (mounted before rate limiting); unified per-route rate limiters including `extract`/`chunk`/`embed` and `POST /conversations`; added constant-time dummy `bcrypt.compare` on missing login users.
- **Document Lifecycle & RAG Integrity**: Added ZIP-bomb uncompressed/ratio caps (`50 MiB` / `200:1`) in `document-validation.ts` and `DocxDocumentExtractor`; fixed DOCX double HTML entity decoding (`&amp;#9999999;` `RangeError`) and long heading truncation (`<= 300`); added cascading cleanup of `Conversation.documentIds` and `Message` citations/chunk/version refs on `deleteDocument`; guarded late extraction/chunking completion against concurrent `DELETING`; preserved cross-document conflicting boilerplate in `deduplicateRetrievalCandidates`; hardened XML tag sanitization for tags with attributes.
- **Frontend Cache, Security Headers, UX & E2E**: Added CSP & security headers in `next.config.ts`; cleared non-auth React Query caches on login/signup/session expiry and invalidated conversations on document delete; pruned deleted `documentId`s from `ChatView` scope (`validSelectedDocumentIds`) and blocked concurrent double-submits; added `/auth/csrf` fallback in `apiClient`; enabled live `DashboardView` counts from `/documents` + `/conversations` with valid `aria-labelledby` heading IDs and deep links; added scrollable dialogs (`max-h-[90vh]`), pagination navigation fallback on empty page 2+, and full Playwright E2E journeys against isolated `lensvault_e2e_test` MongoDB.

### Real AI-Generated Mistakes Caught & Corrected

1. **Express 5 `req.query` Mutation (`validateRequest`)**: Early generated middleware assigned `req.query = parsed.data`, assuming Express 4 mutability. In Express 5 (`express@^5.3.0`), `req.query` is defined with a read-only getter, causing valid requests on routes using `validateRequest({ query })` to crash with `TypeError`. Caught during the Prompt 13 middleware audit and corrected via `req.validatedQuery` + `Object.defineProperty(req, 'query', { value, writable: true, configurable: true })`, verified by an automated route test in `apps/backend/tests/hardening.test.ts`.
2. **Stale Conversation References & Frontend Chat Scope After Document Deletion**: Initial `DocumentService.deleteDocument` removed storage files, chunks, versions, and the document row without removing the deleted `documentId` from `Conversation.documentIds` or scrubbing `Message.citations`, while frontend `ChatView` kept deleted IDs hidden inside `selectedDocumentIds`. Subsequent chat turns failed with `403 Forbidden: One or more referenced documents do not belong to the user`. Caught during cross-feature lifecycle auditing and fixed across `DocumentService.deleteDocument`, `ConversationRepository`, `MessageRepository`, `useDeleteDocument`, and `ChatView` (`validSelectedDocumentIds`), verified via integration and UI tests.
3. **Hidden Un-trapped Async Error / Wrong Property Name in Stub Test (`QaService` `rawContent` vs `content`)**: Initial integration test mock returned `content` instead of `GeneratedLlmAnswer.rawContent`, causing `.trim()` on `undefined` inside `parseAndValidateModelAnswer`. Running `tests/hardening.test.ts` caught the exact 500 trace immediately and corrected the stub contract.
