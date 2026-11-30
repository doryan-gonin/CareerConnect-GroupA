from sqlalchemy import event, text
from sqlalchemy.engine import URL, Engine, make_url
from sqlalchemy.exc import ArgumentError
from sqlmodel import Session, SQLModel, create_engine

# Import models for their SQLModel table registrations before create_all runs.
from backend import models as _models  # noqa: F401
from backend.config import DATABASE_URL


def _database_url(value: str) -> URL:
    if value.startswith("postgres://"):
        value = value.replace("postgres://", "postgresql://", 1)
    try:
        url = make_url(value)
    except ArgumentError, ValueError:
        # Parser errors can include the unredacted URL.
        raise RuntimeError("Invalid DATABASE_URL") from None
    if url.drivername == "postgresql":
        url = url.set(drivername="postgresql+psycopg")
    if url.get_backend_name() == "postgresql" and "sslmode" not in url.query:
        # Managed/remote servers use TLS. Shipyard explicitly opts out on its
        # private Docker bridge; don't override an operator's explicit mode.
        url = url.update_query_dict({"sslmode": "require"})
    return url


url = _database_url(DATABASE_URL)
is_sqlite = url.get_backend_name() == "sqlite"
connect_args = {"check_same_thread": False} if is_sqlite else {}

# pool_pre_ping=True tests connections before executing queries to prevent SSL disconnect errors
engine: Engine = create_engine(
    url,
    echo=False,
    hide_parameters=True,
    connect_args=connect_args,
    pool_pre_ping=True,
    pool_recycle=300  # Recycles connections every 5 minutes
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
    if target.dialect.name != "sqlite":
        return
    # Lightweight schema migration for existing SQLite databases.
    with Session(target) as session:
        for statement in (
            "ALTER TABLE user ADD COLUMN is_recruiter BOOLEAN DEFAULT 0 NOT NULL",
            "ALTER TABLE job ADD COLUMN deadline DATETIME",
            "CREATE INDEX IF NOT EXISTS ix_job_deadline ON job (deadline)",
            "ALTER TABLE savedjob ADD COLUMN deadline_notified_for DATETIME",
            "ALTER TABLE profile ADD COLUMN company_name VARCHAR",
            "ALTER TABLE profile ADD COLUMN job_title VARCHAR",
            "ALTER TABLE profile ADD COLUMN location VARCHAR",
            "ALTER TABLE profile ADD COLUMN bio VARCHAR",
            "ALTER TABLE application ADD COLUMN updated_by_id INTEGER REFERENCES user(id)",
            "CREATE INDEX IF NOT EXISTS ix_application_updated_by_id ON application (updated_by_id)",
        ):
            try:
                session.exec(text(statement))
                session.commit()
            except Exception:
                session.rollback()


def get_session():
    with Session(engine) as session:
        yield session
