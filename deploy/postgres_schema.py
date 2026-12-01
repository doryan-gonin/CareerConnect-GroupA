"""Emit fresh-schema SQL offline, or validate a staged database as the app role."""

import argparse
import sys
from os import getenv

from sqlalchemy import create_mock_engine, inspect, text
from sqlalchemy.sql.sqltypes import Enum
from sqlmodel import SQLModel

from backend import models as _models  # noqa: F401


def emit() -> None:
    def emit_statement(statement, *_args, **_kwargs):
        print(f"{statement.compile(dialect=mock.dialect)};")

    mock = create_mock_engine("postgresql+psycopg://", emit_statement)
    print("BEGIN; SET LOCAL ROLE careerconnect_schema_owner;")
    print("SET LOCAL search_path = public;")
    SQLModel.metadata.create_all(mock, checkfirst=False)
    print("COMMIT;")


# Require object ownership and forbid extra privileges, not only missing grants.
_ROLE_CHECK = text("""
SELECT current_user = 'careerconnect'
   AND current_database() = 'careerconnect'
   AND current_schema() = 'public'
   AND current_setting('search_path') = 'public'
   AND current_setting('TimeZone') = 'UTC'
   AND EXISTS (SELECT 1 FROM pg_database WHERE datname = current_database()
               AND pg_get_userbyid(datdba) = 'postgres')
   AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'careerconnect_schema_owner'
               AND NOT rolcanlogin AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb
               AND NOT rolreplication AND NOT rolbypassrls)
   AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user
               AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb
               AND NOT rolreplication AND NOT rolbypassrls)
   AND NOT EXISTS (SELECT 1 FROM pg_auth_members
                   WHERE member IN (current_user::regrole, 'careerconnect_schema_owner'::regrole))
   AND NOT has_database_privilege(current_user, current_database(), 'CREATE,TEMP')
   AND has_schema_privilege(current_user, 'public', 'USAGE')
   AND NOT EXISTS (SELECT 1 FROM pg_namespace WHERE has_schema_privilege(oid, 'CREATE'))
   AND EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'public'
               AND pg_get_userbyid(nspowner) = 'careerconnect_schema_owner'
               AND NOT EXISTS (SELECT 1 FROM aclexplode(nspacl) WHERE grantee = 0))
""")

_TYPE_CHECK = text("""
SELECT pg_get_userbyid(typowner) = 'careerconnect_schema_owner'
   AND has_type_privilege(pg_type.oid, 'USAGE')
   AND NOT has_type_privilege(pg_type.oid, 'USAGE WITH GRANT OPTION')
FROM pg_type JOIN pg_namespace ON pg_namespace.oid = typnamespace
WHERE nspname = 'public' AND typtype = 'e'
""")

_RELATION_CHECK = text("""
SELECT pg_get_userbyid(relowner) = 'careerconnect_schema_owner' AND CASE
    WHEN relkind IN ('r', 'p') THEN
      has_table_privilege(pg_class.oid, 'SELECT') AND has_table_privilege(pg_class.oid, 'INSERT')
      AND has_table_privilege(pg_class.oid, 'UPDATE') AND has_table_privilege(pg_class.oid, 'DELETE')
      AND NOT has_table_privilege(pg_class.oid, 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      AND NOT has_table_privilege(pg_class.oid, 'SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION,'
                                               'UPDATE WITH GRANT OPTION,DELETE WITH GRANT OPTION')
    WHEN relkind = 'S' THEN has_sequence_privilege(pg_class.oid, 'USAGE')
      AND NOT has_sequence_privilege(pg_class.oid, 'SELECT,UPDATE,USAGE WITH GRANT OPTION')
    ELSE false END
FROM pg_class JOIN pg_namespace ON pg_namespace.oid = relnamespace
WHERE nspname = 'public' AND relkind IN ('r', 'p', 'S')
""")


class SchemaError(Exception):
    """Safe validation failure message; never carries connection parameters."""


def validate() -> None:
    if not getenv("DATABASE_URL"):
        raise SchemaError("PostgreSQL validation requires an explicit DATABASE_URL")
    from backend.database import engine

    if engine.dialect.name != "postgresql":
        raise SchemaError("Schema validation requires PostgreSQL")
    with engine.connect() as conn:
        if not conn.execute(_ROLE_CHECK).scalar_one():
            raise SchemaError("PostgreSQL role, schema ownership, or search path check failed")
        if not all(conn.execute(_RELATION_CHECK).scalars()):
            raise SchemaError("PostgreSQL table or sequence grant check failed")
        if not all(conn.execute(_TYPE_CHECK).scalars()):
            raise SchemaError("PostgreSQL enum ownership or grant check failed")
        inspector = inspect(conn)
        schema = "public"
        tables = inspector.get_table_names(schema=schema)
        enums = {entry["name"]: entry["labels"] for entry in inspector.get_enums(schema=schema)}
        for table in SQLModel.metadata.sorted_tables:
            if table.name not in tables:
                raise SchemaError(f"PostgreSQL schema is missing table {table.name}")
            columns = {
                column["name"]: column
                for column in inspector.get_columns(table.name, schema=schema)
            }
            for column in table.columns:
                actual = columns.get(column.name)
                if actual is None:
                    raise SchemaError(f"PostgreSQL schema is missing {table.name}.{column.name}")
                if isinstance(column.type, Enum):
                    labels = enums.get(column.type.name, [])
                    if (
                        getattr(actual["type"], "name", None) != column.type.name
                        or not set(column.type.enums) <= set(labels)
                        or (column.type.name == "notificationtype" and column.type.enums != labels)
                    ):
                        raise SchemaError(f"PostgreSQL enum mismatch for {table.name}.{column.name}")
                if (table.name, column.name) in {
                    ("job", "deadline"), ("savedjob", "deadline_notified_for")
                } and (
                    actual["type"].compile(dialect=conn.dialect) != "TIMESTAMP WITH TIME ZONE"
                    or not actual["nullable"] or actual["default"] is not None
                ):
                    raise SchemaError(f"PostgreSQL column mismatch for {table.name}.{column.name}")
        if not conn.execute(text("""
            SELECT EXISTS (
                SELECT FROM pg_index
                WHERE indexrelid = to_regclass('public.ix_job_deadline')
                  AND indisvalid AND indisready AND pg_get_indexdef(indexrelid) IN (
                      'CREATE INDEX ix_job_deadline ON job USING btree (deadline)',
                      'CREATE INDEX ix_job_deadline ON public.job USING btree (deadline)'
                  )
            )
        """)).scalar_one():
            raise SchemaError("PostgreSQL index mismatch for job.deadline")
        if not conn.execute(text("""
            SELECT EXISTS (
                SELECT FROM pg_index
                WHERE indexrelid = to_regclass('public.ix_application_updated_by_id')
                  AND indisvalid AND indisready AND pg_get_indexdef(indexrelid) IN (
                      'CREATE INDEX ix_application_updated_by_id ON application USING btree (updated_by_id)',
                      'CREATE INDEX ix_application_updated_by_id ON public.application USING btree (updated_by_id)'
                  )
            )
        """)).scalar_one():
            raise SchemaError("PostgreSQL index mismatch for application.updated_by_id")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("emit", "validate"))
    if parser.parse_args().action == "emit":
        emit()
    else:
        try:
            validate()
        except SchemaError as error:
            print(error, file=sys.stderr)
            return 1
        except Exception:
            print(
                "Could not validate the PostgreSQL schema with the runtime credentials",
                file=sys.stderr,
            )
            return 1
        print("PostgreSQL schema and runtime permissions verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
