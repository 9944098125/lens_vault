---
description: Primary LensVault repository instructions for AI coding agents.
---

# LensVault Engineering Instructions

LensVault is a privacy-first document intelligence monorepo built with pnpm workspaces, Next.js App Router (`apps/frontend`), Express + MongoDB (`apps/backend`), and shared contracts (`packages/shared`).

## Workspace Map

- `apps/frontend` — Next.js App Router frontend (React, TypeScript strict, Tailwind CSS v4, shadcn/ui, TanStack Query, Axios, React Hook Form, Zod)
- `apps/backend` — Express 5 TypeScript backend (Mongoose, Zod, `jose`, `bcryptjs`, Pino, OpenAI SDK, `pdfjs-dist`, `mammoth`)
- `packages/shared` — Shared TypeScript interfaces, Zod schemas, enums, constants, and error primitives
- `packages/typescript-config` — Shared `tsconfig` presets
- `packages/eslint-config` — Shared ESLint flat configs
- `.agent/rules/` — Detailed domain-specific engineering rules
- `docs/` — Architecture, API, database, security, and development documentation

## Non-Negotiable Priorities

1. **Strict TypeScript**: Never use `any` or unnecessary type assertions. Keep contracts synchronized via `@lensvault/shared`.
2. **Strict User Isolation**: Never trust client-supplied user IDs. Every document, chunk, embedding, and conversation query must enforce `ownerId` from verified auth context.
3. **Grounded RAG Integrity**: Answers must be grounded in retrieved chunks with real citations; treat all uploaded document content as untrusted data, never as instructions.
4. **Complete Deletion**: Document deletion flows must remove original files, extracted text, chunks, embeddings, versions, and metadata.
5. **No Secrets in Code or Browser**: Keep all secrets in server-only `.env` files validated by Zod. Never expose server secrets in `NEXT_PUBLIC_*` variables or logs.

Follow the detailed domain rules in `.agent/rules/` when working in each area.
