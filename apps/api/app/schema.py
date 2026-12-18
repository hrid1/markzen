from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    MetaData,
    String,
    Table,
    Text,
    UniqueConstraint,
    Uuid,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB

metadata = MetaData(
    naming_convention={
        "ix": "ix_%(table_name)s_%(column_0_name)s",
        "uq": "uq_%(table_name)s_%(column_0_N_name)s",
        "fk": "fk_%(table_name)s_%(column_0_N_name)s",
        "pk": "pk_%(table_name)s",
    }
)


def id_column() -> Column[str]:
    return Column("id", Uuid(as_uuid=False), primary_key=True)


def foreign(name: str, target: str, *, nullable: bool = False) -> Column[str]:
    return Column(
        name,
        Uuid(as_uuid=False),
        ForeignKey(target, ondelete="CASCADE"),
        nullable=nullable,
        index=True,
    )


def time_column(name: str = "created_at") -> Column[datetime]:
    return Column(name, DateTime(timezone=True), nullable=False, server_default=func.now())


users = Table(
    "users",
    metadata,
    id_column(),
    Column("name", String(120), nullable=False),
    Column("email", String(254), unique=True, nullable=False),
    Column("password_hash", Text, nullable=False),
    Column("email_verified_at", DateTime(timezone=True)),
    Column("notifications_email", Boolean, nullable=False, server_default="false"),
    time_column(),
    time_column("updated_at"),
)

tokens = Table(
    "tokens",
    metadata,
    Column("digest", String(64), primary_key=True),
    foreign("user_id", "users.id"),
    Column("purpose", String(24), nullable=False),
    Column("family", String(36), index=True),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("used_at", DateTime(timezone=True)),
    Column("details", JSONB, nullable=False, server_default="{}"),
    time_column(),
)

workspaces = Table(
    "workspaces",
    metadata,
    id_column(),
    Column("name", String(120), nullable=False),
    Column("slug", String(150), unique=True, nullable=False),
    time_column(),
)

members = Table(
    "workspace_members",
    metadata,
    id_column(),
    foreign("workspace_id", "workspaces.id"),
    foreign("user_id", "users.id"),
    Column("role", String(16), nullable=False),
    time_column(),
    UniqueConstraint("workspace_id", "user_id"),
)

projects = Table(
    "projects",
    metadata,
    id_column(),
    foreign("workspace_id", "workspaces.id"),
    Column("name", String(120), nullable=False),
    Column("description", Text, nullable=False, server_default=""),
    Column("website_url", Text, nullable=False),
    Column("task_prefix", String(8), nullable=False),
    Column("public_project_key", String(64), unique=True, nullable=False),
    Column("appearance", JSONB, nullable=False, server_default="{}"),
    Column("status", String(16), nullable=False, server_default="active"),
    Column("next_task", Integer, nullable=False, server_default="1"),
    time_column(),
    UniqueConstraint("workspace_id", "task_prefix"),
    UniqueConstraint("workspace_id", "id"),
)

project_members = Table(
    "project_members",
    metadata,
    id_column(),
    foreign("project_id", "projects.id"),
    foreign("user_id", "users.id"),
    Column("role", String(16), nullable=False),
    UniqueConstraint("project_id", "user_id"),
)

origins = Table(
    "project_origins",
    metadata,
    id_column(),
    foreign("project_id", "projects.id"),
    Column("origin", String(512), nullable=False),
    UniqueConstraint("project_id", "origin"),
)

invitations = Table(
    "invitations",
    metadata,
    id_column(),
    foreign("workspace_id", "workspaces.id"),
    foreign("project_id", "projects.id", nullable=True),
    Column("digest", String(64), unique=True, nullable=False),
    Column("email", String(254), nullable=False),
    Column("role", String(16), nullable=False),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("used_at", DateTime(timezone=True)),
    ForeignKeyConstraint(
        ["workspace_id", "project_id"], ["projects.workspace_id", "projects.id"], ondelete="CASCADE"
    ),
    time_column(),
)

guests = Table(
    "guest_sessions",
    metadata,
    id_column(),
    foreign("project_id", "projects.id"),
    foreign("invitation_id", "invitations.id"),
    Column("digest", String(64), unique=True, nullable=False),
    Column("origin", String(512), nullable=False),
    Column("name", String(120), nullable=False),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    time_column(),
)

tasks = Table(
    "tasks",
    metadata,
    id_column(),
    Column("workspace_id", Uuid(as_uuid=False), nullable=False, index=True),
    Column("project_id", Uuid(as_uuid=False), nullable=False, index=True),
    Column("task_number", Integer, nullable=False),
    Column("title", String(120), nullable=False),
    Column("description", Text, nullable=False),
    Column("status", String(20), nullable=False, index=True),
    Column("priority", String(12), nullable=False),
    Column("category", String(30), nullable=False),
    Column("source", String(16), nullable=False),
    Column("position", BigInteger, nullable=False),
    foreign("reporter_user_id", "users.id", nullable=True),
    foreign("reporter_guest_id", "guest_sessions.id", nullable=True),
    Column(
        "assignee_id", Uuid(as_uuid=False), ForeignKey("users.id", ondelete="SET NULL"), index=True
    ),
    Column("due_date", Date),
    Column("labels", JSONB, nullable=False, server_default="[]"),
    Column("archived_at", DateTime(timezone=True)),
    Column("resolved_at", DateTime(timezone=True)),
    time_column(),
    time_column("updated_at"),
    ForeignKeyConstraint(
        ["workspace_id", "project_id"], ["projects.workspace_id", "projects.id"], ondelete="CASCADE"
    ),
    UniqueConstraint("project_id", "task_number"),
)

feedback = Table(
    "feedback_contexts",
    metadata,
    id_column(),
    foreign("task_id", "tasks.id"),
    Column("page_url", Text, index=True),
    Column("context", JSONB),
    time_column(),
    UniqueConstraint("task_id"),
)

submissions = Table(
    "idempotency_keys",
    metadata,
    id_column(),
    foreign("project_id", "projects.id"),
    foreign("task_id", "tasks.id"),
    Column("actor", String(80), nullable=False),
    Column("client_id", String(80), nullable=False),
    time_column(),
    UniqueConstraint("project_id", "actor", "client_id"),
)

comments = Table(
    "comments",
    metadata,
    id_column(),
    foreign("task_id", "tasks.id"),
    foreign("author_user_id", "users.id", nullable=True),
    foreign("author_guest_id", "guest_sessions.id", nullable=True),
    Column("content", Text, nullable=False),
    Column("visibility", String(12), nullable=False),
    time_column(),
    time_column("updated_at"),
)

attachments = Table(
    "attachments",
    metadata,
    id_column(),
    foreign("task_id", "tasks.id"),
    foreign("uploaded_by", "users.id"),
    Column("storage_key", String(64), unique=True, nullable=False),
    Column("file_name", String(200), nullable=False),
    Column("content_type", String(100), nullable=False),
    Column("file_size", BigInteger, nullable=False),
    Column("completed", Boolean, nullable=False, server_default="false"),
    time_column(),
)

activity = Table(
    "activity_logs",
    metadata,
    id_column(),
    foreign("task_id", "tasks.id"),
    foreign("actor_id", "users.id", nullable=True),
    Column("action", String(40), nullable=False),
    Column("details", JSONB, nullable=False, server_default="{}"),
    time_column(),
)

notices = Table(
    "notifications",
    metadata,
    id_column(),
    foreign("user_id", "users.id"),
    foreign("task_id", "tasks.id"),
    Column("type", String(30), nullable=False),
    Column("read_at", DateTime(timezone=True)),
    time_column(),
)

limits = Table(
    "request_limits",
    metadata,
    Column("key", String(128), primary_key=True),
    Column("hits", Integer, nullable=False),
    Column("expires_at", DateTime(timezone=True), nullable=False),
)
