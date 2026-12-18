# Markzen MVP code review and integration audit

**H1–H3 fixed and verified.** The medium- and low-priority findings await approval. The original audit below covers the [approved MVP roadmap](../plans/MVP.md), the implementation and test coverage, and the running localhost stack with Neon. Its Neon checks used read-only SQL and HTTP reads. Its PostgreSQL test suite ran against a fresh, disposable loopback database.

## Findings

### P0 Critical

No P0 findings surfaced in this audit.

### P1 High

#### H1. The local API connects to Neon with a schema-owner credential

**Evidence and impact.** The live Neon check confirmed the configured role owns the task table and has `CREATE` on the public schema. The same SQLAlchemy engine serves application requests and Alembic migrations. The Neon password was previously shared in chat, and rotation has not been confirmed. A disclosed runtime credential with ownership can alter or drop Markzen data and schema objects. The API environment and demo login files are Git-ignored. [Runtime engine](../../apps/api/app/db.py#L13) · [Migration connection](../../apps/api/alembic/env.py#L1)

**Recommended fix.** Rotate the disclosed credential and use separate migration and application roles. Give the application role only the grants it needs on a dedicated development branch or database. Verify ordinary API operations under the restricted role and verify that it cannot perform schema changes. [Neon credential rotation guidance](https://neon.com/faqs)

#### H2. Updating a task title can reset its workflow and erase other fields

**Evidence and impact.** `PATCH /tasks/{task_id}` uses the create schema. A title-only input is valid and was confirmed to materialize seven unset fields, including an empty description, Backlog status, and a null assignee. The handler dumps and writes those values. The dashboard also submits a full snapshot, so a stale form can overwrite another team member's recent change. [Request schema](../../apps/api/app/contracts.py#L127) · [Task update](../../apps/api/app/modules/tasks.py#L286) · [Dashboard task editor](../../apps/dashboard/components/task-panel.tsx#L70)

**Recommended fix.** Preserve omitted fields and handle explicit clears separately. Prevent stale edits from overwriting concurrent changes by comparing a task revision or other concurrency token. Verify title-only edits, explicit clears, and simultaneous edits from two clients.

#### H3. Dashboard users share one registration and sign-in rate-limit bucket

**Evidence and impact.** The Next proxy forwards cookies, origin, and content type. FastAPI derives its IP key from the proxy connection and applies the same limits to successful requests. Users behind one proxy instance share the 15 registrations and 60 sign-in requests allowed per 15-minute window. Each rate-limit check also opens a second connection while the request transaction holds its first, so pool saturation can stall these endpoints. [Dashboard proxy](../../apps/dashboard/app/api/v1/%5B...parts%5D/route.ts#L17) · [Authentication limits](../../apps/api/app/modules/auth.py#L79) · [Client key and limiter](../../apps/api/app/security.py#L110) · [Request transaction](../../apps/api/app/db.py#L16)

**Recommended fix.** Enforce client-address limits at a trusted ingress or propagate a trusted client identity, and keep per-account controls. Avoid holding a request pool connection while checking a limit on a second connection. Verify traffic from different clients, a saturated pool, and attempted forwarding-header spoofing in an isolated environment.

### P2 Medium

#### M1. Revoked project members can still receive new activity notifications

Project access removal deletes the membership row. A removed member can still remain the reporter or assignee on an existing task. Later comments or moves use those IDs to create inbox entries and optional email. The inbox checks the recipient ID and returns task IDs and event information without checking current project access. Filter both dispatch and reads by current permission. Test removal followed by a project update and verify both inbox and email delivery. [Membership removal](../../apps/api/app/modules/projects.py#L330) · [Notification dispatch](../../apps/api/app/modules/tasks.py#L47) · [Inbox query](../../apps/api/app/modules/tasks.py#L527)

#### M2. Guests cannot reliably reopen a discussion after leaving the page

The widget holds the guest session and selected thread in memory and removes the invitation fragment. Reloading or opening another page starts a fresh widget without that session. The only route for rediscovering guest submissions is the pin list, which requires saved technical context. A guest who opts out of context can only open that task's comments immediately after creating it. Add a scoped list of the guest's submissions and a way for the invited guest to resume access. Verify reload with and without saved context across two projects. [Widget session lifecycle](../../apps/widget/src/main.ts#L61) · [Widget submit and thread](../../apps/widget/src/main.ts#L354) · [Pin filter](../../apps/api/app/modules/tasks.py#L210)

#### M3. The extension retries permanent failures as offline feedback

The outbox catches every transmission error and leaves the entry queued. Archived projects, removed access, or rejected attachment completion all appear as generic offline feedback. A previously uploaded item is retained with the same upload ID even if its reservation or file can no longer be completed. Add separate retryable, relink, blocked, and recoverable attachment states. Let the user view the reason and discard or explicitly recover the draft. Test both a transient failure and a permanent authorization or attachment error. [Upload and completion](../../apps/extension/src/feedback/remote.ts#L175) · [Outbox retry](../../apps/extension/src/feedback/remote.ts#L221)

#### M4. Screenshot validation checks the active tab at two instants

The extension queries the active tab before and after Chrome's capture. Chrome captures the active tab in the supplied window, and matching snapshots cannot prove the target stayed active for the capture interval. The risk applies when a different tab is capture-eligible, such as a tab that already has a temporary grant. Reject a capture if tab activation, focus, or document identity changes while it is in flight. Test a target change during capture and verify that no image is persisted. This is a static finding. [Capture implementation](../../apps/extension/entrypoints/background.ts#L156) · [Chrome capture API](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-captureVisibleTab)

#### M5. The dashboard silently omits tasks beyond the first page

The server supports `limit` and `offset`, but Board, Task List, and My Tasks always request a single page of 250 items. Priority and status filters run on that page in the browser. Matching tasks beyond the first page disappear from columns and filters. Add pagination or incremental loading and apply filters to the full server-side result set. Verify a project above 250 tasks with a filter that matches items outside the first page. [Dashboard query](../../apps/dashboard/components/workbench.tsx#L95) · [API pagination](../../apps/api/app/modules/tasks.py#L234)

#### M6. Workspace removal, ownership transfer, and data deletion are incomplete

The application offers workspace role changes, project membership removal, project archive, and attachment deletion. It lacks removal from a workspace, ownership transfer, workspace deletion, and account or project deletion. Owners lack a complete offboarding and data-removal workflow under the approved governance and privacy requirements. Define these owner and self-service actions, including session revocation, dependent records, and attachment cleanup. Test that a removed user loses every access path and that deletion preserves unrelated workspaces. [Workspace and project routes](../../apps/api/app/modules/projects.py#L150) · [Account routes](../../apps/api/app/modules/auth.py#L186) · [Roles](../../PROJECT_SPEC.md#5-user-roles-and-permissions) · [Security requirements](../../PROJECT_SPEC.md#17-authentication-and-security)

#### M7. Normal refreshes in two dashboard tabs can revoke the active session

The dashboard serializes refresh within one JavaScript runtime. Two tabs may send the same refresh cookie when an access session expires. The first refresh rotates it and the second sees the used token and revokes the replacement family. Coordinate refresh across tabs while preserving replay protection. Test simultaneous refresh in two browser tabs and independent replay of an old cookie. [Dashboard refresh](../../apps/dashboard/components/client.ts#L3) · [Rotation and replay handling](../../apps/api/app/modules/auth.py#L127)

#### M8. Hosted attachment uploads enforce the size limit after accepting the object

The local receiver caps the incoming stream. The R2 reservation signs the content type alone, and completion checks size after the staging object reaches storage. An oversized staged object can consume storage and transfer, and upload reservations lack per-user or per-project quota controls. Bind admissible size at upload where the provider supports it, enforce quotas, and verify staging cleanup. The audit did not contact an R2 bucket. [Signed transfer](../../apps/api/app/modules/attachments.py#L46) · [Local upload limit](../../apps/api/app/modules/attachments.py#L120) · [Hosted completion](../../apps/api/app/modules/attachments.py#L155) · [R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)

#### M9. The production mailer transports account links without TLS or authentication

Production settings require a mail host. The mailer opens a plain SMTP connection with no authentication or STARTTLS support. Configuring a remote mail server would send password reset, verification, and invitation links over that hop without application-enforced transport encryption. Require authenticated SMTP over TLS or define an explicitly trusted local relay, and keep file mail and Mailpit available for development. Exercise a production-style mail transport without sending mail to real recipients. [Production configuration](../../apps/api/app/config.py#L26) · [SMTP implementation](../../apps/api/app/mail.py#L10) · [Python SMTP TLS reference](https://docs.python.org/3/library/smtplib.html#smtplib.SMTP.starttls)

#### M10. Readiness accepts any nonempty migration version table

`/ready` returns 200 when `alembic_version` contains one row. A reachable database on a stale or unrelated revision can pass, even if expected columns are missing. Compare the database revisions with the application's accepted schema heads and verify both a stale database and a current one. The current Neon database independently matched the expected head during the audit. [Readiness handler](../../apps/api/app/main.py#L82)

#### M11. Several roadmap acceptance checks lack repeatable integration coverage

CI runs the JavaScript workspace checks and PostgreSQL-backed API tests. The single Playwright test covers owner onboarding, task creation, status editing, and a board accessibility scan. The repository lacks a repeatable cross-client test for Chrome and guest feedback reaching the same dashboard, rejected board movement and rollback, screenshot handling on a tab change, and two-project authorization across notifications and attachments. Prior manually recorded browser checks remain useful evidence. Add focused tests for those gaps against a disposable database and run the browser suite in CI. [Acceptance matrix](../plans/MVP.md#acceptance-and-verification) · [CI definition](../../.github/workflows/ci.yml) · [Dashboard browser test](../../apps/dashboard/tests/workflow.spec.ts#L6) · [API integration tests](../../apps/api/tests/test_product.py)

#### M12. A changed page can attach a pin to the wrong same-tag element

Without a stable ID or test ID, the shared capture code stores an ancestry selector that uses `nth-of-type`. Relocation accepts a unique selector match with the same tag. Inserting a sibling of the same tag can make the old selector resolve to a different element. This affects the widget and extension and can misdirect the person resolving feedback. Capture and check an independent, privacy-safe fingerprint for ambiguous structural selectors, and mark low-confidence matches as detached. Add a regression case for a sibling inserted before the original target. [Structural selector](../../packages/feedback-core/src/context.ts#L16) · [Pin matching](../../packages/feedback-core/src/pins.ts#L3)

### P3 Low

#### L1. OpenAPI drift can pass CI

The project checks in generated TypeScript declarations. CI builds them and tests the Python API independently. It does not regenerate the declarations from the current FastAPI schema and compare them. Add a deterministic regeneration check to CI. [Contract generation](../../README.md#verify) · [CI jobs](../../.github/workflows/ci.yml)

#### L2. Neon attachment rows still depend on one local filesystem

The local stack stores attachment metadata in Neon and image bytes on disk. A second local API instance using the same branch and its own storage directory can list an attachment and then fail to serve its file. The current single-host demo works with the local adapter. Document the one-instance assumption for shared Neon development or configure shared private attachment storage before using the branch from multiple machines. [Attachment path and URL](../../apps/api/app/modules/attachments.py#L38) · [Local download](../../apps/api/app/modules/attachments.py#L211)

## Verification performed

| Area                        | Audit result                                                                                                                                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| JavaScript                  | Root formatting and lint passed. The five extension and two shared feedback tests passed against the existing local build artifacts.                                                                                                       |
| Python and local PostgreSQL | Ruff formatting and lint, strict mypy, four integration tests, and Alembic schema comparison passed. Pytest used a newly initialized loopback cluster and the dedicated audit database.                                                    |
| Live Neon                   | A read-only transaction confirmed the expected Alembic head and 17 of 17 application tables. The configured URL requires TLS and channel binding. The API readiness endpoint returned 200.                                                 |
| Live localhost endpoints    | Dashboard, widget bundle, and extension demo returned 200. The unauthenticated dashboard profile returned 401. Widget requests returned 200 for the allowed origin, 403 for a disallowed origin, and 401 for pins without a guest session. |
| Mutation boundaries         | The Neon database received no test writes. The production build, Playwright mutations, hosted CI, Docker image build, live R2, and hosted SMTP were outside this review run.                                                               |

## Approved fixes and verification

| Finding | Resolution and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1      | Switched the local API to a restricted, pooled runtime role on the existing Markzen Neon database. Rotated the shared owner password and verified that fresh pooled and direct connections reject it. The rotated owner credential is stored separately for direct Alembic access. The runtime role has the expected task update grant and lacks task ownership, table truncation, and schema creation privileges. Live API readiness, dashboard sign-in, access to the existing demo workspace, and sign-out passed. Alembic found no pending schema differences on Neon. |
| H2      | Task PATCH applies only supplied fields and requires the task revision. Explicit null clears the assignee or due date. Concurrent saves using the same revision yield one success and one `409`. The dashboard preserves an unsaved draft after a conflict and offers an explicit reload.                                                                                                                                                                                                                                                                                  |
| H3      | Authentication applies per-account limits and, with trusted ingress configured, per-client limits from signed address metadata. Authentication rate checks finish their own transaction before the business transaction starts. PostgreSQL integration tests verified distinct client budgets behind a shared proxy, rejection of spoofed and missing metadata in production settings, and completion with a one-connection pool. Local requests without trusted ingress use per-account limits. The hosted ingress configuration has yet to run in a hosted environment.  |

The targeted Python and workspace checks passed. The Chrome Playwright workflow used disposable PostgreSQL and verified that the conflict preserves the unsaved title, reloading shows the other client's saved description, and the owner can then save and resolve the task. Approval is pending for any medium- or low-priority fixes.
