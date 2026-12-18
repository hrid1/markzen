from sqlalchemy import create_engine

from alembic import context
from app.migrations import migration_url
from app.schema import metadata

if context.is_offline_mode():
    context.configure(url=migration_url(), target_metadata=metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    engine = create_engine(migration_url())
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=metadata)
        with context.begin_transaction():
            context.run_migrations()
