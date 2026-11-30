from sqlalchemy import event, inspect, text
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
    if target.dialect.name != "sqlite":
        return
    # Keep existing SQLite installations usable as the SQLModel schema grows.
    with Session(target) as session:
        for statement in (
            "ALTER TABLE user ADD COLUMN is_recruiter BOOLEAN DEFAULT 0 NOT NULL",
            "ALTER TABLE job ADD COLUMN deadline TIMESTAMP WITH TIME ZONE",
            "CREATE INDEX IF NOT EXISTS ix_job_deadline ON job (deadline)",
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

    # New local-only migrations fail visibly on real DDL errors instead of
    # treating every failure as a duplicate column. SQLite normally omits an
    # implicit BEGIN for DDL; acquire the writer lock before inspecting.
    with target.begin() as connection:
        connection.exec_driver_sql("BEGIN IMMEDIATE")
        inspector = inspect(connection)
        for table, columns in (
            (
                "profile",
                {name: "VARCHAR" for name in ("company_name", "job_title", "location", "bio")},
            ),
            (
                "application",
                {"updated_by_id": 'INTEGER REFERENCES "user"(id)', "attributed_at": "DATETIME"},
            ),
        ):
            existing = {entry["name"] for entry in inspector.get_columns(table)}
            for name, definition in columns.items():
                if name not in existing:
                    connection.exec_driver_sql(
                        f"ALTER TABLE {table} ADD COLUMN {name} {definition}"
                    )
        connection.exec_driver_sql(
            "CREATE INDEX IF NOT EXISTS ix_application_updated_by_id ON application (updated_by_id)"
        )


def get_session():
    with Session(engine) as session:
        yield session
