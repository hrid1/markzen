# API

FastAPI serves domain routes under `/api/v1` and exposes `GET /health` and `GET /ready`. The dashboard uses HttpOnly session cookies over the same-origin Next.js proxy. The extension uses a scoped bearer token exchanged through S256 PKCE. Widget endpoints use a project query key, exact website origin, and, for private actions, a scoped guest bearer token.

For the authoritative route and schema list, use the running API's `/docs` or `/openapi.json`. On API changes, export the contract from `apps/api` with `uv run python -m scripts.export_openapi` and run `pnpm --filter @markzen/api-client generate` from the root.

Task lists accept bounded pagination, search, archive visibility, and an assignee filter. Feedback submission accepts a client-generated ID for idempotent retry. Request attachment URLs through the authorized API, upload with the declared image type, and complete the reservation before making the attachment available.

For `PATCH /tasks/{task_id}`, include the exact `updated_at` value from the task as `expected_updated_at` and send the fields to change. Omit fields to preserve their values. Clear the assignee or due date with `null` and clear labels with an empty list. A stale version returns HTTP 409 so the client can reload the current task before retrying.
