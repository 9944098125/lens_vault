---
description: Testing, type checking, linting, and quality verification rules for LensVault.
trigger: model_decision
---

# Testing and Code Quality Rules

## Automated Checks

- Every change must pass `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, and `pnpm test`.
- Keep Vitest unit/integration tests fast and deterministic; use Supertest against `createApp()` for Express route and middleware testing.
- Reserve Playwright (`tests/e2e/`) for end-to-end user flows across frontend and backend.

## Required Test Coverage for Future Features

- **User Isolation**: Explicitly test that User A cannot read, query, cite, replace, or delete User B's documents, versions, chunks, or conversations.
- **Document Lifecycle**: Test upload validation, text extraction, chunking, indexing states (`pending` -> `processing` -> `indexed` / `failed`), version replacement, and complete cascading deletion.
- **RAG & Safety**: Test citation accuracy, insufficient-evidence handling, version isolation during retrieval, and prompt injection resistance.
- **Auth & Validation**: Test invalid payloads, expired/malformed JWTs, cookie flags, and rate limiting.
