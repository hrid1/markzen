# MARKZEN — MASTER PROJECT SPECIFICATION

## 1. Role and objective

Act as a senior full-stack software engineer, SaaS architect, browser extension specialist, UI/UX engineer and security-conscious technical lead.

Build a production-oriented, multi-tenant SaaS application named **Markzen**, inspired by the core functionality of BugHerd, Marker.io and Usersnap.

Do not copy their proprietary code, branding or interface designs. Build an original product.

Product tagline: Mark. Resolve. Ship.

Markzen enables developers, designers, clients and QA teams to leave contextual visual feedback directly on websites, convert feedback into actionable tasks, collaborate and resolve issues.

## 2. Engineering principles

- Use a monorepo architecture.
- Use a modular monolith for the backend.
- Every deployable application must support independent deployment.
- Prefer simplicity and maintainability over unnecessary abstractions.
- Use strict TypeScript and Python type annotations.
- Use reusable components and separation of concerns.
- Never hardcode credentials, production URLs or access tokens.
- Do not introduce microservices, Kubernetes, Redis or background queues until a demonstrated requirement exists.
- Use stable, mutually compatible dependency versions and commit lockfiles.
- Do not implement the entire project in one iteration.
- Follow the implementation phases strictly.
- Inspect existing code before making changes.
- Never overwrite unrelated working code.
- Do not claim functionality works unless it has been tested.
- Clearly distinguish completed features, placeholders and untested functionality.

## 3. Technology stack

### Frontend

- Next.js App Router
- React
- TypeScript
- Tailwind CSS
- shadcn/ui
- Lucide React
- Zustand for client-side UI state
- TanStack Query for server state
- React Hook Form and Zod
- dnd-kit for drag-and-drop functionality

### Chrome extension

- WXT
- React
- TypeScript
- Manifest V3
- Shadow DOM
- Chrome Storage API
- IndexedDB for larger local attachments when required

### Website widget

- Vanilla TypeScript
- Vite library build
- Shadow DOM
- Lightweight standalone JavaScript bundle
- No dependency on the host website's frameworks

### Backend

- Python
- FastAPI
- uv
- SQLAlchemy 2
- Alembic
- Pydantic
- PostgreSQL
- REST API
- OpenAPI documentation

### Infrastructure

- Neon PostgreSQL
- Cloudflare R2
- Docker Compose
- GitHub Actions
- Vercel
- Railway
- Cloudflare Pages
- Chrome Web Store

## 4. Monorepo architecture

Use pnpm workspaces and Turborepo for JavaScript applications.

Manage the Python application with uv and its own pyproject.toml and lockfile.

Target directory structure:

```
markzen/
├── apps/
│   ├── dashboard/
│   ├── extension/
│   ├── api/
│   └── widget/
├── packages/
│   ├── feedback-core/
│   ├── types/
│   ├── api-client/
│   ├── ui/
│   └── config/
├── docs/
│   ├── ARCHITECTURE.md
│   ├── ROADMAP.md
│   ├── DATABASE.md
│   ├── API.md
│   ├── SECURITY.md
│   ├── DEPLOYMENT.md
│   └── PROGRESS.md
├── .github/workflows/
├── AGENTS.md
├── docker-compose.yml
├── pnpm-workspace.yaml
├── turbo.json
├── package.json
├── .env.example
├── .gitignore
└── README.md
```

The feedback-core package should contain framework-independent logic shared by the extension and widget, including DOM selection, element identification, positioning and metadata handling.

The api-client package should provide typed HTTP requests and consistent error handling.

Generate API types from the FastAPI OpenAPI schema when the backend is ready. Avoid maintaining duplicate API contracts manually.

Treat the directory structure as the target architecture. Create packages only when their implementation phase requires them.

## 5. User roles and permissions

### Workspace Owner

- Full workspace administration
- Manage members and permissions
- Create, update and archive projects
- Access billing
- Transfer ownership
- Delete workspace

### Administrator

- Manage projects and members
- Manage tasks
- Configure project settings
- Cannot transfer workspace ownership or control billing unless explicitly authorized

### Member

- View permitted projects
- Create and update tasks
- Assign tasks where authorized
- Leave comments
- Resolve issues

### Guest / Client

- Access explicitly invited projects
- Submit visual feedback
- View permitted feedback
- Reply to comments
- No access to internal notes, workspace administration or billing

Implement server-side authorization. Frontend permission checks are for user experience only.

## 6. Core product modules

### Authentication

- Registration
- Login
- Logout
- Email verification
- Forgot and reset password
- Session management
- Refresh token rotation
- Extension account linking
- Profile management

### Workspaces

- Create workspace
- Workspace switcher
- Invite members
- Role management
- Workspace settings
- Project-level access restrictions

### Projects

- Project name
- Description
- Website URL
- Allowed website origins
- Project icon
- Team members
- Project status
- Widget installation settings
- Guest invitation links
- Archive project

### Visual feedback

- Activate feedback mode
- Highlight elements on hover
- Select DOM elements
- Place numbered feedback pins
- Add feedback comments
- Capture visible viewport screenshots
- Capture technical metadata
- Submit feedback as tasks
- Display existing feedback pins
- Edit and resolve permitted feedback

### Task management

- Kanban view
- List view
- Task details
- Assignee
- Reporter
- Priority
- Labels
- Due date
- Attachments
- Public comments
- Internal notes
- Activity history
- Search and filtering
- Archive and restore

### Notifications

- New task assigned
- New comment
- Task status updated
- Project invitation
- In-app read/unread state
- Optional email notifications

## 7. Task workflow

Default statuses:

- Backlog
- To Do
- In Progress
- In Review
- Done

Priorities:

- Low
- Medium
- High
- Urgent

Feedback categories:

- Bug
- UI issue
- UX issue
- Content change
- Feature request
- General feedback

Each task belongs to one project and one workspace.

Use a project-specific task number, such as WEB-104, with a database-enforced unique constraint.

Support moving tasks between Kanban columns and persisting their ordering.

## 8. Visual feedback interaction design

When feedback mode is activated:

1. Inject an isolated feedback interface.
2. Highlight the element underneath the cursor.
3. Prevent normal click navigation only while actively selecting.
4. Allow the user to select the element.
5. Display a numbered pin and feedback form.
6. Capture the selected element metadata.
7. Allow the user to preview the screenshot when enabled.
8. Allow the user to exclude sensitive information or omit the screenshot.
9. Submit feedback.
10. Display confirmation and restore normal website interaction when the user exits feedback mode.

Feedback form fields:

- Title, optional with a generated fallback
- Description
- Priority
- Category
- Screenshot preview
- Submit and cancel buttons

Support keyboard navigation and Escape to cancel or exit feedback mode.

Do not modify the host page's original styles or layout.

## 9. Technical metadata collection

Capture only information needed to reproduce the issue:

- Page URL with sensitive query parameters removed
- Page title
- Browser name and version
- Operating system, where available
- Viewport width and height
- Device pixel ratio
- Screen resolution
- Scroll position
- Click coordinates
- Document coordinates
- Selected element tag
- CSS selector
- Stable element identifiers
- Element bounding rectangle
- Element-relative click position
- Timestamp

Build a resilient element identification strategy using multiple signals:

- Stable element ID
- data-testid or similar attributes
- Accessible attributes where appropriate
- CSS selector
- DOM ancestry
- Relative coordinates

Avoid depending exclusively on XPath, absolute coordinates or dynamically generated CSS classes.

If an element cannot be relocated, mark its feedback pin as detached instead of positioning it incorrectly.

Do not collect passwords, form values, cookies, authorization headers, complete DOM dumps or unrelated browsing history.

## 10. Chrome extension architecture

Use separate modules for:

- Popup interface
- Background service worker
- Content script
- DOM element selection
- Feedback overlay
- Pin management
- Screenshot capture
- Browser messaging
- Local storage
- API integration
- Authentication
- Error handling

Use activeTab, scripting and storage permissions as appropriate.

Request only necessary host permissions, including the configured API origin.

Programmatically activate the content script after explicit user interaction. Avoid unconditional injection into all websites.

Use Shadow DOM to isolate the feedback UI.

Use chrome.tabs.captureVisibleTab through the background service worker for viewport screenshots.

Before capturing a screenshot, confirm that the expected target tab is still active.

Hide the feedback form and unnecessary overlay elements during capture, then restore them.

Handle:

- Unsupported browser pages
- Page reloads
- SPA navigation
- Scroll and resize events
- Duplicate injection
- Extension service worker restarts
- API timeouts
- Authentication expiry
- Failed screenshot capture
- Network disconnection
- Duplicate task submissions

Use a unique client-generated submission ID for reliable retry and idempotency.

For the initial MVP, support ordinary HTTP and HTTPS webpages in the top-level document.

Cross-origin iframes, restricted browser pages and complex nested Shadow DOM support are not required in the first release.

## 11. Website feedback widget

Develop a standalone JavaScript widget that project owners can install using an embed snippet.

Example:

```
<script
  src="https://cdn.markzen.example/widget.js"
  data-project-key="PUBLIC_PROJECT_KEY"
  defer>
</script>
```

The widget should provide:

- Floating feedback button
- Feedback mode
- Element highlighting
- Feedback form
- Visual pins
- Guest identification
- Guest comments
- Feedback submission confirmation
- Configurable appearance

Use shared feedback-core logic from the browser extension.

The public project key is an identifier, not a secret or authentication credential.

Require scoped guest sessions or appropriate access tokens for private project data. Validate project permissions on the backend.

Apply origin restrictions, rate limits, input validation and abuse prevention.

Do not assume the JavaScript widget can access Chrome's screenshot API. Widget screenshot capture must use a separately evaluated browser-compatible approach, with graceful fallback when capture is unsupported.

Support widget feedback without screenshots in the MVP.

## 12. Dashboard UI/UX

Create an original, professional SaaS interface inspired by modern applications such as Linear and Attio.

Design principles:

- Clean layout
- Minimal visual noise
- Consistent spacing
- High information density without clutter
- Responsive design
- Accessible keyboard interactions
- Light and dark themes
- Skeleton loading states
- Empty states
- Error states
- Optimistic updates with rollback
- Toast notifications
- Consistent typography

Branding:

- Product name: Markzen
- Primary color: Indigo #6366F1
- Neutral background colors
- Geist or Inter typography
- Lucide icons
- Restrained use of shadows and decorative effects

Dashboard layout:

- Collapsible left sidebar
- Workspace switcher
- Project navigation
- Main content area
- Search interface
- Notification panel
- User profile menu
- Task details side panel

Required pages:

- Landing page
- Login
- Registration
- Forgot password
- Workspace onboarding
- Dashboard overview
- Projects list
- Project Kanban board
- Project task list
- My tasks
- Task details
- Notifications
- Workspace members
- Project settings
- Widget installation instructions
- Profile settings

Defer billing screens and advanced analytics until the core product is stable.

## 13. Database design

Use PostgreSQL with UUID primary keys, foreign keys, appropriate unique constraints and timezone-aware timestamps.

Core tables:

### users

- id
- name
- email
- password_hash
- avatar_url
- email_verified_at
- created_at
- updated_at

### workspaces

- id
- name
- slug
- created_at
- updated_at

### workspace_members

- id
- workspace_id
- user_id
- role
- joined_at

### projects

- id
- workspace_id
- name
- slug
- task_prefix
- description
- website_url
- public_project_key
- status
- created_at
- updated_at

### project_members

- id
- project_id
- user_id
- role

### project_origins

- id
- project_id
- origin

### tasks

- id
- workspace_id
- project_id
- task_number
- title
- description
- status
- priority
- category
- source
- reporter_user_id
- reporter_guest_id
- assignee_id
- position
- due_date
- created_at
- updated_at
- resolved_at
- archived_at

### feedback_contexts

- id
- task_id
- page_url
- page_title
- css_selector
- element_fingerprint
- element_metadata
- browser_metadata
- viewport_metadata
- coordinates
- created_at

### comments

- id
- task_id
- author_user_id
- author_guest_id
- content
- visibility
- created_at
- updated_at

### attachments

- id
- task_id
- comment_id, optional
- storage_key
- file_name
- content_type
- file_size
- uploaded_by
- created_at

### labels

- id
- project_id
- name
- color

### task_labels

- task_id
- label_id

### activity_logs

- id
- workspace_id
- project_id
- task_id
- actor_id
-
- action
- metadata
- created_at

### notifications

- id
- user_id
- type
- payload
- read_at
- created_at

Additional tables:

- invitations
- guest_sessions
- refresh_tokens
- email_verification_tokens
- password_reset_tokens
- idempotency_keys

Add subscription and billing tables in the monetization phase.

Use JSONB selectively for browser metadata and flexible element fingerprints.

Use transactions for operations that require multiple related database updates.

Ensure database constraints prevent mismatched workspace, project and task relationships.

Add indexes for workspace ID, project ID, task status, assignee, creation date and other common query patterns.

Never rely on UUID secrecy as an authorization mechanism.

## 14. Backend architecture

Organize FastAPI by business domain.

```
apps/api/
├── app/
│   ├── main.py
│   ├── core/
│   ├── db/
│   ├── modules/
│   │   ├── auth/
│   │   ├── users/
│   │   ├── workspaces/
│   │   ├── projects/
│   │   ├── tasks/
│   │   ├── feedback/
│   │   ├── comments/
│   │   ├── attachments/
│   │   ├── invitations/
│   │   └── notifications/
│   └── common/
├── alembic/
├── tests/
├── Dockerfile
├── pyproject.toml
├── uv.lock
└── .env.example
```

Each domain may contain:

- router.py
- schemas.py
- models.py
- service.py
- repository.py, when justified
- permissions.py

Avoid unnecessary layers for simple operations.

Use dependency injection for database sessions, authentication and authorization.

Implement structured error responses, pagination, filtering, sorting, validation, request logging and health checks.

## 15. REST API endpoints

Use the base path /api/v1.

### Auth

- POST /auth/register
- POST /auth/login
- POST /auth/refresh
- POST /auth/logout
- POST /auth/forgot-password
- POST /auth/reset-password
- GET /auth/me

### Workspaces

- GET /workspaces
- POST /workspaces
- GET /workspaces/{id}
- PATCH /workspaces/{id}
- GET /workspaces/{id}/members
- POST /workspaces/{id}/invitations

### Projects

- GET /workspaces/{id}/projects
- POST /workspaces/{id}/projects
- GET /projects/{id}
- PATCH /projects/{id}
- POST /projects/{id}/archive

### Tasks

- GET /projects/{id}/tasks
- POST /projects/{id}/tasks
- GET /tasks/{id}
- PATCH /tasks/{id}
- POST /tasks/{id}/move
- POST /tasks/{id}/archive
- POST /tasks/{id}/restore

### Feedback

- POST /projects/{id}/feedback
- GET /projects/{id}/feedback
- GET /projects/{id}/feedback/pins

The feedback endpoint creates a task and associated feedback context atomically.

The pins endpoint should support filtering by normalized page URL.

### Comments

- GET /tasks/{id}/comments
- POST /tasks/{id}/comments
- PATCH /comments/{id}
- DELETE /comments/{id}

### Attachments

- POST /attachments/upload-url
- POST /attachments/complete
- GET /attachments/{id}/download-url
- DELETE /attachments/{id}

### Guest widget

- POST /widget/session
- POST /widget/feedback
- GET /widget/pins

### Notifications

- GET /notifications
- PATCH /notifications/{id}/read
- POST /notifications/read-all

### Health

- GET /health
- GET /ready

Document request and response schemas in OpenAPI.

Enforce tenant isolation for every endpoint.

## 16. Screenshot and attachment storage

Use Cloudflare R2 in production.

Use local storage or a local storage adapter during development.

Store file metadata in PostgreSQL and binary files in object storage.

Use:

- Private buckets
- Short-lived signed upload URLs
- Short-lived signed download URLs
- Server-generated object keys
- File type and size validation
- Authorization before issuing signed URLs
- Upload completion verification
- Cleanup of abandoned uploads

Do not expose R2 credentials to browsers.

Do not store large base64 screenshots in PostgreSQL.

Allow screenshot omission and deletion.

## 17. Authentication and security

Use secure password hashing with Argon2id.

For the dashboard:

- Secure HttpOnly cookies for sensitive session tokens
- Appropriate SameSite and Secure settings
- CSRF protection where applicable
- Access token expiration
- Refresh token rotation
- Session revocation

For the extension:

- Explicit account linking
- Short-lived, single-use authorization codes
- PKCE or an equivalent secure exchange mechanism
- Scoped API tokens
- No embedded shared client secrets
- Restrict token access to trusted extension contexts

For the widget:

- Scoped guest sessions
- Project-specific permissions
- Expiring invitation tokens
- Rate limiting
- Spam prevention

General security requirements:

- Strict tenant isolation
- Server-side RBAC
- Input validation
- XSS prevention
- Parameterized database queries
- Explicit CORS allowlists
- Request size limits
- Authentication rate limiting
- Secure attachment access
- Sanitized logs
- No secrets in repository
- No sensitive data collection without consent
- Account and project data deletion

Never render arbitrary user-provided HTML.

Validate authorization independently of CORS restrictions.

Do not introduce arbitrary server-side website fetching or URL proxying in the MVP.

Before production launch, complete email verification, password reset, abuse protection, security tests and privacy documentation.

## 18. Testing requirements

### Extension

- Element selection
- Selector generation
- Overlay cleanup
- Duplicate injection prevention
- Scroll and resize positioning
- SPA navigation
- Local persistence
- Screenshot failure handling
- Unsupported page handling

### Backend

- Registration and login
- Authentication expiry
- Workspace permissions
- Cross-tenant access denial
- Project CRUD
- Task CRUD
- Task movement
- Comment visibility
- Guest restrictions
- Feedback idempotency
- Attachment authorization
- Database migrations

### Dashboard

- Authentication flow
- Workspace creation
- Project creation
- Kanban drag-and-drop
- Task filtering
- Task details
- Comments
- Loading and error states

Use Vitest, Pytest and Playwright where appropriate.

Create a deterministic local demo website for testing visual feedback.

Do not rely exclusively on external websites for automated tests.

## 19. Implementation phases

### Phase 0 — Monorepo foundation

- Initialize Git if not already initialized.
- Configure pnpm workspace.
- Configure Turborepo.
- Configure formatting and linting.
- Create the initial extension application.
- Establish the documentation structure.
- Create AGENTS.md.
- Create README.md.
- Configure environment examples.
- Define root development, build and test scripts.
- Add initial CI checks.

Acceptance criteria:

- Dependencies install successfully.
- Extension builds successfully.
- Workspace commands execute correctly.
- Repository contains no committed secrets.
- Setup instructions are documented.

### Phase 1 — Browser extension prototype

- Extension popup
- Start and stop feedback mode
- DOM hover highlighting
- Element selection
- Feedback form
- Numbered pins
- Technical metadata capture
- Local feedback persistence
- View and delete saved feedback
- Escape key handling
- Overlay cleanup

No backend or dashboard integration in this phase.

Acceptance criteria:

- User can select an element on the demo website.
- Feedback can be submitted locally.
- Feedback remains saved after restarting Chrome.
- Normal website behavior is restored when feedback mode exits.

### Phase 2 — Advanced visual feedback engine

- Extract reusable feedback-core package.
- Screenshot capture
- Screenshot preview
- Stable element fingerprinting
- Restore saved pins
- Detached pin handling
- Scroll and resize handling
- SPA navigation handling
- IndexedDB attachment storage if required

Acceptance criteria:

- Screenshot captures the intended active tab.
- Saved pins can be restored reliably on unchanged pages.
- Broken selectors fail gracefully.

### Phase 3 — Backend foundation

- Initialize FastAPI.
- Configure PostgreSQL.
- Configure SQLAlchemy and Alembic.
- Authentication
- Workspaces
- Memberships
- Projects
- Server-side authorization
- OpenAPI documentation
- Backend tests

Acceptance criteria:

- User can register and authenticate.
- User can create a workspace and project.
- Unauthorized cross-workspace access is denied.

### Phase 4 — Dashboard foundation

- Initialize Next.js.
- Configure shadcn/ui and Tailwind.
- Create dashboard layout.
- Authentication pages
- Workspace onboarding
- Workspace switcher
- Projects list
- Project settings
- Generate typed API client.

Acceptance criteria:

- User can register, log in and create a project from the dashboard.

### Phase 5 — Task management system

- Task CRUD
- Kanban board
- List view
- Task details
- Task ordering
- Priority
- Assignees
- Labels
- Search and filters
- Comments
- Activity history

Acceptance criteria:

- User can create, assign, move and resolve tasks.
- Task ordering survives reloads.

### Phase 6 — Extension and backend integration

- Extension account linking
- Project selection
- Submit feedback to FastAPI.
- Automatic task creation
- Screenshot uploads
- Retrieve existing feedback pins.
- Offline submission retries
- Idempotency protection

Acceptance criteria:

- Feedback submitted on a website appears in the correct project dashboard.
- Screenshot and metadata are accessible only to authorized users.

### Phase 7 — Website widget

- Standalone JavaScript bundle
- Embed installation
- Floating feedback button
- Visual feedback mode
- Guest authentication
- Project origin configuration
- Guest feedback submission
- Guest comments
- Widget customization

Acceptance criteria:

- Client can submit feedback without installing a Chrome extension.
- Feedback appears in the correct project.
- Guests cannot access unauthorized workspace information.

### Phase 8 — Team collaboration

- Workspace invitations
- Project-level access
- Guest roles
- Internal notes
- In-app notifications
- Email notifications
- Activity logs

### Phase 9 — Deployment and production hardening

- Deploy dashboard to Vercel.
- Deploy FastAPI to Railway.
- Provision Neon PostgreSQL.
- Configure Cloudflare R2.
- Deploy widget to Cloudflare Pages.
- Build Chrome extension release ZIP.
- Configure GitHub Actions.
- Configure production environment variables.
- Add monitoring and error reporting.
- Complete security and accessibility checks.
- Write privacy policy and extension data disclosure documentation.
- Prepare Chrome Web Store submission.

### Phase 10 — SaaS monetization

- Free and paid plans
- Workspace subscription
- Plan limits
- Usage tracking
- Billing provider integration
- Webhook verification
- Billing portal
- Upgrade and downgrade flows

Keep billing provider selection open until merchant eligibility, payment support and business requirements are confirmed.

Implement billing behind a provider interface only when needed.

### Phase 11 — Future enhancements

Do not implement these in the MVP:

- Video recording
- Console log capture
- Network request capture
- AI bug summaries
- AI duplicate detection
- GitHub integration
- Jira integration
- Slack integration
- Trello integration
- Webhooks
- Custom task workflows
- Custom fields
- Advanced analytics
- Browser compatibility expansion
- White-label widget
- Public API

## 20. Independent deployment architecture

All applications must remain in the same repository but support separate builds and deployments.

Dashboard:

- Platform: Vercel
- Directory: apps/dashboard
- Include required workspace dependencies.

Backend:

- Platform: Railway
- Directory: apps/api
- Independent Python environment
- Independent Dockerfile
- Health check and release-time migrations

Widget:

- Platform: Cloudflare Pages
- Build from repository root to support workspace packages.
- Publish the widget distribution directory.
- Support versioned JavaScript assets.

Extension:

- Platform: Chrome Web Store
- Directory: apps/extension
- Build versioned ZIP artifacts.
- Do not execute remotely hosted extension code.

Database:

- Neon PostgreSQL

File storage:

- Cloudflare R2

Use independent CI jobs, appropriate watch paths and dependency-aware builds.

A shared package change must trigger tests and builds for applications that consume it.

Use development, staging and production environment configurations.

## 21. Documentation and Codex workflow

Create AGENTS.md containing permanent project instructions for future coding agents.

Maintain:

- ARCHITECTURE.md for technical decisions
- ROADMAP.md for implementation phases
- DATABASE.md for database structure
- API.md for endpoint contracts
- SECURITY.md for security requirements
- DEPLOYMENT.md for deployment instructions
- PROGRESS.md for completed and pending work

At the beginning of every implementation:

1. Read AGENTS.md.
2. Read ROADMAP.md and PROGRESS.md.
3. Inspect the current codebase.
4. Identify the requested implementation phase.
5. Present a concise implementation plan.
6. Implement only the requested scope.
7. Run relevant lint, type-check, build and test commands.
8. Fix errors introduced by the implementation.
9. Update documentation and progress.
10. Report remaining limitations and blockers.

At the end of each phase, provide:

- What was implemented
- Files created or modified
- Commands executed
- Test results
- Manual testing instructions
- Known limitations
- Unresolved blockers
- Recommended next phase

Do not create empty feature implementations merely to make the project appear complete.

Do not proceed to another phase automatically.

## 22. CURRENT TASK

Begin with Phase 0 only.

First inspect the existing repository.

If the repository is empty, initialize the Markzen monorepo from scratch.

Configure pnpm workspaces, Turborepo, Git, initial documentation, root commands and the WXT React TypeScript extension application.

Create a minimal functional extension popup displaying:

- Markzen branding
- Product tagline
- Start Feedback button
- View Feedback button

Buttons for unimplemented features must be clearly disabled or identified as pending.

Do not implement the backend, database, dashboard, widget, authentication or payments yet.

Run available installation, lint, type-check and build commands.

Document exactly how to run and load the extension locally.

Update PROGRESS.md after implementation.

Stop after completing Phase 0 and provide the implementation report.
