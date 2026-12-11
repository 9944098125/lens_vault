# Development Guidelines

## 1. Coding Standards

- **TypeScript Strict Mode**: Enabled everywhere via `@lensvault/typescript-config`. Avoid `any`, non-null assertions (`!`), and unnecessary casts.
- **Shared Contracts First**: Place API response shapes, enums, constants, and shared Zod schemas in `packages/shared`.
- **Small, Cohesive Modules**: Separate HTTP concerns (routes/controllers) from domain logic (services) and external SDKs (integrations).
- **Formatting & Linting**: Enforced automatically by ESLint 9 flat configs (`@lensvault/eslint-config`) and Prettier (`.prettierrc.json`).

### Frontend Component & Styling Conventions

- **Server vs. Client Components**: Keep App Router `page.tsx` and `layout.tsx` files as Server Components where possible; push interactive hooks, forms, and React Query usage down into `'use client'` feature views (`features/*/components/*-view.tsx`) and layout widgets.
- **Design System & Primitives**: Build on `src/components/ui/` (shadcn/ui), `src/components/shared/`, and semantic CSS tokens in `src/styles/globals.css` (`primary`, `muted`, `success`, `warning`, `destructive`, `sidebar`). Avoid inline styles or hardcoded raw colors.
- **No Fake Controls or Data**: Only expose interactive actions backed by implemented endpoints or client-side state (e.g., search/filter/theme); mark upcoming backend actions as clearly disabled/deferred rather than faking results.

---

## 2. Naming Conventions

- **Files**: `kebab-case` (e.g., `health.controller.ts`, `query-client.ts`, `loading-state.tsx`).
- **Types / Interfaces / Classes / React Components / Enums**: `PascalCase`.
- **Functions / Hooks / Variables**: `camelCase` (`useApiHealth`, `sendSuccess`).
- **Constants**: `SCREAMING_SNAKE_CASE`.

---

## 3. Git Workflow & Commit Conventions

Commits are validated by **Husky** + **Commitlint** using [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(optional scope): <lowercase subject>
```

Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.

Examples:

- `feat: initialize lensvault monorepo foundation`
- `chore(eslint): configure flat config presets`
- `fix(api): handle malformed zod query params`
- `docs: update database design for document versions`

Pre-commit hooks run `lint-staged` on staged files only (ESLint `--max-warnings=0` and Prettier `--check`) to keep commits fast without skipping quality gates.

---

## 4. Testing Expectations

- **Unit & Shared Schema Tests**: Vitest (`packages/shared/tests/`, `apps/frontend/tests/`, `apps/backend/tests/`).
- **API Integration Tests**: Vitest + Supertest against `createApp()`.
- **E2E Tests**: Playwright (`apps/frontend/tests/e2e/`).
- Every new feature PR should include tests covering happy paths, validation errors, authorization/user isolation, and edge cases.

---

## 5. Pull Request Checklist

Before opening or merging a PR:

- [ ] `pnpm lint` passes with zero errors or warnings
- [ ] `pnpm format:check` passes
- [ ] `pnpm typecheck` passes across all workspaces
- [ ] `pnpm test` passes across all workspaces
- [ ] `pnpm build` succeeds cleanly
- [ ] Documentation (`docs/` and `README.md`) reflects any architectural or API changes
