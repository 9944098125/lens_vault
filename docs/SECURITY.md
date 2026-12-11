# Security & Privacy Architecture

LensVault handles private user documents and AI interactions. Security controls are designed around strict tenant isolation, database access protection, safe file handling, secret hygiene, and prompt injection resistance.

---

## 1. Authentication, Cookies, CSRF, CORS & Rate Limiting

- **Password Hashing**: Passwords require uppercase, lowercase, numeric, and special characters (`signupRequestSchema`) and are hashed with `bcryptjs` (`BCRYPT_SALT_ROUNDS`, default `12`).
- **JWT Security**: Access and refresh tokens are signed and verified using `jose` with separate `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` secrets (minimum 32 characters enforced via Zod), explicit `iss`/`aud` verification, and strict `type: 'access' | 'refresh'` claim separation.
- **HTTP-only Cookies**: `lv_access_token` (`Path=/api/v1`) and `lv_refresh_token` (`Path=/api/v1/auth`) are `HttpOnly`, `SameSite=Lax` (configurable via `COOKIE_SAME_SITE`), and `Secure` in production. Neither token is stored in `localStorage` or `sessionStorage`.
- **Refresh Session Rotation & Reuse Detection**: `RefreshSessionModel` stores only SHA-256 `tokenHash` + `jti` + `familyId`. Refreshing atomically rotates the session (`markRotatedAtomically`); replaying a rotated/revoked token revokes the entire `familyId`.
- **CSRF Protection & CORS**: `corsOptions` restricts origins to `CLIENT_URL` with `credentials: true` (never wildcard `*` with credentials). `csrfProtection` validates `Origin`/`Referer` and enforces timing-safe double-submit `lv_csrf_token` / `X-CSRF-Token` matching whenever auth cookies are present on state-changing requests. On split-host deployments, frontend `apiClient` falls back to `GET /api/v1/auth/csrf` when `lv_csrf_token` is not readable via `document.cookie`, and `next.config.ts` attaches strict browser security headers (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`).
- **Rate Limiting & Login Timing**: `createEndpointRateLimiter` keys authenticated routes by `userId` (IPv6-safe IP fallback via `ipKeyGenerator`), preserves `requestId` on `429` responses, disables `skipSuccessfulRequests` only for failed logins (`auth.rate-limit.ts`), and throttles expensive upload/extract/chunk/embed/retrieval/QA/conversation routes. `AuthService.login` runs a constant-time dummy `bcrypt.compare` on missing emails to prevent email enumeration timing side-channels. The default `express-rate-limit` memory store protects single-instance deployments; multi-instance production clusters should configure a shared Redis store and explicit `TRUST_PROXY` hop count.

---

## 2. User-Level Ownership Enforcement & Database Access Security

- Every protected endpoint derives `ownerId` exclusively from verified JWT + active user lookup (`req.user.id` / `resolveAuthenticatedOwnerId(req)`), never from client-supplied `userId` or `ownerId`.
- All repositories (`apps/backend/src/modules/*/*.repository.ts`) use ownership helpers (`buildOwnerFilter`, `buildOwnedResourceFilter`, `assertSameOwner`, `assertOwnedResource` in `src/integrations/database/ownership.ts`) so queries, updates, and deletes always filter by `ownerId`.
- Future document, conversation, message, and RAG vector retrieval services must pass `resolveAuthenticatedOwnerId(req)` into repository/vector pre-filter calls rather than querying by MongoDB `_id` alone.
- Parent ownership is explicitly verified before inserting child records (`DocumentVersion` checks `Document`, `DocumentChunk` checks `DocumentVersion`, `Conversation` checks every referenced `documentId`, and `Message` checks `Conversation`).
- Centralized error handling (`error-handler.ts`) translates Mongoose `CastError`, `ValidationError`, duplicate-key `11000`, and Mongo driver errors without exposing stack traces, index internals, or connection strings.

---

## 3. Sensitive Field Protection

- **`UserModel`**: `passwordHash` is configured with `select: false` and stripped by `toJSON` and `toObject` transforms so hashes are never returned in standard queries or serialized responses. Explicit `.select('+passwordHash')` is isolated to `UserRepository.findByEmailWithPasswordHash` for future authentication verification only.
- **`MessageModel`**: `MessageRepository.listByConversationForOwner` excludes `MessageRole.SYSTEM` entries so internal system prompts or instructions are never exposed to client responses.
- **Logging (`logger.ts`)**: Pino redacts `authorization`, `cookie`, `set-cookie`, `x-csrf-token`, `req.query`, `err.body`, `err.path`, passwords, tokens, secrets, API keys, prompts, document content/extracted text, embeddings, and MongoDB connection string keys. `errorHandler` maps `body-parser` `400`/`413`/`415` errors cleanly without logging raw `err.body` and masks non-operational `AppError` messages in production. Startup never prints environment variable values.

---

## 4. Document Version Isolation & Vector Retrieval Security

- `DocumentChunk` records always reference `ownerId`, `documentId`, and `documentVersionId`.
- `buildVectorSearchPreFilter` (`src/integrations/database/vector-search.ts`) requires both `ownerId` and non-empty active `documentVersionIds` before any Atlas `$vectorSearch` query runs, ensuring chunks from other users or retired/deleted versions are never retrieved.

---

## 5. File Upload Validation & Storage Safety

- Multipart uploads (`POST /api/v1/documents`) run `authenticate`, `csrfProtection()`, and per-route upload rate limiting **before** Multer streams files to `UPLOAD_TEMP_DIR` (`single('file')`, 1 file max, bounded by `MAX_FILE_SIZE` defaulting to 10 MiB), with preliminary extension/MIME `fileFilter` rejection before temp disk writes.
- Server-side validation (`apps/backend/src/modules/documents/document-validation.ts`) rejects unsupported extensions, incompatible MIME types, empty files, fake `%PDF-` headers or missing `%%EOF` trailers, non-WordprocessingML ZIP/OOXML archives (`[Content_Types].xml` + `word/document.xml`), and ZIP bombs exceeding `50 MiB` uncompressed or `200:1` compression ratio (enforced both during upload validation and prior to `mammoth` extraction).
- Temporary files are always cleaned up on validation errors, client aborts, storage failures, and successful persistence.
- `LocalStorageProvider` (`apps/backend/src/integrations/storage/local-storage.provider.ts`) writes files outside public web roots under generated `<ownerId>/<uuid>.<ext>` keys with exclusive file flags (`wx`), strict path-traversal rejection, and zero public static URLs. Future S3-compatible providers can implement `StorageProvider` (`save`, `delete`, `exists`) without changing document controllers.
- MongoDB stores metadata (`storageKey` stripped from `toJSON`/DTOs, SHA-256 `checksum`, `mimeType`, `fileExtension`, `fileSize`) rather than raw file bytes, and logs never record uploaded file contents or filesystem paths.

---

## 6. Secret Management & Complete Deletion

- **Backend (`apps/backend/src/config/env.ts`)**: Server secrets (`MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `AI_API_KEY`) are validated via Zod (`NODE_ENV=production` explicitly rejects `.env.example` placeholder strings, identical access/refresh secrets, and `COOKIE_SAME_SITE=none` without `https://`) and are never exposed to `apps/frontend`.
- **Frontend Cache Isolation (`auth-provider.tsx`, `use-auth-queries.ts`)**: Session expiry and `useLogin` / `useSignup` remove all cached non-auth/health React Query entries (`documents`, `conversations`, `dashboard`) so switching accounts in the same browser session cannot display stale prior-user data.
- **Frontend (`apps/frontend/src/lib/env.ts`)**: Only public configuration (`NEXT_PUBLIC_API_URL` and optional `NEXT_PUBLIC_MAX_FILE_SIZE_BYTES`) is exposed to the browser.
- `.env` and `.env.*` are excluded via `.gitignore` (except `.env.example`, which contains non-secret placeholders only).
- **Consistent Deletion & Partial Failure Ordering**:
  - `DELETE /api/v1/documents/:documentId` marks both `Document` and all `DocumentVersion` records `deleting` first (causing in-flight extraction/chunking jobs to abort and delete any newly staged artifacts cleanly), deletes all private stored files and extracted JSON artifacts for the document and its versions, deletes all `DocumentChunk` and `DocumentVersion` records, removes the `documentId` from `Conversation.documentIds`, scrubs matching `citations`, `retrievedChunkIds`, and `documentVersionIds` from `MessageModel`, and removes the parent `Document` record.
  - If `uploadDocument` fails during MongoDB persistence after `storageProvider.save()` succeeded, compensating storage cleanup removes the orphaned private file and logs structured operational telemetry on cleanup failure.

---

## 7. AI Prompt Injection Risks & Mitigations

- Uploaded document text is treated strictly as untrusted reference data inside delimited prompt blocks.
- Vector retrieval runs with mandatory `ownerId` and active `documentVersionId` pre-filters in MongoDB before any text reaches the LLM, and returned citations are validated against retrieved `chunkId`, `documentVersionId`, and `documentId` records.
