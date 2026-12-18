import argparse
from typing import Any

import psycopg
from psycopg import sql

from app.migrations import migration_url

INSERT_UPDATE = ("INSERT", "UPDATE")
WRITE_ALL = ("INSERT", "UPDATE", "DELETE")
TABLE_WRITES = {
    "users": INSERT_UPDATE,
    "tokens": INSERT_UPDATE,
    "workspaces": INSERT_UPDATE,
    "workspace_members": INSERT_UPDATE,
    "projects": INSERT_UPDATE,
    "project_members": ("INSERT", "DELETE"),
    "project_origins": ("INSERT", "DELETE"),
    "invitations": INSERT_UPDATE,
    "guest_sessions": INSERT_UPDATE,
    "tasks": INSERT_UPDATE,
    "feedback_contexts": ("INSERT",),
    "idempotency_keys": ("INSERT",),
    "comments": WRITE_ALL,
    "attachments": WRITE_ALL,
    "activity_logs": ("INSERT",),
    "notifications": INSERT_UPDATE,
    "request_limits": WRITE_ALL,
    "alembic_version": (),
}


def grant_runtime(connection: psycopg.Connection[Any], role: str) -> None:
    role_status = connection.execute(
        "SELECT rolsuper OR rolcreaterole OR rolcreatedb, "
        "EXISTS (SELECT FROM pg_auth_members WHERE member = pg_roles.oid) "
        "FROM pg_roles WHERE rolname = %s",
        (role,),
    ).fetchone()
    schema_create = connection.execute(
        "SELECT has_schema_privilege(%s, 'public', 'CREATE')", (role,)
    ).fetchone()
    if role_status != (False, False) or schema_create != (False,):
        raise RuntimeError("Use a separate unprivileged runtime role without role memberships")
    identifier = sql.Identifier(role)
    database = connection.execute("SELECT current_database()").fetchone()
    if database is None:
        raise RuntimeError("Could not identify the application database")
    connection.execute(
        sql.SQL("GRANT CONNECT ON DATABASE {} TO {}").format(
            sql.Identifier(database[0]),
            identifier,
        )
    )
    connection.execute(sql.SQL("GRANT USAGE ON SCHEMA public TO {}").format(identifier))
    for table, writes in TABLE_WRITES.items():
        privileges = sql.SQL(", ").join(sql.SQL(privilege) for privilege in ("SELECT", *writes))
        connection.execute(
            sql.SQL("GRANT {} ON TABLE {} TO {}").format(
                privileges,
                sql.Identifier("public", table),
                identifier,
            )
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Grant Markzen runtime access after a migration")
    parser.add_argument("role", help="Existing unprivileged database login")
    args = parser.parse_args()
    url = migration_url().set(drivername="postgresql")
    with psycopg.connect(url.render_as_string(hide_password=False)) as connection:
        grant_runtime(connection, args.role)
