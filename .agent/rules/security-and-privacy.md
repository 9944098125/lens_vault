---
description: Security, authentication, user isolation, database access security, file upload safety, and privacy rules for LensVault.
trigger: always_on
---

# Security and Privacy Rules

## Strict User-Level Isolation & Database Access

- Every user-owned resource (`Document`, `DocumentVersion`, `DocumentChunk`, `Conversation`, `Message`, uploaded files) must store and index `ownerId`.
- Derive `ownerId` exclusively from verified authentication context (`req.user.id` via `resolveAuthenticatedOwnerId(req)`). Never trust client-supplied `userId` or `ownerId` in request bodies, query strings, or headers.
- Every repository read, update, vector pre-filter (`buildVectorSearchPreFilter`), and delete query must enforce `ownerId` (using helpers in `src/integrations/database/ownership.ts`) and verify parent document/conversation ownership before creating child records.
- Never retrieve chunks across superseded or deleted document versions; always filter by active `documentVersionId`.
- Protect sensitive fields (`User.passwordHash` via `select: false` and `toJSON`/`toObject` transforms; exclude `MessageRole.SYSTEM` records from client-facing message queries).

## Authentication & Secrets

- Sign and verify JWTs with `jose` using dedicated `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values; hash passwords with `bcryptjs`.
- Store refresh/session tokens in `HttpOnly`, `SameSite`, and `Secure` (in production) cookies.
- Never hardcode secrets or expose `MONGODB_URI`, JWT secrets, `AI_API_KEY`, or internal file paths to the frontend or logs.

## Input & File Upload Security

- Validate MIME types, extensions, file signatures/contents, and `MAX_FILE_SIZE` limits on upload; store SHA-256 `checksum` and generated `storageKey` references (never raw file bytes) in MongoDB.
- Store uploaded files using generated UUID/crypto identifiers outside public web roots; never use raw user-supplied filenames for filesystem paths.
- Never log raw uploaded document contents, extracted chunks, embedding vectors, user prompts containing sensitive data, or credentials.

## Complete Deletion Guarantees

- Document deletion and version replacement workflows must cascade cleanly across:
  1. Original uploaded files on disk/storage
  2. Extracted text and `DocumentVersion` records
  3. All `DocumentChunk` records and vector embeddings
  4. Document metadata and stale references in conversations/citations
