from sqlalchemy import event
from sqlalchemy.engine import Engine
from sqlmodel import Session, SQLModel, create_engine

# Import models for their SQLModel table registrations before create_all runs.
from backend import models as _models  # noqa: F401
from backend.config import DATABASE_URL

url = DATABASE_URL
if url.startswith("postgres://"):
    url = url.replace("postgres://", "postgresql://", 1)

# Ensure SSL mode is enabled for remote cloud PostgreSQL (Neon)
if not url.startswith("sqlite") and "sslmode" not in url:
    separator = "&" if "?" in url else "?"
    url = f"{url}{separator}sslmode=require"

is_sqlite = url.startswith("sqlite")
connect_args = {"check_same_thread": False} if is_sqlite else {}

# pool_pre_ping=True tests connections before executing queries to prevent SSL disconnect errors
engine: Engine = create_engine(
    url,
    echo=False,
    connect_args=connect_args,
    pool_pre_ping=True,
    pool_recycle=300,  # Recycles connections every 5 minutes
)

if is_sqlite:

    @event.listens_for(engine, "connect")
    def set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


def init_db(target_engine: Engine | None = None):
    target = target_engine or engine
    SQLModel.metadata.create_all(target)
    # Lightweight schema migration for existing SQLite databases
    with Session(target) as session:
        from sqlalchemy import text

        # Keep existing SQLite installations usable as the SQLModel schema
        # grows.  PostgreSQL deployments are normally migrated by their
        # release process; failed ALTERs are harmless when a column exists.
        for statement in (
            "ALTER TABLE user ADD COLUMN is_recruiter BOOLEAN DEFAULT 0 NOT NULL",
            "ALTER TABLE job ADD COLUMN deadline TIMESTAMP WITH TIME ZONE",
            "ALTER TABLE notification ADD COLUMN dedupe_key VARCHAR",
            "CREATE UNIQUE INDEX IF NOT EXISTS ix_notification_dedupe_key ON notification (dedupe_key)",
            "ALTER TABLE application ADD COLUMN links JSON",
            "ALTER TABLE application ADD COLUMN languages JSON",
            "ALTER TABLE application ADD COLUMN education JSON",
            "ALTER TABLE application ADD COLUMN experience JSON",
        ):
            try:
                session.exec(text(statement))
                session.commit()
            except Exception:
                session.rollback()


def get_session():
    with Session(engine) as session:
        yield session
