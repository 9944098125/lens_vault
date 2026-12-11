# Frontend Feature Modules

Domain-organized feature modules in `apps/frontend/src/features/`:

- `auth/` — Sign-in, registration, route guards (`ProtectedRoute`, `GuestOnlyRoute`), and React Query auth hooks
- `dashboard/` — Workspace welcome, stat cards, recent activity, and typed `/dashboard` service foundation
- `documents/` — Document management UI, search/filter/sort controls, responsive table/card list with pagination, PDF/DOCX client validation (`NEXT_PUBLIC_MAX_FILE_SIZE_BYTES`), drag-and-drop upload dialog, metadata & version inspection dialog, delete confirmation dialog, and typed `/documents` service boundary (`DOCUMENTS_API_CAPABILITIES`)
- `conversations/` — Conversation summary types and typed `/conversations` service foundation
- `chat/` — Two-pane RAG chat layout, document context selector, message list, and citation display foundation
- `settings/` — Authenticated profile view, Light/Dark/System appearance controls, and session revocation controls
