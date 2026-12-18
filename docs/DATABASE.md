# Database

PostgreSQL persists accounts and tokens, workspaces and memberships, projects and allowed origins, invitations and guest sessions, tasks and feedback contexts, comments, attachments, activity and notifications. SQLAlchemy defines the current schema and Alembic records its history under `apps/api/alembic/versions`.

Run `uv run alembic upgrade head` from `apps/api` to apply migrations. Run `uv run alembic check` to compare the schema with SQLAlchemy metadata. Test migrations against a dedicated database before using any existing environment.

The database enforces project-scoped task numbering, a composite workspace-project relationship on tasks and project invitations, and one idempotency entry for each combination of project, actor and client submission ID. A transaction serializes task-number allocation and board updates per project. Private image bytes belong in the configured storage backend and PostgreSQL stores their metadata.

The API stores label text and compact feedback metadata in JSONB. The current MVP models task labels as per-task values.

## Neon roles

Use a dedicated Markzen development database or branch. Set `MARKZEN_DATABASE_URL` to the pooled URL for a PostgreSQL login that owns no tables, cannot create objects in `public`, and has no privileged role memberships. Create that login via SQL so you can choose its privileges explicitly. The runtime requires only the table grants defined in [the grant script](../apps/api/scripts/grant_runtime.py).

Keep the direct schema-owner URL in `MARKZEN_MIGRATION_DATABASE_URL` for migration commands only. For local work, store it in an ignored `apps/api/.env.migrate` and invoke these commands from `apps/api`.

```sh
uv run --env-file .env.migrate alembic upgrade head
uv run --env-file .env.migrate python -m scripts.grant_runtime markzen_mvp_runtime
uv run --env-file .env.migrate alembic check
```

After changing the schema, review the runtime grants for any new tables or operation types. The default loopback database can use one connection for development and CI. Alembic requires the explicit direct URL when the application uses Neon.
