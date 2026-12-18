# Progress

## Phase 0 — Monorepo foundation

Implementation is complete. Git was already initialized. The workspace includes pnpm and Turborepo, shared lint and formatting rules, an environment template, and a GitHub Actions verification workflow. The WXT extension builds a Chrome Manifest V3 popup with two disabled feedback actions. See [the foundation plan](plans/MODULE_00.md).

| Local check                      | Result                                                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | Installed successfully with pnpm 10.34.10 and Node.js 22.15.0.                                                                |
| `pnpm format:check`              | Passed.                                                                                                                       |
| `pnpm lint`                      | Passed with zero warnings.                                                                                                    |
| `pnpm typecheck`                 | WXT type generation and strict TypeScript passed.                                                                             |
| `pnpm build`                     | Produced `apps/extension/.output/chrome-mv3`.                                                                                 |
| `pnpm test`                      | One smoke test passed. It checked the MV3 popup entry, bundled script, and absence of page access in the production manifest. |
| `pnpm dev`                       | Started the watch server and produced `apps/extension/.output/chrome-mv3-dev`.                                                |

Local environment files, dependency directories, and generated extension artifacts are ignored by Git. The GitHub Actions workflow is ready for its first run. [Loading the popup in Chrome](../README.md#load-the-extension) remains a manual check.

## Phase 1 — Browser extension prototype

Implementation is complete. The popup starts and stops feedback on the active page and lists or deletes local records. The page overlay supports pointer and keyboard selection, the feedback form, numbered session pins, and optional technical context. See [the completed roadmap](plans/MODULE_01.md) and [local demo instructions](../README.md#try-the-local-demo).

| Verification                                                                        | Result                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm install --frozen-lockfile`                                                    | Passed with Node.js 22.15.0 and pnpm 10.34.10. The lockfile required no changes.                                                                                                                                               |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`                                  | Passed.                                                                                                                                                                                                                        |
| `pnpm build`                                                                        | Produced `apps/extension/.output/chrome-mv3`.                                                                                                                                                                                  |
| `pnpm test`                                                                         | Five tests passed. Coverage includes the manifest and popup bundle, URL redaction, draft validation, context filtering, and storage retries and deletion.                                                                      |
| Chrome 158.0.8127.108, isolated headless profile with the unpacked production build | Passed toolbar activation, repeated start, tab isolation, restricted-page handling, unchanged demo layout, mouse and keyboard selection, cancel, Escape, Stop, reload, extension invalidation, and restored page interactions. |
| Chrome storage and privacy                                                          | Two entries saved with numbered pins. Verified context redaction and opt-out, persistence after closing and restarting Chrome with the same profile and reloading the unpacked build, and deletion across popup sessions.      |

Hosted CI has yet to run against this checkout.

## Complete MVP

The local MVP is implemented and verified. It includes the FastAPI and PostgreSQL service, Next.js dashboard, linked Chrome extension, standalone guest widget, and shared feedback and OpenAPI client packages. The [approved roadmap](plans/MVP.md) was executed as one implementation workstream.

| Verification                         | Result                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Locked installs and workspace checks | pnpm frozen installation and uv locked sync passed. Prettier, ESLint, strict TypeScript, Ruff format and lint, and strict mypy passed. Local JavaScript checks used concurrency 1 to stay within host memory.                                                                                                                                                         |
| PostgreSQL and API                   | Alembic migrations and schema comparison passed. Four pytest integration tests passed against a fresh PostgreSQL database, including session rotation, CSRF, password reset, PKCE, cross-tenant denials, private image access, guest comment visibility, optional email notification, and concurrent idempotent submission.                                           |
| JavaScript and build artifacts       | Seven extension and feedback-core tests passed. Dashboard, widget, and extension production builds succeeded. The widget bundle and Chrome ZIP were created locally.                                                                                                                                                                                                  |
| Dashboard in Chrome                  | Playwright covered registration, email verification, sign-in, workspace and project setup, task creation, comments, resolution, and persistence after reload. The active board had zero violations in the configured axe WCAG A/AA rule scan.                                                                                                                         |
| Chrome extension and widget          | Chrome 158 verified guest invitation exchange, visual selection, guest submission and comment. The unpacked extension linked through the Chrome identity flow, submitted context and an actual screenshot to the selected project, restored a saved pin, showed a detached pin, and recovered a queued draft after an injected network failure with one task created. |

The database checks used a loopback native PostgreSQL instance and the browser checks used the local file mailer and private filesystem storage. Docker image build, an actual R2 bucket, hosted SMTP and CI, and deployment remain unverified. Local release verification does not cover hosted infrastructure or Web Store submission. No services were deployed.

## MVP review and approved high-priority fixes

The [MVP integration audit](reviews/MVP.md) is complete. The approved H1–H3 fixes are complete. The local API now uses a restricted Neon role and a separate direct Alembic credential. Task edits preserve omitted fields and reject stale revisions. Authentication checks rate limits before opening a request transaction and supports distinct client limits behind a trusted ingress.

| Verification       | Result                                                                                                                                                                                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL and API | Six pytest integration tests passed with disposable PostgreSQL. The suite covered partial edits, concurrent saves, trusted client budgets, spoofed metadata, and a one-connection pool. Alembic found no pending differences on disposable PostgreSQL or on Neon. |
| Live local Neon    | Fresh connections on both Neon endpoints rejected the old password. The API used the restricted pooled role. Privilege checks, readiness, dashboard sign-in, access to the existing demo workspace, and sign-out passed.                                          |
| Workspace          | JavaScript lint, type checking, seven tests, and all three production builds passed. Python lint, formatting, and strict type checks passed. The generated OpenAPI contract matches the API.                                                                      |

The Chrome Playwright workflow passed with disposable PostgreSQL. It verified that the dashboard preserves a draft on conflict, reloads the other client's saved changes on request, and can save again afterward.

Medium- and low-priority findings await approval. Hosted ingress has yet to be verified. No deployment was performed.
