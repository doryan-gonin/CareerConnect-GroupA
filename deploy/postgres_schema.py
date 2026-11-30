"""Emit fresh-schema SQL offline, or validate a staged database as the app role."""

import argparse
import sys
from os import getenv

from sqlalchemy import create_mock_engine, inspect, text
from sqlalchemy.dialects.postgresql import INTEGER, TIMESTAMP, VARCHAR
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
   AND current_setting('session_replication_role') = 'origin'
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


# A full btree with deadline as its first key supports range checks and ordering.
# pg_index flags matter: a failed concurrent build can leave a reflected index
# that PostgreSQL won't use. The equivalent index need not have a specific name.
_DEADLINE_INDEX_CHECK = text("""
SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_index AS i
    JOIN pg_catalog.pg_attribute AS a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    JOIN pg_catalog.pg_class AS idx ON idx.oid = i.indexrelid
    JOIN pg_catalog.pg_am AS am ON am.oid = idx.relam
    WHERE i.indrelid = 'public.job'::regclass AND a.attname = 'deadline'
      AND am.amname = 'btree' AND i.indpred IS NULL
      AND i.indisvalid AND i.indisready AND i.indislive
)
""")

# Match ON CONFLICT (dedupe_key): one plain key column (INCLUDE columns are
# allowed), a full unique index, and immediate enforcement. An inferred
# deferrable index can break inserts even alongside a valid immediate index.
# NULLs must remain distinct so unkeyed notifications can coexist.
_DEADLINE_ARBITER_CHECK = text("""
SELECT count(*) > 0
       AND bool_and(i.indimmediate AND i.indisready AND i.indislive AND NOT i.indnullsnotdistinct)
FROM pg_catalog.pg_index AS i
JOIN pg_catalog.pg_attribute AS a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
WHERE i.indrelid = 'public.notification'::regclass AND a.attname = 'dedupe_key'
  AND i.indisunique AND NOT i.indisexclusion AND i.indisvalid
  AND i.indnkeyatts = 1 AND i.indpred IS NULL
""")


_ATTRIBUTION_INDEX_CHECK = text("""
SELECT EXISTS (
    SELECT FROM pg_catalog.pg_index i
    WHERE i.indexrelid = to_regclass('public.ix_application_updated_by_id')
      AND i.indisvalid AND i.indisready AND i.indislive
      AND pg_get_indexdef(i.indexrelid) IN (
          'CREATE INDEX ix_application_updated_by_id ON application USING btree (updated_by_id)',
          'CREATE INDEX ix_application_updated_by_id ON public.application USING btree (updated_by_id)'
      )
)
""")

_ATTRIBUTION_FK_CHECK = text("""
SELECT EXISTS (
    SELECT FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_attribute source ON source.attrelid = c.conrelid
      AND c.conkey = ARRAY[source.attnum]
    JOIN pg_catalog.pg_attribute target ON target.attrelid = c.confrelid
      AND c.confkey = ARRAY[target.attnum]
    WHERE c.conrelid = 'public.application'::regclass AND c.contype = 'f'
      AND c.confrelid = 'public."user"'::regclass AND target.attname = 'id'
      AND source.attname = 'updated_by_id' AND c.convalidated AND c.conenforced AND NOT c.condeferrable
      AND c.confupdtype = 'a' AND c.confdeltype = 'a' AND c.confmatchtype = 's'
      AND 4 = (
          SELECT count(DISTINCT p.proname) FROM pg_trigger t
          JOIN pg_proc p ON p.oid = t.tgfoid AND p.pronamespace = 'pg_catalog'::regnamespace
          WHERE t.tgconstraint = c.oid AND t.tgisinternal AND NOT t.tgdeferrable
            AND t.tgenabled IN ('O', 'A')
            AND ((t.tgrelid = c.conrelid AND t.tgconstrrelid = c.confrelid AND (
                (t.tgtype = 5 AND p.proname = 'RI_FKey_check_ins') OR
                (t.tgtype = 17 AND p.proname = 'RI_FKey_check_upd')
            )) OR (t.tgrelid = c.confrelid AND t.tgconstrrelid = c.conrelid AND (
                (t.tgtype = 9 AND p.proname = 'RI_FKey_noaction_del') OR
                (t.tgtype = 17 AND p.proname = 'RI_FKey_noaction_upd')
            )))
      )
)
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
                actual_type = actual["type"]
                if isinstance(column.type, Enum) and (
                    getattr(actual_type, "name", None) != column.type.name
                    or not set(column.type.enums) <= set(enums.get(column.type.name, []))
                ):
                    raise SchemaError(f"PostgreSQL enum mismatch for {table.name}.{column.name}")
            if table.name == "job":
                deadline = columns["deadline"]
                deadline_type = deadline["type"]
                if (
                    not isinstance(deadline_type, TIMESTAMP)
                    or not deadline_type.timezone
                    or not deadline["nullable"]
                ):
                    raise SchemaError(
                        "PostgreSQL schema requires nullable timestamptz for job.deadline"
                    )
            recruiter_columns = {
                "profile": ("company_name", "job_title", "location", "bio"),
                "application": ("updated_by_id", "attributed_at"),
            }
            for name in recruiter_columns.get(table.name, ()):
                entry = columns[name]
                actual_type = entry["type"]
                if name == "attributed_at":
                    type_ok = (
                        isinstance(actual_type, TIMESTAMP)
                        and actual_type.timezone
                        and actual_type.precision is None
                    )
                elif table.name == "profile":
                    type_ok = isinstance(actual_type, VARCHAR) and actual_type.length is None
                else:
                    type_ok = isinstance(actual_type, INTEGER)
                if not type_ok or not entry["nullable"] or entry["default"] is not None:
                    raise SchemaError(
                        f"PostgreSQL recruiter profile schema mismatch for {table.name}.{name}"
                    )
            if table.name == "notification" and not columns["dedupe_key"]["nullable"]:
                raise SchemaError("PostgreSQL schema requires nullable notification.dedupe_key")
        if not conn.execute(_DEADLINE_INDEX_CHECK).scalar_one():
            raise SchemaError("PostgreSQL schema requires a valid btree index on job.deadline")
        if not conn.execute(_DEADLINE_ARBITER_CHECK).scalar_one():
            raise SchemaError(
                "PostgreSQL schema requires a usable immediate unique index on notification.dedupe_key"
            )
        if not conn.execute(_ATTRIBUTION_INDEX_CHECK).scalar_one():
            raise SchemaError(
                "PostgreSQL schema requires a valid btree index on application.updated_by_id"
            )
        if not conn.execute(_ATTRIBUTION_FK_CHECK).scalar_one():
            raise SchemaError(
                "PostgreSQL attribution requires an enforced and validated no-action foreign key to user.id"
            )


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
