# API Conventions

## 1. API Versioning

All backend HTTP endpoints are mounted under the versioned prefix defined by `API_PREFIX` in `@lensvault/shared`:

```text
/api/v1/...
```

Currently implemented endpoints:

- `GET /api/v1/health` — Returns application health, uptime, and Mongoose database connectivity state (`connected`, `disconnected`, `connecting`, or `disconnecting`) without exposing connection URIs or secrets.
- `GET /api/v1/health/live` — Liveness probe returning `200` when the Express process is up (mounted before global rate limiting).
- `GET /api/v1/health/ready` — Readiness probe running an active MongoDB `ping` and local storage access check (`200` when ready, `503` when dependencies are unavailable).
- `GET /api/v1/auth/csrf` — Issues/reads the `lv_csrf_token` double-submit CSRF cookie.
- `POST /api/v1/auth/signup` — Registers a new user account, establishes a `RefreshSession`, and sets HTTP-only auth cookies (`201`).
- `POST /api/v1/auth/login` — Authenticates credentials, updates `lastLoginAt`, and sets HTTP-only auth cookies (`200`).
- `GET /api/v1/auth/me` — Returns the authenticated user (`200`) or `401` if unauthenticated/inactive.
- `POST /api/v1/auth/refresh` — Atomically rotates the refresh session and issues new auth cookies (`200`), or revokes the family on reuse (`401`).
- `POST /api/v1/auth/logout` — Revokes the current refresh session and clears auth cookies (`200`).
- `GET /api/v1/auth/logout-all` / `POST /api/v1/auth/logout-all` — Revokes all active sessions for the authenticated user and clears auth cookies (`200`).
- `GET /api/v1/documents` — Returns paginated, owner-scoped document summaries (`page`, `limit`, `search`, `fileType`, `status`, `sort` allowlist) (`200`).
- `POST /api/v1/documents` — Accepts authenticated `multipart/form-data` upload (`file` field, optional `title`), validates `.pdf`/`.docx` headers/containers and `MAX_FILE_SIZE`, writes privately via `StorageProvider`, persists `Document` (`status: uploaded`) + `DocumentVersion` v1 (`201`).
- `GET /api/v1/documents/:documentId` — Returns owner-scoped `DocumentSummary` and `versions` history (`200`) or `404` for missing/unowned documents.
- `POST /api/v1/documents/:documentId/extract` — Enqueues/retries authenticated text extraction for a document owned by the caller (`202 Accepted`), returning `404` for unowned documents or `409` if already extracting/deleting.
- `POST /api/v1/documents/:documentId/chunk` — Enqueues/retries deterministic chunking for an extracted document version owned by the caller (`202 Accepted`), returning `404` for unowned documents or `409` if extraction has not completed or chunking/deletion is in progress.
- `POST /api/v1/documents/:documentId/embed` — Enqueues/retries batch embedding generation for a chunked document version owned by the caller (`202 Accepted`), returning `404` for unowned documents or `409` if chunking has not completed or embedding/deletion is in progress.
- `POST /api/v1/retrieval/search` — Authenticated, CSRF-protected, rate-limited semantic chunk retrieval (`query`, optional `documentIds[]`, optional `topK` <= 20, optional `minScore`). Enforces `ownerId` and active indexed `currentVersionId` isolation inside `$vectorSearch.filter`, returns `404` when `documentIds` contains any non-existent/unowned/deleted document, deduplicates/ranks results, and never leaks embeddings or `storageKey` (`200`).
- `POST /api/v1/qa/answer` — Authenticated, CSRF-protected, rate-limited single-turn grounded QA (`question`, optional `documentIds[]`, optional `topK` <= 20). Retrieves owner-scoped chunks via `RetrievalService`, builds delimited untrusted context (`QA_MAX_CONTEXT_TOKENS`), skips LLM calls when evidence is absent/below `QA_MIN_RETRIEVAL_SCORE`, invokes `OpenAIChatProvider`, validates every cited chunk ID strictly against retrieved context, and returns separated prose + `VerifiedAnswerCitation[]` (`200`).
- `POST /api/v1/conversations` — Authenticated, CSRF-protected creation of a conversation (`optional title`, `optional documentIds[]`). Validates that every supplied document ID belongs to `req.user.id` and is not deleted/deleting (`201`).
- `GET /api/v1/conversations` — Authenticated, paginated (`page`, `limit`), deterministic listing of the caller's conversations ordered by `lastMessageAt` / `updatedAt` descending, including `messageCount` (`200`).
- `GET /api/v1/conversations/:conversationId` — Authenticated fetch of an owner-scoped conversation and its chronological `USER` and `ASSISTANT` messages (excluding `SYSTEM` messages), returning `404` when missing or owned by another user (`200`).
- `POST /api/v1/conversations/:conversationId/messages` — Authenticated, CSRF-protected, rate-limited message submission (`question`, `optional documentIds[]`). Persists the `USER` message first, invokes `QaService.answerQuestion`, updates conversation `selectedDocumentIds` / auto-title when untouched, persists the `ASSISTANT` message with validated citations and `insufficientEvidence`, and returns `{ conversation, userMessage, assistantMessage }` (`201`). If QA fails, the `USER` message remains saved so the client can retry without losing the prompt.
- `DELETE /api/v1/conversations/:conversationId` — Authenticated, CSRF-protected deletion of an owner-scoped conversation and cascade deletion of all associated `Message` records (`200`) or `404`.
- `DELETE /api/v1/documents/:documentId` — Transitions document to `deleting`, deletes `DocumentChunk` records, deletes private stored binaries and extracted artifacts, and removes `DocumentVersion` and `Document` metadata (`200`) or `404`.

All planned core API route modules are mounted in `apps/backend/src/routes/index.ts`. Future extensions (deferred beyond MVP):

- Token-streaming SSE endpoints for chat responses
- `/api/v1/dashboard` server-side aggregate summary endpoint

---

## 2. REST Conventions

- Resource nouns in lowercase plural `kebab-case`.
- Standard HTTP methods: `GET` (reads), `POST` (creation/actions), `PATCH` (partial updates), `PUT` (version replacement), `DELETE` (deletion).
- Every response includes an `x-request-id` header for log and error correlation.

---

## 3. Request Validation

- All incoming `body`, `query`, and `params` payloads are validated with **Zod** via `validateRequest` middleware (`apps/backend/src/common/middlewares/validate-request.ts`).
- Validation failures throw `ValidationError` and return HTTP `422 Unprocessable Entity` with structured field-level details.

---

## 4. Standardized Response Formats

### Success Envelope (`ApiSuccessResponse<T>`)

```json
{
  "success": true,
  "data": {},
  "message": "Optional human-readable summary",
  "meta": {}
}
```

### Error Envelope (`ApiErrorResponse`)

Centralized error handling (`apps/backend/src/common/middlewares/error-handler.ts`) maps `AppError` subclasses (`ValidationError`, `NotFoundError`, `UnauthorizedError`, `ForbiddenError`, `ConflictError`, `DatabaseError`, `InternalServerError`, `BadRequestError`), `ZodError`, and Mongoose validation/cast/duplicate-key errors into a consistent JSON shape without leaking stack traces or MongoDB internals:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [
      {
        "field": "body.email",
        "message": "Invalid email address",
        "code": "invalid_string"
      }
    ],
    "requestId": "uuid-v4"
  }
}
```

---

## 5. HTTP Status Codes

| Status | ErrorCode                | Error Class           | Usage                                                      |
| ------ | ------------------------ | --------------------- | ---------------------------------------------------------- |
| `200`  | —                        | —                     | Successful read, update, or action                         |
| `201`  | —                        | —                     | Resource created                                           |
| `204`  | —                        | —                     | Successful delete with no body                             |
| `400`  | `BAD_REQUEST`            | `BadRequestError`     | Malformed input or invalid ObjectId (`CastError`)          |
| `401`  | `UNAUTHORIZED`           | `UnauthorizedError`   | Missing, expired, or invalid authentication                |
| `403`  | `FORBIDDEN`              | `ForbiddenError`      | Authenticated user lacks ownership/permission              |
| `404`  | `NOT_FOUND`              | `NotFoundError`       | Unknown route or non-existent/unowned resource             |
| `409`  | `CONFLICT`               | `ConflictError`       | Duplicate unique identifier (e.g., Mongo code `11000`)     |
| `413`  | `PAYLOAD_TOO_LARGE`      | `AppError`            | Uploaded file exceeds configured `MAX_FILE_SIZE`           |
| `415`  | `UNSUPPORTED_MEDIA_TYPE` | `AppError`            | Unsupported file extension, MIME type, or file signature   |
| `422`  | `VALIDATION_ERROR`       | `ValidationError`     | Zod or Mongoose validation failure                         |
| `429`  | `RATE_LIMIT_EXCEEDED`    | —                     | Rate limit triggered                                       |
| `500`  | `DATABASE_ERROR`         | `DatabaseError`       | Sanitized database operation failure                       |
| `500`  | `INTERNAL_ERROR`         | `InternalServerError` | Unexpected server error (message suppressed in production) |

---

## 6. Authentication & Cookie Behavior

- Access (`lv_access_token`) and refresh (`lv_refresh_token`) JWTs are signed with `jose` (`HS256`, issuer `lensvault-api`, audience `lensvault-web`) using dedicated `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` secrets.
- Both token cookies are `HttpOnly` and `Secure` when `NODE_ENV=production`:
  - `lv_access_token`: `Path=/api/v1`, `SameSite=Lax` (configurable via `COOKIE_SAME_SITE`), `Max-Age` from `ACCESS_TOKEN_EXPIRY` (`15m` default).
  - `lv_refresh_token`: `Path=/api/v1/auth`, `SameSite=Lax`, `Max-Age` from `REFRESH_TOKEN_EXPIRY` (`7d` default).
- State-changing cookie-authenticated requests validate `Origin`/`Referer` against `CLIENT_URL` and require matching `lv_csrf_token` cookie and `X-CSRF-Token` header.
- Protected endpoints require `authenticate` middleware (`req.user`) and enforce `ownerId` scoping via `resolveAuthenticatedOwnerId(req)` and repository ownership filters.
