---
description: Frontend engineering conventions for apps/frontend (Next.js App Router, Tailwind CSS, shadcn/ui, React Query, forms, accessibility).
trigger: model_decision
---

# Frontend Development Rules

## Next.js App Router

- Default to Server Components; add `'use client'` only where browser APIs, interactivity, state, or React Query hooks are required.
- Separate public/auth routes (`(auth)/` with `PublicShell` + `GuestOnlyRoute`) from authenticated workspace routes (`(dashboard)/` with `ProtectedRoute` + `AppShell`).
- Use route-level `loading.tsx`, `error.tsx`, and `not-found.tsx` boundaries cleanly.
- Never access server-only secrets in client components or `NEXT_PUBLIC_*` environment variables.
- Organize domain modules under `src/features/` (`auth`, `dashboard`, `documents`, `conversations`, `chat`, `settings`) and never fabricate backend data or nonfunctional controls for unimplemented endpoints.

## UI, Styling, and shadcn/ui

- Use shadcn/ui primitives under `src/components/ui/` and compose them in `src/components/shared/` and `src/components/layout/`.
- Use Tailwind CSS v4 utility classes and CSS design tokens defined in `src/styles/globals.css`. Avoid inline styles and arbitrary raw hex colors when theme tokens exist.
- Use `cn()` from `@/lib/utils` for conditional class composition.
- Use `lucide-react` for icons and `sonner` for toast notifications.

## Data Fetching & Forms

- Route all HTTP requests through `apiClient` (`src/lib/api-client.ts`) and typed service modules in `src/services/`.
- Use TanStack React Query for server state, caching, and invalidation with consistent query keys.
- Use React Hook Form with `@hookform/resolvers/zod` and shared Zod schemas from `@lensvault/shared` where applicable.

## Accessibility & Responsiveness

- Use semantic HTML landmarks (`header`, `main`, `nav`, `footer`) and proper heading hierarchy.
- Provide explicit `aria-label` attributes for icon-only buttons and `role="status"` / `role="alert"` for loading and error feedback.
- Ensure all views work cleanly across mobile, tablet, and desktop viewports and support keyboard navigation and light/dark themes.
