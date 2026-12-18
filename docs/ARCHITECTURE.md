# Architecture

The monorepo contains independently buildable Next.js dashboard, WXT extension, Vite widget and FastAPI API applications. pnpm and Turbo manage the JavaScript workspace. uv manages the Python environment. PostgreSQL owns persistent product data. The private attachment backend uses the local filesystem during development and can use an R2-compatible bucket.

The dashboard sends browser requests through its same-origin `/api/v1` proxy with a fixed FastAPI upstream. The extension's service worker owns Chrome tab activation, account linking, screenshots, and its IndexedDB outbox. The widget loads as one classic JavaScript bundle and authenticates on an allowed website origin. Both visual clients share selection context, URL redaction, pin positioning, and target relocation through `packages/feedback-core`.

`packages/api-client` contains one generated OpenAPI type contract and the typed request client used by all three frontends. API routers are organized by account, workspace/project, task/feedback, widget, and attachments. Database operations run in request transactions. Failed project feedback submissions retain their client identity for safe retry.
