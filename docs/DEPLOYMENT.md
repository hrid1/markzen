# Release preparation

Run the local setup and check commands in [README.md](../README.md). The build produces a Next.js production dashboard, an unpacked Chrome extension and optional ZIP, and the standalone widget at `apps/widget/dist/markzen.js`. `apps/api/Dockerfile` builds the FastAPI service. Use its Alembic command in a dedicated migration step and configure readiness checks against `/ready`.

Production configuration requires HTTPS dashboard and API origins, secure cookies, a signing key, and delivery email settings. Configure the exact extension redirect and API origin. For R2, provide a private bucket, least-privilege credentials, the exact upload origin policy, and a staging lifecycle rule. The API verifies staging objects before publishing them under separate keys. Run the abandoned upload cleanup command from the API as documented below.

Configure the pooled database runtime role on the API service and expose the direct migration role only to the migration job. Set a shared `MARKZEN_DASHBOARD_PROXY_SECRET` of at least 32 characters in the API and dashboard server environments. For a managed Vercel deployment, the dashboard uses `x-vercel-forwarded-for`. For another ingress, set `MARKZEN_TRUSTED_CLIENT_IP_HEADER` only to a header that ingress strips from incoming requests and overwrites with the actual client address. The production API requires a signed client address for registration, sign-in, and account recovery email requests. [Neon roles](DATABASE.md#neon-roles) · [Vercel request headers](https://vercel.com/docs/headers/request-headers)

```sh
uv run python -m app.modules.attachments
```

The planned targets are Vercel for the dashboard, Railway for the API, Neon for PostgreSQL, Cloudflare Pages for the widget, R2 for attachments, and the Chrome Web Store for the extension. This checkout has local artifacts and CI definitions. Live provisioning, hosted verification, provider-specific configuration, and publication require a separate release step.
