# Database Design

> **Implementation Status:** **Implemented in `apps/backend/src/modules/*/*.model.ts` and `*.repository.ts`.** All seven Mongoose schemas (`users`, `refresh_sessions`, `documents`, `document_versions`, `document_chunks`, `conversations`, `messages`), validation rules, relationships, and standard MongoDB indexes are implemented and tested against MongoDB. Atlas Vector Search index creation in MongoDB Atlas is documented below for deployment setup.

---

## Collections Overview & Relationships

```text
users (1) ──────< refresh_sessions (N)
  │
  ├──────< documents (N) ──────< document_versions (N) ──────< document_chunks (N)
  │             │
  │             └─ currentVersionId ──> document_versions (1 active)
  │
  └──────< conversations (N) ──────< messages (N)
                │
                └─ documentIds[] ──> documents (N, validated per owner)
```

Every user-owned collection stores `ownerId` (`ObjectId` referencing `users._id`). Mongoose `ref` declarations do not enforce tenant boundaries by themselves; all repositories enforce ownership at the application layer via `src/integrations/database/ownership.ts`.

---

## 1. `users` (`UserModel`)

| Field             | Type       | Constraints / Notes                                            |
| ----------------- | ---------- | -------------------------------------------------------------- |
| `_id`             | `ObjectId` | Primary key                                                    |
| `name`            | `string`   | Required, trimmed, 2–100 chars                                 |
| `email`           | `string`   | Required, trimmed, lowercase, valid email, max 254 chars       |
| `passwordHash`    | `string`   | Required, `select: false`, stripped in `toJSON` and `toObject` |
| `avatar`          | `string`   | Optional, trimmed, max 500 chars, default `null`               |
| `isEmailVerified` | `boolean`  | Default `false`                                                |
| `isActive`        | `boolean`  | Default `true`                                                 |
| `lastLoginAt`     | `Date`     | Optional, default `null`                                       |
| `createdAt`       | `Date`     | Mongoose timestamp                                             |
| `updatedAt`       | `Date`     | Mongoose timestamp                                             |

**Indexes:**

- `{ email: 1 }` (`unique: true`)

---

## 1B. `refresh_sessions` (`RefreshSessionModel`)

Tracks active and rotated HTTP-only refresh sessions per user without storing plaintext refresh tokens.

| Field           | Type             | Constraints / Notes                                                      |
| --------------- | ---------------- | ------------------------------------------------------------------------ |
| `_id`           | `ObjectId`       | Primary key                                                              |
| `userId`        | `ObjectId`       | Ref `User`, required                                                     |
| `tokenHash`     | `string`         | Required SHA-256 hex digest of refresh JWT                               |
| `jti`           | `string`         | Required unique token identifier (UUID v4)                               |
| `familyId`      | `string`         | Required rotation-chain identifier (UUID v4) for reuse detection         |
| `replacedByJti` | `string \| null` | Next `jti` in rotation chain, default `null`                             |
| `expiresAt`     | `Date`           | Required absolute expiration timestamp                                   |
| `revokedAt`     | `Date \| null`   | Revocation timestamp (`null` when active)                                |
| `revokedReason` | `string \| null` | `'rotated' \| 'logout' \| 'logout_all' \| 'reuse_detected' \| 'expired'` |
| `userAgent`     | `string \| null` | Optional truncated request user-agent                                    |
| `ipAddress`     | `string \| null` | Optional client IP address                                               |
| `createdAt`     | `Date`           | Mongoose timestamp                                                       |
| `updatedAt`     | `Date`           | Mongoose timestamp                                                       |

**Indexes:**

- `{ jti: 1 }` (`unique: true`)
- `{ tokenHash: 1 }` (`unique: true`)
- `{ userId: 1, revokedAt: 1, expiresAt: 1 }`
- `{ familyId: 1, revokedAt: 1 }`
- `{ expiresAt: 1 }` (`expireAfterSeconds: 0` TTL index for automatic cleanup; authorization always checks `revokedAt === null && expiresAt > now` explicitly rather than relying on TTL timing)

---

## 2. `documents` (`DocumentModel`)

Stores document metadata and file storage references (never raw file contents).

| Field                     | Type               | Constraints / Notes                                                                                                                                                                                                                                   |
| ------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`                     | `ObjectId`         | Primary key                                                                                                                                                                                                                                           |
| `ownerId`                 | `ObjectId`         | Ref `User`, required                                                                                                                                                                                                                                  |
| `title`                   | `string`           | Required, trimmed, 1–200 chars                                                                                                                                                                                                                        |
| `originalFileName`        | `string`           | Required, trimmed, max 255 chars                                                                                                                                                                                                                      |
| `mimeType`                | `string`           | Required, enum `ALLOWED_DOCUMENT_MIME_TYPES`                                                                                                                                                                                                          |
| `fileExtension`           | `string`           | Required, lowercase, enum `ALLOWED_DOCUMENT_EXTENSIONS`                                                                                                                                                                                               |
| `fileSize`                | `number`           | Required, positive integer                                                                                                                                                                                                                            |
| `storageKey`              | `string`           | Required internal storage identifier (stripped in `toJSON` / `toObject`, never exposed to clients)                                                                                                                                                    |
| `checksum`                | `string`           | Required lowercase 64-char SHA-256 hex digest                                                                                                                                                                                                         |
| `status`                  | `DocumentStatus`   | `'uploading' \| 'uploaded' \| 'extracting' \| 'extracted' \| 'extraction_failed' \| 'chunking' \| 'chunked' \| 'chunking_failed' \| 'embedding' \| 'indexed' \| 'embedding_failed' \| 'processing' \| 'ready' \| 'failed' \| 'deleting' \| 'deleted'` |
| `currentVersionId`        | `ObjectId \| null` | Ref `DocumentVersion`, default `null`                                                                                                                                                                                                                 |
| `totalPages`              | `number`           | Non-negative integer, default `0`                                                                                                                                                                                                                     |
| `totalChunks`             | `number`           | Non-negative integer, default `0`                                                                                                                                                                                                                     |
| `wordCount`               | `number`           | Non-negative integer, default `0`                                                                                                                                                                                                                     |
| `lastProcessedAt`         | `Date \| null`     | Timestamp of latest extraction attempt, default `null`                                                                                                                                                                                                |
| `processingError`         | `string \| null`   | Optional, max 1000 chars, default `null`                                                                                                                                                                                                              |
| `deletedAt`               | `Date \| null`     | Optional deletion timestamp, default `null` (stripped in `toJSON` / `toObject`)                                                                                                                                                                       |
| `createdAt` / `updatedAt` | `Date`             | Mongoose timestamps                                                                                                                                                                                                                                   |

**Indexes:**

- `{ ownerId: 1, createdAt: -1 }`
- `{ ownerId: 1, updatedAt: -1 }`
- `{ ownerId: 1, status: 1 }`
- `{ ownerId: 1, checksum: 1 }`

---

## 3. `document_versions` (`DocumentVersionModel`)

Tracks immutable uploads and independent pipeline stage statuses for each version.

| Field                     | Type                      | Constraints / Notes                                                                                                                                                                                                                                |
| ------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`                     | `ObjectId`                | Primary key                                                                                                                                                                                                                                        |
| `documentId`              | `ObjectId`                | Ref `Document`, required                                                                                                                                                                                                                           |
| `ownerId`                 | `ObjectId`                | Ref `User`, required                                                                                                                                                                                                                               |
| `versionNumber`           | `number`                  | Required integer `>= 1`                                                                                                                                                                                                                            |
| `originalFileName`        | `string`                  | Required, trimmed, max 255 chars                                                                                                                                                                                                                   |
| `storageKey`              | `string`                  | Required (stripped in `toJSON` / `toObject`, never exposed to clients)                                                                                                                                                                             |
| `checksum`                | `string`                  | Required 64-char SHA-256 hex digest                                                                                                                                                                                                                |
| `fileSize`                | `number`                  | Required positive integer                                                                                                                                                                                                                          |
| `mimeType`                | `string`                  | Required, enum `ALLOWED_DOCUMENT_MIME_TYPES`                                                                                                                                                                                                       |
| `processingStatus`        | `VersionProcessingStatus` | `'pending' \| 'extracting' \| 'extracted' \| 'extraction_failed' \| 'chunking' \| 'chunked' \| 'chunking_failed' \| 'embedding' \| 'indexed' \| 'embedding_failed' \| 'processing' \| 'ready' \| 'failed' \| 'retired' \| 'deleting' \| 'deleted'` |
| `extractedTextStatus`     | `ProcessingStageStatus`   | `'pending' \| 'processing' \| 'completed' \| 'failed'`                                                                                                                                                                                             |
| `embeddingStatus`         | `ProcessingStageStatus`   | `'pending' \| 'processing' \| 'completed' \| 'failed'`                                                                                                                                                                                             |
| `totalPages`              | `number`                  | Non-negative integer, default `0`                                                                                                                                                                                                                  |
| `totalChunks`             | `number`                  | Non-negative integer, default `0`                                                                                                                                                                                                                  |
| `wordCount`               | `number`                  | Non-negative integer, default `0`                                                                                                                                                                                                                  |
| `characterCount`          | `number`                  | Non-negative integer, default `0`                                                                                                                                                                                                                  |
| `extractionStorageKey`    | `string \| null`          | Private JSON extraction artifact key (`<ownerId>/ext-<uuid>.json`), stripped in `toJSON` / `toObject`                                                                                                                                              |
| `extractionVersion`       | `number`                  | Extraction schema version integer `>= 1`                                                                                                                                                                                                           |
| `extractionWarnings`      | `string[]`                | Non-fatal extractor warnings                                                                                                                                                                                                                       |
| `extractionError`         | `string \| null`          | Safe extraction failure reason (max 1000 chars)                                                                                                                                                                                                    |
| `extractionStartedAt`     | `Date \| null`            | Start timestamp of latest extraction attempt                                                                                                                                                                                                       |
| `extractionCompletedAt`   | `Date \| null`            | Completion timestamp of latest extraction attempt                                                                                                                                                                                                  |
| `chunkingStartedAt`       | `Date \| null`            | Start timestamp of latest chunking attempt                                                                                                                                                                                                         |
| `chunkingCompletedAt`     | `Date \| null`            | Completion timestamp of latest chunking attempt                                                                                                                                                                                                    |
| `chunkingError`           | `string \| null`          | Safe chunking failure reason (max 1000 chars)                                                                                                                                                                                                      |
| `embeddingModel`          | `string \| null`          | Model identifier used for the latest embedding run (e.g. `text-embedding-3-small`)                                                                                                                                                                 |
| `embeddingDimensions`     | `number \| null`          | Vector dimensions recorded for the latest embedding run (e.g. `1536`)                                                                                                                                                                              |
| `embeddingStartedAt`      | `Date \| null`            | Start timestamp of latest embedding attempt                                                                                                                                                                                                        |
| `embeddingCompletedAt`    | `Date \| null`            | Completion timestamp of latest embedding attempt                                                                                                                                                                                                   |
| `embeddingError`          | `string \| null`          | Safe embedding failure reason (max 1000 chars)                                                                                                                                                                                                     |
| `createdAt` / `updatedAt` | `Date`                    | Mongoose timestamps                                                                                                                                                                                                                                |

**Indexes:**

- `{ documentId: 1, versionNumber: -1 }` (`unique: true`)
- `{ ownerId: 1, documentId: 1, versionNumber: -1 }`

---

## 4. `document_chunks` (`DocumentChunkModel`)

Stores deterministic structure-aware text chunks, source traceability metadata, SHA-256 content hashes, and optional vector embeddings (populated by the future embedding stage).

| Field                     | Type                              | Constraints / Notes                                                                                                                            |
| ------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`                     | `ObjectId`                        | Primary key                                                                                                                                    |
| `ownerId`                 | `ObjectId`                        | Ref `User`, required (Atlas Vector Search filter)                                                                                              |
| `documentId`              | `ObjectId`                        | Ref `Document`, required (Atlas Vector Search filter)                                                                                          |
| `documentVersionId`       | `ObjectId`                        | Ref `DocumentVersion`, required (Atlas Vector Search version filter)                                                                           |
| `chunkIndex`              | `number`                          | Required non-negative integer (staged inserts during safe replacement offset by `1_000_000_000`)                                               |
| `content`                 | `string`                          | Required, min 1 char                                                                                                                           |
| `contentHash`             | `string`                          | Required 64-char SHA-256 hex digest (auto-computed on validation if omitted)                                                                   |
| `embedding`               | `number[] \| undefined`           | Optional during chunking (`default: undefined`); when provided, validated finite elements matching `env.EMBEDDING_DIMENSIONS` (`1536` default) |
| `embeddingMetadata`       | `IChunkEmbeddingMetadata \| null` | `{ model, dimensions, contentHash, generatedAt }`; defaults to `null` until embedded cleanly                                                   |
| `tokenCount`              | `number`                          | Required non-negative integer                                                                                                                  |
| `pageNumber`              | `number \| null`                  | Positive integer or `null` (omitted/`null` for DOCX without layout pages)                                                                      |
| `pageRange`               | `{ start, end } \| null`          | Optional integer range (`end >= start`)                                                                                                        |
| `metadata`                | `IDocumentChunkMetadata`          | `sourceType`, `sectionTitle`, `headingPath[]`, `containsTable`, `sourcePage`, `chunkType`, `extractionMethod`                                  |
| `createdAt` / `updatedAt` | `Date`                            | Mongoose timestamps                                                                                                                            |

**Idempotent Replacement without Transactions:** `DocumentChunkRepository.replaceForVersionSafely` inserts replacement chunks under staging indexes (`STAGING_CHUNK_INDEX_OFFSET + idx`), deletes prior active chunks (`< STAGING_CHUNK_INDEX_OFFSET`), and promotes staged chunks to `0..n-1`. If staging insertion fails, staged rows are rolled back without discarding the previous valid chunk set; all owner reads filter out staged indices (`chunkIndex < STAGING_CHUNK_INDEX_OFFSET`).

**Standard Indexes (no index on `embedding`):**

- `{ documentVersionId: 1, chunkIndex: 1 }` (`unique: true`)
- `{ ownerId: 1, documentVersionId: 1 }`
- `{ ownerId: 1, documentId: 1, documentVersionId: 1 }`

### MongoDB Atlas Vector Search Configuration

Standard Mongoose indexes **do not** create an Atlas Vector Search index. LensVault stores the canonical index configuration artifact at `apps/backend/config/atlas-vector-search-index.json` (and programmatic helper `buildAtlasVectorSearchIndexDefinition()` in `apps/backend/src/config/database.ts`):

```json
{
  "collectionName": "document_chunks",
  "name": "document_chunks_vector_index",
  "type": "vectorSearch",
  "definition": {
    "fields": [
      {
        "type": "vector",
        "path": "embedding",
        "numDimensions": 1536,
        "similarity": "cosine"
      },
      {
        "type": "filter",
        "path": "ownerId"
      },
      {
        "type": "filter",
        "path": "documentId"
      },
      {
        "type": "filter",
        "path": "documentVersionId"
      }
    ]
  }
}
```

If `EMBEDDING_DIMENSIONS` is configured to another model's dimensions, update `numDimensions` in Atlas to match. Never truncate or pad vectors to match mismatched dimensions.

**Deployment vs. Verification Status (Important):**

1. **Definition Prepared (Completed)**: The index definition (`atlas-vector-search-index.json`) and pre-filter helper (`buildVectorSearchPreFilter`) are defined in code.
2. **Atlas Deployment (Manual/Ops Step)**: On MongoDB Atlas, create the search index on `document_chunks` using the Atlas UI (`Atlas Search -> Create Search Index -> JSON Editor`), Atlas CLI (`atlas clusters search indexes create`), or Atlas Admin API.
3. **Wait for `READY`**: Atlas asynchronously backfills vectors until the index status becomes `READY` (`queryable: true`).
4. **Live Atlas Verification Status**: **NOT deployed or verified against a live Atlas cluster yet** in the local development/test environment (`lensvault_test` uses standalone local MongoDB, where `$vectorSearch` is unavailable and automated tests mock the embedding provider cleanly without substituting ordinary MongoDB queries for vector search).

---

## 5. `conversations` (`ConversationModel`)

| Field                     | Type         | Constraints / Notes                                      |
| ------------------------- | ------------ | -------------------------------------------------------- |
| `_id`                     | `ObjectId`   | Primary key                                              |
| `ownerId`                 | `ObjectId`   | Ref `User`, required                                     |
| `title`                   | `string`     | Required, trimmed, 1–200 chars                           |
| `documentIds`             | `ObjectId[]` | Refs `Document`; validated against `ownerId` on creation |
| `messageCount`            | `number`     | Required, integer >= 0, default `0`                      |
| `lastMessageAt`           | `Date`       | Required, updated when messages are appended             |
| `createdAt` / `updatedAt` | `Date`       | Mongoose timestamps                                      |

**Indexes:**

- `{ ownerId: 1, updatedAt: -1 }`
- `{ ownerId: 1, lastMessageAt: -1 }`

---

## 6. `messages` (`MessageModel`)

| Field                  | Type                         | Constraints / Notes                                                                                                                                                                           |
| ---------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`                  | `ObjectId`                   | Primary key                                                                                                                                                                                   |
| `conversationId`       | `ObjectId`                   | Ref `Conversation`, required                                                                                                                                                                  |
| `ownerId`              | `ObjectId`                   | Ref `User`, required                                                                                                                                                                          |
| `role`                 | `MessageRole`                | `'user' \| 'assistant' \| 'system'`                                                                                                                                                           |
| `content`              | `string`                     | Required, min 1 char                                                                                                                                                                          |
| `citations`            | `IMessageCitation[]`         | `citationId`, `documentId`, `documentVersionId`, `versionNumber`, `chunkId`, `documentTitle`, `filename`, `pageNumber`, `pageRange`, `heading`, `headingPath`, `quotedText`, `relevanceScore` |
| `retrievedChunkIds`    | `ObjectId[]`                 | Refs `DocumentChunk` for audit traceability                                                                                                                                                   |
| `documentVersionIds`   | `ObjectId[]`                 | Refs `DocumentVersion` for active version auditability                                                                                                                                        |
| `insufficientEvidence` | `boolean`                    | Required, default `false`                                                                                                                                                                     |
| `model`                | `string \| null`             | Optional model identifier                                                                                                                                                                     |
| `tokenUsage`           | `IMessageTokenUsage \| null` | `{ promptTokens, completionTokens, totalTokens }`                                                                                                                                             |
| `createdAt`            | `Date`                       | Immutable timestamp (`updatedAt: false`)                                                                                                                                                      |

**Indexes:**

- `{ conversationId: 1, createdAt: 1 }`
- `{ ownerId: 1, conversationId: 1, createdAt: 1 }`

---

## Document Versioning, Isolation & Deletion Dependencies

- **Version Isolation**: Every chunk belongs to a specific `documentVersionId`. Replacement uploads create `versionNumber + 1`, process chunks against the new `documentVersionId`, and switch `Document.currentVersionId` only when ready. Retrieval pre-filters (`buildVectorSearchPreFilter`) restrict `$vectorSearch` to active `currentVersionId`s owned by `ownerId`.
- **Cascading Deletion Order**:
  1. Transition `Document.status` to `deleting` so retrieval excludes it immediately.
  2. Delete `document_chunks` for `{ ownerId, documentId }`.
  3. Delete `document_versions` for `{ ownerId, documentId }` and remove binary objects matching each `storageKey`.
  4. Mark/delete the parent `documents` record and handle stale citations gracefully.
