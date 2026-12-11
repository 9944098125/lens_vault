---
description: Backend engineering conventions for apps/backend (modular Express architecture, Mongoose, repositories, Zod validation, error handling, logging).
trigger: model_decision
---

# Backend Development Rules

## Modular Architecture & Separation of Concerns

- Keep `src/app.ts` (Express app assembly) separate from `src/server.ts` (DB initialization via `initializeDatabase`, HTTP listening, `SIGINT`/`SIGTERM` graceful shutdown).
- Organize domain logic inside `src/modules/<feature>/` (`users`, `documents`, `document-versions`, `document-chunks`, `conversations`, `messages`, `health`, plus reserved boundaries `ingestion`, `embeddings`, `retrieval`, `chat`).
- Place shared cross-cutting primitives in `src/common/` (`errors/`, `middlewares/`, `utils/`, `constants/`, `types/`) and external adapters in `src/integrations/` (`database/`, `ai/`).
- Keep database access inside Mongoose models and repositories (`*.model.ts`, `*.repository.ts`); controllers must never invoke Mongoose directly.

## Validation, Responses, and Error Handling

- Validate every request (`body`, `query`, `params`) with Zod using `validateRequest` before reaching controllers.
- Return standardized `ApiSuccessResponse<T>` envelopes via `sendSuccess` and throw `AppError` subclasses (`ValidationError`, `NotFoundError`, `UnauthorizedError`, `ForbiddenError`, `ConflictError`, `DatabaseError`, `InternalServerError`).
- Let `errorHandler` map `AppError`, `ZodError`, and Mongoose validation/cast/duplicate-key errors into `ApiErrorResponse` without leaking stack traces or MongoDB internals.

## Mongoose, Ownership, and Vector Retrieval

- Validate environment configuration at startup via `src/config/env.ts` (including `ACCESS_TOKEN_EXPIRY`, `REFRESH_TOKEN_EXPIRY`, `EMBEDDING_DIMENSIONS`).
- Protect authenticated routes with `authenticate` (`src/common/middlewares/authenticate.ts`) and state-changing cookie routes with `csrfProtection` (`src/common/middlewares/csrf.ts`), deriving ownership exclusively via `resolveAuthenticatedOwnerId(req)`.
- Use explicit schemas and non-duplicated indexes; never add a standard Mongoose index on `embedding` arrays (MongoDB Atlas Vector Search indexes `embedding` separately).
- Always scope queries, updates, deletes, and vector pre-filters (`buildVectorSearchPreFilter`) by `ownerId` and active `documentVersionId`.
- Cover schema validation, unique constraints, ownership isolation, error mapping, and database connection lifecycle with Vitest + Supertest tests.

## Security & Logging

- Apply `helmet`, strict `cors` (`corsOptions` from `src/config/cors.ts`), `cookie-parser`, and rate limiting.
- Use Pino (`logger`) for structured logs with secret/header/URI redaction; never use `console.log` in backend runtime code.
