# Security

The Chrome manifest requests active-tab, scripting, storage, identity, and alarm permissions. Its fixed host permissions cover the configured API and any explicitly configured attachment origin. Feedback activation injects into the active tab's top frame on request. The worker owns account linking, screenshot capture, and the project outbox. Page scripts receive neither account bearer tokens nor direct access to extension storage.

Dashboard sessions use HttpOnly cookies, refresh rotation, and an origin check for state-changing requests. Extension linking uses S256 PKCE, explicit dashboard consent, an exact callback, and expiring single-use codes. The backend checks project membership and workspace roles, gives guests access to their own project-scoped submissions, and checks exact widget origins. An allowed origin and public project key do not grant access on their own.

Dashboard authentication checks per-account limits before opening the application transaction. Trusted ingress addresses travel in a short-lived, signed assertion bound to the API method and path. The production API requires this assertion for registration, sign-in, and account recovery email requests. Local development without trusted ingress uses per-account limits. Browser-supplied forwarding headers cannot define the API's authentication rate-limit identity. [Ingress configuration](DEPLOYMENT.md)

Attachments require an authorized, short-lived transfer URL and validation before completion. R2 upload URLs point to staging objects and download URLs point to completed objects. Local and hosted credentials belong in ignored environment files or platform configuration. Use separate local and production credentials. [Data collection and controls](PRIVACY.md)

Backend verification covers isolation, expired or replayed flows, request-origin checks, and guest visibility. Local verification uses PostgreSQL and private file storage. Hosted CORS, SMTP, R2, and platform configuration still require verification before public release.
