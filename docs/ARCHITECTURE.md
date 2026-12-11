# Architecture Overview

## 1. Monorepo Architecture

LensVault uses **pnpm workspaces** to separate independently deployable applications from shared contracts and tooling:

```text
apps/frontend  --->  @lensvault/shared  <---  apps/backend
   |                                        |
   +--> @lensvault/typescript-config <------+
   +--> @lensvault/eslint-config     <------+
```

- **`apps/frontend`** (Next.js App Router) and **`apps/backend`** (Express 5) are decoupled at runtime and can be built, tested, and deployed independently.
- **`packages/shared`** is the single source of truth for cross-boundary TypeScript interfaces, Zod schemas, enums (`DocumentStatus`, `VersionProcessingStatus`, `ProcessingStageStatus`, `ChunkType`, `ExtractionMethod`, `MessageRole`, `ErrorCode`), constants (`DEFAULT_EMBEDDING_DIMENSIONS`), and `SharedAppError`.
- **`packages/typescript-config`** and **`packages/eslint-config`** enforce uniform strictness across every workspace without circular dependencies.

---

## 2. Backend Architecture (`apps/backend/src/`)

The Express backend follows a modular, service-and-repository architecture:

```text
src/
├── config/         # Zod env validation (env.ts), cors.ts, logger.ts, database.ts
├── common/         # constants/, errors/, middlewares/, types/, utils/
├── modules/        # Feature modules:
│   ├── auth/               # Signup, login, /me, refresh rotation, logout, RefreshSession
│   ├── health/             # GET /api/v1/health controller & router
│   ├── users/              # UserModel & UserRepository
│   ├── documents/          # Upload, validation, extraction/, chunking/, models, repos, routes
│   ├── document-versions/  # DocumentVersionModel & DocumentVersionRepository
│   ├── document-chunks/    # DocumentChunkModel & DocumentChunkRepository
│   ├── conversations/      # ConversationModel & ConversationRepository
│   ├── messages/           # MessageModel & MessageRepository
│   ├── ingestion/          # Extraction & chunking pipeline boundary exports
│   ├── embeddings/         # DocumentEmbeddingService, validation, retry & OpenAI provider boundary
│   ├── retrieval/          # RetrievalService, AtlasVectorSearchExecutor, ranking & POST /retrieval/search
│   ├── qa/                 # QaService, prompt injection defense, bounded context, citations & POST /qa/answer
│   └── chat/               # Reserved for conversation-level chat orchestration
├── integrations/
│   ├── database/   # Mongoose lifecycle, ownership helpers, vector pre-filter builder
│   ├── storage/    # StorageProvider abstraction & LocalStorageProvider (S3-ready boundary)
│   └── ai/         # OpenAIEmbeddingProvider & OpenAIChatProvider (OpenAI SDK / OpenRouter adapters)
├── jobs/           # Bounded Extraction -> Chunking -> Embedding FIFO runner pipeline
├── routes/         # Versioned /api/v1 route registry
├── app.ts          # Pure Express app factory (no DB side effects on import)
└── server.ts       # Fail-fast DB initialization, HTTP listen, graceful shutdown
```

---

## 3. Database Communication & Application Lifecycle

1. **Startup (`src/server.ts`)**: `initializeDatabase()` connects Mongoose using `DATABASE_CONNECTION_OPTIONS` before `app.listen(env.PORT)`. If MongoDB connection fails, startup aborts rather than serving requests without a database.
2. **Request Pipeline (`src/app.ts`)**: `attachRequestId` -> `requestLogger` (Pino with header/secret redaction) -> `helmet` -> `cors(corsOptions)` -> JSON/cookie parsers -> `apiRateLimiter` -> `/api/v1` router -> `notFoundHandler` -> centralized `errorHandler`.
3. **Repository Isolation**: Every feature repository enforces `ownerId` scoping via `integrations/database/ownership.ts` and validates parent document/version/conversation ownership before creating or querying child records.
4. **Graceful Shutdown**: `SIGINT`, `SIGTERM`, `unhandledRejection`, and `uncaughtException` close the HTTP server and disconnect Mongoose (`disconnectDatabase()`) cleanly within a 10s safety timeout.

---

## 4. Document Extraction, Chunking & Planned Retrieval Architecture

```text
[Client Upload (Implemented)]
     |  POST /api/v1/documents (multipart/form-data)
     v
[authenticate -> csrfProtection -> rateLimit -> Multer disk temp -> PDF/DOCX magic & OOXML check + SHA-256]
     |
     v
[LocalStorageProvider (`UPLOAD_DIR/<ownerId>/<uuid>.<ext>`, exclusive write)]
     |
     v
[Document (status: uploading -> uploaded) + DocumentVersion (v1, status: pending)]
     |
     v
[DocumentExtractionJobRunner (src/jobs/document-extraction.job.ts)]
  1. Claim version atomically (extracting) -> read stored bytes via StorageProvider
  2. PDF (`PdfDocumentExtractor` via pdfjs-dist sequential page iteration) or DOCX (`DocxDocumentExtractor` via mammoth)
  3. Normalize whitespace & preserve PDF page numbers/dimensions and DOCX headings/tables (`ExtractionResult`)
  4. Persist normalized `ExtractionResult` JSON in private storage (`<ownerId>/ext-<uuid>.json`)
  5. Update status -> `extracted` (or `extraction_failed` with safe message) & trigger `DocumentChunkingJobRunner`
     |
     v
[DocumentChunkingJobRunner (src/jobs/document-chunking.job.ts)]
  1. Atomically claim version (`chunking`) once extraction has completed
  2. Read private `ExtractionResult` JSON -> `chunkExtractedDocument()` (target 800, max 1000, overlap 120 estimated tokens)
  3. Preserve PDF `pageStart`/`pageEnd` spans, DOCX `headingPath`/`sectionTitle`, and header-repeated Markdown tables
  4. Persist deterministic `DocumentChunk` records (with SHA-256 `contentHash`, no embeddings yet) via two-phase staging replacement (`STAGING_CHUNK_INDEX_OFFSET`)
  5. Update status -> `chunked` (or `chunking_failed` on error) & trigger `DocumentEmbeddingJobRunner`
     |
     v
[DocumentEmbeddingJobRunner (src/jobs/document-embedding.job.ts)]
  1. Atomically claim version (`embedding`) once chunking has completed
  2. Stream chunks in bounded pages (`EMBEDDING_BATCH_SIZE`, default 32) without loading unbounded vectors
  3. Skip chunks whose `embeddingMetadata` matches current `model`, `dimensions`, and `contentHash`
  4. Call `OpenAIEmbeddingProvider` with bounded exponential-backoff retry (`EMBEDDING_MAX_RETRIES`, default 3) on transient 429/timeout/5xx errors
  5. Validate exact vector length (`EMBEDDING_DIMENSIONS`, default 1536) & finite numbers (`NaN`/`Infinity` rejected) -> bulk-write batch
  6. Update status -> `indexed` (or `embedding_failed` safely preserving completed batches for retry)
     |
     v
[Vector Retrieval Stage (Implemented — Backend Only)]
  1. Authenticate request -> derive trusted `ownerId` via `resolveAuthenticatedOwnerId(req)`
  2. Resolve owned active indexed versions (`DocumentRepository.resolveRetrievableDocumentsForOwner`), returning `404` for cross-user/deleted `documentIds` and excluding superseded/unindexed versions
  3. Verify model & dimension compatibility across indexed versions (`EMBEDDING_MODEL_MISMATCH` fails safely)
  4. Embed query via `EmbeddingProvider.embedQuery()` & validate finite dimensions (`1536`)
  5. Execute MongoDB Atlas `$vectorSearch` via `AtlasVectorSearchExecutor` (`buildVectorSearchPreFilter` enforces `{ ownerId, documentVersionId, documentId }` inside `$vectorSearch.filter`; never silently falls back to unindexed scans)
  6. Deduplicate near-identical chunks, select diverse top-K (`8` default, `20` max) within `RETRIEVAL_MAX_CONTEXT_CHARS` (`24,000`), and format citation-ready metadata without inventing DOCX page numbers
     |
     v
[Grounded RAG Answer Generation (Implemented — Backend Only)]
  1. Receive authenticated `POST /api/v1/qa/answer` (`question`, optional `documentIds[]`, `topK`) -> derive trusted `ownerId`
  2. Delegate strictly to `RetrievalService.retrieveRelevantChunks()` with `minScore: QA_MIN_RETRIEVAL_SCORE` (`0.25` default)
  3. Skip LLM invocation cleanly when 0 eligible chunks are retrieved (`insufficientEvidence: true`, `citations: []`)
  4. Build bounded XML-delimited context (`buildBoundedQaContext` capped by `QA_MAX_CONTEXT_TOKENS=4000`, escaping delimiter breakouts & tracking `truncatedContext`)
  5. Invoke `OpenAIChatProvider` (`env.AI_CHAT_MODEL`) using versioned `qa-grounded-v1` system prompt keeping untrusted document excerpts strictly inside user role
  6. Validate structured JSON output (`parseAndValidateModelAnswer`), drop unknown/hallucinated chunk IDs (`rejectedCitationCount`), enforce `pageNumber: null` for DOCX, and return separated prose + `VerifiedAnswerCitation[]` (conversation persistence deferred to `/api/v1/conversations`)
```

### Adding Extractors, Chunking, Embeddings, Retrieval, QA & Known Limitations

- **Adding an Extractor**: Implement `DocumentExtractor` (`supports(mimeType)` + `extract(input)`) in `apps/backend/src/modules/documents/extraction/` and register it with `DocumentExtractorRegistry`.
- **Resource Limits & Scaling**: Extraction uses `EXTRACTION_TIMEOUT_MS` (`30s`), `EXTRACTION_MAX_PAGES` (`500`), and `EXTRACTION_MAX_CONCURRENCY` (`2`). Chunking uses `CHUNKING_MAX_CONCURRENCY` (`2`), `CHUNK_TARGET_TOKENS` (`800`), `CHUNK_MAX_TOKENS` (`1000`), and `CHUNK_OVERLAP_TOKENS` (`120`). Embedding uses `EMBEDDING_BATCH_SIZE` (`32`), `EMBEDDING_MAX_RETRIES` (`3`), `EMBEDDING_RETRY_BASE_DELAY_MS` (`500ms`), `EMBEDDING_REQUEST_TIMEOUT_MS` (`30s`), and `EMBEDDING_MAX_CONCURRENCY` (`2`). Retrieval uses `RETRIEVAL_DEFAULT_TOP_K` (`8`), `RETRIEVAL_MAX_TOP_K` (`20`), `RETRIEVAL_CANDIDATE_LIMIT` (`30`), `RETRIEVAL_MIN_SCORE` (`0`), and `RETRIEVAL_MAX_CONTEXT_CHARS` (`24000`). Answer generation uses `QA_MAX_CONTEXT_TOKENS` (`4000`), `QA_MAX_OUTPUT_TOKENS` (`1000`), `QA_TEMPERATURE` (`0.1`), `QA_REQUEST_TIMEOUT_MS` (`30s`), and `QA_MIN_RETRIEVAL_SCORE` (`0.25`).
- **Token-Budget Strategy & Limitations**: Context assembly uses `estimateTokenCount` (~4 characters per subword piece) rather than a model-specific BPE tokenizer; `truncatedContext: true` flags whenever retrieved chunks exceed `QA_MAX_CONTEXT_TOKENS` or overflow budget, trimming excess chunks cleanly while preserving top-ranked sources.
- **Embedding Model, Cost & Rate-Limit Considerations**: Uses `env.AI_EMBEDDING_MODEL` (`text-embedding-3-small` / `openai/text-embedding-3-small`, 1536 dimensions) and `env.AI_CHAT_MODEL` (`gpt-4o-mini` / `openai/gpt-4o-mini`). Re-embedding skips valid chunks matching `{ model, dimensions, contentHash }`, and QA skips LLM calls on empty/low-score retrievals.
- **Atlas Vector Search Deployment Status**: Implemented and tested locally with mocked providers and pre-filtered vector search (`tests/retrieval.test.ts` and `tests/qa.test.ts`). Requires external Atlas configuration: deploying [atlas-vector-search-index.json](file:///Volumes/Disk%20T/Projects/NextJs%20&%20NestJs/LensVault/apps/backend/config/atlas-vector-search-index.json) (`document_chunks_vector_index`) in MongoDB Atlas. **Atlas Vector Search has NOT been deployed or verified against a live Atlas cluster in local test environments**. See [DATABASE_DESIGN.md](file:///Volumes/Disk%20T/Projects/NextJs%20&%20NestJs/LensVault/docs/DATABASE_DESIGN.md) for deployment vs. readiness steps.
- **OCR & Streaming Limitations**: Scanned/image-only PDFs without embedded text layers fail with `NO_EXTRACTABLE_TEXT_OCR_REQUIRED`. Conversation persistence and citation rendering are implemented (`ConversationService` -> `QaService`), while SSE token streaming and `/api/v1/dashboard` aggregate endpoints remain deferred.

### Grounded Query Flow (Retrieval, Single-Turn QA & Persisted Chat Implemented)

1. **Implemented (`POST /api/v1/retrieval/search`, `POST /api/v1/qa/answer`, & `/api/v1/conversations`)**: Authenticate request -> derive trusted `ownerId` -> validate selected `documentIds` ownership -> retrieve active indexed chunks -> enforce prompt-injection boundaries -> generate grounded answer -> validate every cited chunk ID against retrieved chunks -> persist conversation messages and verified citations.
2. **Not Yet Implemented**: SSE token streaming and `/api/v1/dashboard` server-side aggregate summary endpoint.

---

## 5. Authentication Flow & Token Lifecycle

1. **Signup / Login (`POST /api/v1/auth/signup`, `/login`)**:
   - Zod validates credentials (`@lensvault/shared`). `bcryptjs` hashes/verifies passwords.
   - Backend creates a `RefreshSession` storing only a SHA-256 `tokenHash`, unique `jti`, and `familyId`.
   - `jose` signs a short-lived HS256 access token (`ACCESS_TOKEN_EXPIRY`, default `15m`) and refresh token (`REFRESH_TOKEN_EXPIRY`, default `7d`).
   - Tokens are delivered via HTTP-only cookies (`lv_access_token` scoped to `/api/v1`, `lv_refresh_token` scoped to `/api/v1/auth`) plus a readable `lv_csrf_token` double-submit cookie.
2. **Session Initialization (`GET /api/v1/auth/me`)**:
   - `AuthProvider` initializes React Query state via `/auth/me`. `authenticate` middleware verifies the access cookie, loads the active user from MongoDB, and attaches `req.user` (`{ id, email, name }`).
3. **Silent Refresh & Rotation (`POST /api/v1/auth/refresh`)**:
   - Frontend Axios interceptor coalesces concurrent `401` responses onto a single `inFlightRefresh` promise to prevent rotation races, retrying the original request at most once.
   - Backend atomically marks the previous `RefreshSession` as `rotated`, issues a new token pair in the same `familyId`, and revokes the entire session family if token reuse or concurrent tampering is detected.
4. **Logout (`POST /api/v1/auth/logout`, `/logout-all`)**:
   - Revokes the current session (or all active sessions for `req.user.id`) and clears auth/CSRF cookies.

## 6. Frontend Architecture (`apps/frontend/src/`)

- **App Router Route Groups**:
  - Public landing (`app/page.tsx`) and `(auth)/` (`/login`, `/signup`) share `PublicShell` (`PublicHeader` + `Footer`), with `GuestOnlyRoute` redirecting signed-in users cleanly (preserving `?next=` destinations).
  - `(dashboard)/` (`/dashboard`, `/documents`, `/chat`, `/settings`) wraps children in `ProtectedRoute` and `AppShell` (`AppSidebar`, `MobileSidebar`, `AppHeader`, `UserMenu`).
- **Design System & Components**:
  - `src/styles/globals.css` defines light-first Tailwind CSS v4 tokens (`--primary` indigo accent, `--success`, `--warning`, `--destructive`, `--sidebar*`) with `.dark` overrides via `next-themes`.
  - `src/components/ui/` contains shadcn/ui primitives; `src/components/shared/` provides reusable `PageHeader`, `SectionHeader`, `StatCard`, `EmptyState`, `LoadingState`, `ErrorState`, `ConfirmDialog`, `SearchInput`, and `FilterDropdown`.
- **Feature Modules (`src/features/documents/`, `src/features/chat/`, `src/features/conversations/`)**:
  - `src/features/documents/`: Encapsulates upload validation (`PDF (.pdf)` and `Word (.docx)` up to configurable `NEXT_PUBLIC_MAX_FILE_SIZE_BYTES`, matching backend `MAX_FILE_SIZE` default of 10 MiB), `DocumentDropzone`, `DocumentUploadDialog` (with real Axios `onUploadProgress` tracking and duplicate-submission locks), `DocumentDetailsDialog` (metadata, processing errors, version history, and deep-linking via `/documents?documentId=...`), `DeleteDocumentDialog` (explicit confirmation), and `DocumentsView` / `DocumentList` with skeleton loading, error retry, and pagination support.
  - `src/features/chat/` & `src/features/conversations/`: Implements the `/chat` workspace with `ConversationSidebar` (search, new conversation, delete confirmation, mobile drawer), `DocumentContextSelector` (`All ready` vs `Selected` mode, filtering out processing/failed documents), `MessageList` (`SafeMarkdown` React-node renderer with zero HTML injection, insufficient-evidence callout, copy answer, retry on failure), `CitationList` (verified source badges, expandable excerpt preview, and links to `/documents?documentId=...`), and `ChatComposer` (`Enter` submit, `Shift+Enter` newline, 2,000-char limit).
  - TanStack React Query manages server state (`useCurrentUser`, `useDashboardSummary`, `useDocuments`, `useDocumentDetails`, `useUploadDocument`, `useDeleteDocument`, `useConversations`, `useConversationDetail`, `useCreateConversation`, `useSendMessage`, `useDeleteConversation`), with `DOCUMENTS_API_CAPABILITIES` (`true`) connected to `/api/v1/documents` and `CONVERSATIONS_API_ENABLED` (`true`) connected to `/api/v1/conversations`, while the unimplemented `dashboard` aggregate summary endpoint remains gated behind `DASHBOARD_API_ENABLED = false`.

## 7. Frontend/Backend Communication & Security Boundaries

- **`apps/frontend`** communicates with **`apps/backend`** over `/api/v1` via Axios (`withCredentials: true`, automatic `X-CSRF-Token` header on state-changing requests) and TanStack React Query.
- **Trust Boundary 1 (Browser <-> API)**: Strict CORS (`CLIENT_URL`, `credentials: true`), `helmet`, Origin/Referer + double-submit CSRF protection, auth rate limiting, and Zod validation.
- **Trust Boundary 2 (API <-> Database)**: Mandatory `ownerId` filters (`resolveAuthenticatedOwnerId(req)`) and sensitive field stripping (`User.passwordHash`, `RefreshSession.tokenHash`, `MessageRole.SYSTEM`).
- **Trust Boundary 3 (Documents <-> LLM)**: Uploaded documents are untrusted external input; logs never capture raw document contents, embeddings, cookies, JWTs, or secrets.
