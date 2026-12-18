from sqlalchemy.engine import URL, make_url

from app.config import settings


def migration_url() -> URL:
    if settings.migration_database_url:
        url = make_url(settings.migration_database_url.get_secret_value())
        if url.host and "-pooler." in url.host and url.host.endswith(".neon.tech"):
            raise RuntimeError("Use the direct Neon connection for migrations")
        return url

    runtime = make_url(settings.database_url)
    if settings.production or (runtime.host and runtime.host.endswith(".neon.tech")):
        raise RuntimeError("Set MARKZEN_MIGRATION_DATABASE_URL in the migration process")
    return runtime
