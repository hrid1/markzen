# Markzen

Mark. Resolve. Ship.

Markzen turns visual website feedback into project tasks. Team members can use the Chrome extension or dashboard. Invited clients can submit feedback and comment through the website widget.

## Run locally

Install Git, Node.js 22.13+ in the 22.x line (or 24+), pnpm 10.34.10, Python 3.12, uv, and PostgreSQL. Docker Compose can provide PostgreSQL and an optional Mailpit viewer.

```sh
docker compose up -d db
pnpm install --frozen-lockfile
```

Start the API from `apps/api`.

```sh
uv sync --locked
uv run alembic upgrade head
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

On Windows, `py -3.12 -m uv` works if uv was installed with pip for Python 3.12. The API defaults match the local Compose database. See [API settings](apps/api/.env.example) for overrides. With the default file mailer, open verification, reset, and invitation messages from `apps/api/.state/mail`. To use Mailpit, start the `mail` Compose service, set `MARKZEN_MAIL_HOST=127.0.0.1` for the API process, and open its viewer on port 8025.

For Neon, keep the pooled runtime-role URL in the ignored `apps/api/.env`. Run schema migrations with the direct migration-role URL in a separate ignored file. See [database role setup](docs/DATABASE.md#neon-roles).

Start the dashboard from the repository root and open [Markzen](http://127.0.0.1:3100). Use the `127.0.0.1` address so the browser origin matches the local configuration.

```sh
pnpm --filter @markzen/dashboard dev
```

Register, verify your email, sign in, and create a workspace and project. The API documents its routes at [local Swagger UI](http://127.0.0.1:8000/docs).

## Load and link the Chrome extension

1. Run `pnpm --filter @markzen/extension build`. Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**. Select `apps/extension/.output/chrome-mv3`.
2. Copy the extension ID. Set `MARKZEN_EXTENSION_REDIRECT=https://YOUR_EXTENSION_ID.chromiumapp.org/markzen` in the API environment and restart it. The dashboard and API origins used by the extension build can be set with `MARKZEN_EXTENSION_DASHBOARD_ORIGIN` and `MARKZEN_EXTENSION_API_ORIGIN`.
3. Open the Markzen toolbar popup, choose **Link Markzen account**, and approve the dashboard prompt. Pick a project or **This device only**. Browse to an ordinary HTTP or HTTPS page and choose **Start Feedback**.
4. Click an element or focus a link or button and press Enter. Review technical context and optionally capture or remove a screenshot. Submit, then check the project board. Escape or **Stop Feedback** removes the overlay. Existing device-only records are available in **View Feedback**.
5. Queued project feedback retries while Chrome is running. Re-link the same account if its token expires. Use **Retry queued feedback** to trigger an immediate retry.

For a local release ZIP, run `pnpm --filter @markzen/extension exec wxt zip --browser chrome`.

## Try the guest widget

```sh
pnpm --filter @markzen/widget build
pnpm --filter @markzen/widget preview
```

In another terminal run `pnpm --filter @markzen/extension demo`. Create a project with website URL `http://127.0.0.1:4173/widget.html` and allow origin `http://127.0.0.1:4173`. Use **Team** to create a guest invitation. Open it and enter the project's public key on the demo page. The guest can open the widget, identify themselves, select a target, submit feedback, and comment on their own submission. For your own site, copy the standalone embed from **Project settings**.

## Verify

Run `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `pnpm test` from the repository root. On memory-constrained hosts, add `--concurrency=1` to the Turbo-backed commands.

From `apps/api`, run `uv run ruff format --check`, `uv run ruff check`, `uv run mypy app`, `uv run alembic check`, and `uv run pytest`. Set `MARKZEN_TEST_DATABASE_URL` to a dedicated PostgreSQL database whose name ends in `_test`. The integration suite migrates and resets that test database.

With the API and dashboard running on their default local ports and the file mailer selected, run `pnpm --filter @markzen/dashboard test:e2e` from the root. Regenerate contracts with `uv run python -m scripts.export_openapi` in `apps/api`, then `pnpm --filter @markzen/api-client generate` at the root.

See [architecture](docs/ARCHITECTURE.md), [progress](docs/PROGRESS.md), and the [MVP roadmap](docs/plans/MVP.md).
