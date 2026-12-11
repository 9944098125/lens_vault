---
description: General TypeScript, monorepo structure, naming, and clean code conventions for LensVault.
trigger: always_on
---

# General Development Rules

## TypeScript-First Development

- Write strict TypeScript across every app and package.
- Never use `any`; use `unknown` with runtime validation (Zod) or explicit type narrowing instead.
- Avoid unnecessary type assertions (`as Foo`) and non-null assertions (`!`).
- Prefer `import type` for type-only imports.
- Define shared contracts, enums, and validation schemas in `packages/shared` rather than duplicating them across `apps/frontend` and `apps/backend`.

## Naming & Organization

- Use `kebab-case` for file names (e.g., `api-client.ts`, `error-handler.ts`, `loading-state.tsx`).
- Use `PascalCase` for React components, classes, interfaces, type aliases, and enums.
- Use `camelCase` for functions, hooks (`use*`), variables, and object properties.
- Use `SCREAMING_SNAKE_CASE` for module-level constants.
- Keep folder boundaries clean: never import `apps/backend` code from `apps/frontend` or vice versa; communicate only through HTTP APIs and `@lensvault/shared`.

## Clean Code & Dependency Discipline

- Keep functions small, cohesive, and single-purpose with shallow nesting and early returns.
- Avoid unnecessary abstractions, premature factories, and circular imports.
- Never hardcode secrets, credentials, tokens, or API keys.
- Do not add new dependencies unless clearly justified and verified compatible with the current workspace stack.
