#!/usr/bin/env bash
# Release smoke test: isolated PostgreSQL 18, disposable credentials/data, mock AI.
set -euo pipefail
umask 077
export CAREERCONNECT_IMAGE=${1:?Usage: check-postgres.sh IMAGE [SCHEMA_IMAGE] (images must already exist locally)}
schema_image=${2:-$CAREERCONNECT_IMAGE}
dir=$(cd -- "$(dirname -- "$0")" && pwd)
expected_app_id=$(docker image inspect --format '{{.Id}}' "$CAREERCONNECT_IMAGE")
sandbox=$(mktemp -d)
project=cc-postgres-smoke-$(openssl rand -hex 6)
export CAREERCONNECT_NETWORK=$project-edge NETWORK_ALIAS=$project CAREERCONNECT_PORT=0
export CAREERCONNECT_ENV_FILE=$sandbox/app.env CAREERCONNECT_POSTGRES_ENV_FILE=$sandbox/db.env
export CAREERCONNECT_POSTGRES_INIT_FILE=$dir/postgres-init.sh

compose() { docker compose --project-name "$project" --file "$dir/compose.yaml" "$@"; }
legacy_fixture() { docker compose --project-name "$project" --file "$sandbox/legacy.yaml" "$@"; }
cleanup() {
  compose down --volumes >/dev/null 2>&1 || true
  docker network rm "$CAREERCONNECT_NETWORK" >/dev/null 2>&1 || true
  rm -rf -- "$sandbox"
}
trap cleanup EXIT

app_password=$(openssl rand -hex 32)
{
  printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)"
  printf 'CAREERCONNECT_DB_PASSWORD=%s\n' "$app_password"
} >"$CAREERCONNECT_POSTGRES_ENV_FILE"
{
  printf 'DATABASE_URL=postgresql+psycopg://careerconnect:%s@db:5432/careerconnect?sslmode=disable\n' "$app_password"
  printf 'JWT_SECRET_KEY=%s\n' "$(openssl rand -hex 32)"
  printf 'AI_MOCK_MODE=true\nAI_API_BASE_URL=\nAI_API_KEY=\nJOB_DEADLINE_SWEEP_INTERVAL_SECONDS=1\n'
} >"$CAREERCONNECT_ENV_FILE"
unset app_password
python3 - "$CAREERCONNECT_ENV_FILE" "$CAREERCONNECT_POSTGRES_ENV_FILE" <<'PY'
import os
import stat
import sys

for path in sys.argv[1:]:
    info = os.stat(path)
    assert stat.S_IMODE(info.st_mode) == 0o600 and info.st_uid == os.getuid()
PY

# Reject an accidentally exposed database without rendering secrets.
model=$(compose config --no-env-resolution --format json)
jq -e '
  .networks.database.internal == true and
  (.services.db.ports // [] | length == 0) and
  (.services.db.networks | keys == ["database"]) and
  (.services.app.networks | keys == ["database", "edge"]) and
  (.services.db.mem_limit | tonumber) == 536870912 and
  (.services.db.volumes | any(.source == "postgres" and .target == "/var/lib/postgresql"))
' <<< "$model" >/dev/null
expected_db=$(jq -er '.services.db.image | select(test("^postgres:18[.][0-9]+@sha256:[0-9a-f]{64}$"))' <<< "$model")
unset model

docker network create "$CAREERCONNECT_NETWORK" >/dev/null
# A disposable SQLite fixture stands in for a pre-cutover app in this project.
cat >"$sandbox/legacy.yaml" <<'YAML'
services:
  app:
    image: ${CAREERCONNECT_IMAGE:?}
    environment:
      JWT_SECRET_KEY: ci-only-legacy-smoke-key-not-for-production
      DATABASE_URL: sqlite:////data/careerconnect.db
    volumes:
      - data:/data
    networks:
      - edge
volumes:
  data:
networks:
  edge:
    external: true
    name: ${CAREERCONNECT_NETWORK:?}
YAML
legacy_fixture up -d --no-build --pull never --wait --wait-timeout 90
old_app=$(legacy_fixture ps -q app)
compose pull db
compose up -d --no-build --pull never --no-deps --wait --wait-timeout 90 db
db=$(compose ps -q db)
[[ $(docker inspect --format '{{.Image}}' "$db") == "$(docker image inspect --format '{{.Id}}' "$expected_db")" ]]
[[ -z $(docker port "$db") ]]
[[ $(docker inspect --format '{{.HostConfig.Memory}}' "$db") == 536870912 ]]
docker inspect --format '{{json .Mounts}}' "$db" | jq -e --arg volume "${project}_postgres" '
  any(.Type == "volume" and .Name == $volume and .Destination == "/var/lib/postgresql") and
  any(.Type == "bind" and .RW == false and .Destination == "/docker-entrypoint-initdb.d/10-careerconnect.sh")
' >/dev/null
compose restart db
compose up -d --no-build --pull never --no-deps --wait --wait-timeout 90 db
[[ -n "$old_app" && $(compose ps -q app) == "$old_app" && $(compose ps -q db) == "$db" ]]
legacy_fixture exec -T app python -c 'from backend.database import engine; assert engine.dialect.name == "sqlite"'

# Even an explicit SQLite URL is rejected in the Shipyard service.
if compose run --rm --no-deps -T -e DATABASE_URL=sqlite:////data/careerconnect.db \
  app python -c 'import deploy.app' >"$sandbox/sqlite-rejected.log" 2>&1; then exit 1; fi
grep -qF 'Shipyard requires its private PostgreSQL DATABASE_URL' "$sandbox/sqlite-rejected.log"
if compose run --rm --no-deps -T app env -u DATABASE_URL \
  python -c 'import deploy.app' >"$sandbox/missing-url.log" 2>&1; then exit 1; fi
grep -qF 'The release image requires an explicit DATABASE_URL' "$sandbox/missing-url.log"

validate_schema() { compose run --rm --no-deps --pull never -T app python -m deploy.postgres_schema validate; }
if validate_schema >"$sandbox/schema-missing.log" 2>&1; then exit 1; fi
grep -qF 'PostgreSQL schema is missing table' "$sandbox/schema-missing.log"
[[ $(compose ps -q app) == "$old_app" ]]
# Only the isolated operator command gets local peer-authenticated admin access.
docker run --rm --network none --read-only "$schema_image" python -m deploy.postgres_schema emit |
  compose exec -T --user postgres db psql -X -w -v ON_ERROR_STOP=1 -d careerconnect -q
validate_schema

# Mutate only the disposable schema, as the owner, before any app startup.
owner_ddl() {
  compose exec -T --user postgres db psql -X -w -v ON_ERROR_STOP=1 -d careerconnect -q \
    -c 'SET ROLE careerconnect_schema_owner' -c "$1"
}
expect_schema_rejected() {
  if validate_schema >"$sandbox/deadline-schema.log" 2>&1; then
    printf 'Deadline schema validation unexpectedly passed: %s\n' "$1" >&2
    exit 1
  fi
  grep -qF "$1" "$sandbox/deadline-schema.log"
}

deadline_index_error='PostgreSQL schema requires a valid btree index on job.deadline'
arbiter_error='PostgreSQL schema requires a usable immediate unique index on notification.dedupe_key'
owner_ddl 'DROP INDEX public.ix_job_deadline'
expect_schema_rejected "$deadline_index_error"
owner_ddl 'CREATE INDEX ix_job_deadline ON public.job (deadline)'
owner_ddl 'ALTER TABLE public.job ALTER COLUMN deadline SET NOT NULL'
expect_schema_rejected 'PostgreSQL schema requires nullable timestamptz for job.deadline'
owner_ddl 'ALTER TABLE public.job ALTER COLUMN deadline DROP NOT NULL, ALTER COLUMN deadline TYPE timestamp'
expect_schema_rejected 'PostgreSQL schema requires nullable timestamptz for job.deadline'
owner_ddl "ALTER TABLE public.job ALTER COLUMN deadline TYPE timestamptz USING deadline AT TIME ZONE 'UTC'"

owner_ddl 'DROP INDEX public.ix_notification_dedupe_key'
expect_schema_rejected "$arbiter_error"
for unusable_index in \
  'CREATE INDEX ix_notification_dedupe_key ON public.notification (dedupe_key)' \
  'CREATE UNIQUE INDEX ix_notification_dedupe_key ON public.notification (dedupe_key) WHERE dedupe_key IS NOT NULL' \
  'CREATE UNIQUE INDEX ix_notification_dedupe_key ON public.notification (dedupe_key) NULLS NOT DISTINCT'; do
  owner_ddl "$unusable_index"
  expect_schema_rejected "$arbiter_error"
  owner_ddl 'DROP INDEX public.ix_notification_dedupe_key'
done

# A failed concurrent unique build leaves a real indisvalid=false index. Keep
# its schema and columns otherwise identical to the production arbiter.
owner_ddl "INSERT INTO public.\"user\" (email_address, password_hash, is_recruiter, created_at, failed_attempts)
  VALUES ('invalid-index@example.com', 'synthetic', false, now(), 0)"
owner_ddl "INSERT INTO public.notification
  (user_id, title, message, notification_type, is_read, created_at, dedupe_key)
  SELECT id, 'Fixture', 'Fixture', 'DEADLINE_REMINDER', false, now(), 'fixture-duplicate'
  FROM public.\"user\" CROSS JOIN generate_series(1, 2)
  WHERE email_address = 'invalid-index@example.com'"
if owner_ddl 'CREATE UNIQUE INDEX CONCURRENTLY ix_notification_dedupe_key ON public.notification (dedupe_key)' \
  >"$sandbox/invalid-index.log" 2>&1; then
  printf 'Expected duplicate data to fail the concurrent index build\n' >&2
  exit 1
fi
grep -qF 'is duplicated' "$sandbox/invalid-index.log"
expect_schema_rejected "$arbiter_error"
owner_ddl "DROP INDEX public.ix_notification_dedupe_key;
  DELETE FROM public.notification WHERE dedupe_key = 'fixture-duplicate';
  DELETE FROM public.\"user\" WHERE email_address = 'invalid-index@example.com'"
owner_ddl 'ALTER TABLE public.notification ADD CONSTRAINT ix_notification_dedupe_key UNIQUE (dedupe_key) DEFERRABLE'
expect_schema_rejected "$arbiter_error"
# PostgreSQL can infer a deferrable twin alongside an immediate index, then
# reject the INSERT at execution time. That combination also must fail preflight.
owner_ddl 'CREATE UNIQUE INDEX smoke_immediate_dedupe ON public.notification (dedupe_key)'
expect_schema_rejected "$arbiter_error"
owner_ddl 'ALTER TABLE public.notification DROP CONSTRAINT ix_notification_dedupe_key;
  ALTER INDEX public.smoke_immediate_dedupe RENAME TO ix_notification_dedupe_key'
owner_ddl 'ALTER TABLE public.notification ALTER COLUMN dedupe_key SET NOT NULL'
expect_schema_rejected 'PostgreSQL schema requires nullable notification.dedupe_key'
owner_ddl 'ALTER TABLE public.notification ALTER COLUMN dedupe_key DROP NOT NULL'
validate_schema
printf 'Deadline schema preflight passed (valid baseline; rejected drifted columns and indexes).\n'
compose exec -T --user postgres db psql -X -w -v ON_ERROR_STOP=1 -d careerconnect -q \
  -c 'GRANT CREATE ON SCHEMA public TO careerconnect'
if validate_schema >"$sandbox/schema-overprivileged.log" 2>&1; then exit 1; fi
grep -qF 'role, schema ownership, or search path check failed' "$sandbox/schema-overprivileged.log"
compose exec -T --user postgres db psql -X -w -v ON_ERROR_STOP=1 -d careerconnect -q \
  -c 'REVOKE CREATE ON SCHEMA public FROM careerconnect'
compose up -d --no-build --pull never --wait --wait-timeout 90 app
[[ $(docker inspect --format '{{.Image}}' "$(compose ps -q app)") == "$expected_app_id" ]]

# Query the real app engine, then write through the public HTTP API.
compose exec -T app python - <<'PY'
from urllib.request import Request, urlopen
import json
import os

from sqlalchemy import create_engine, text
from sqlalchemy.exc import OperationalError, ProgrammingError
from backend.config import AI_MOCK_MODE
from backend.database import engine

assert AI_MOCK_MODE and engine.dialect.name == "postgresql"
assert "POSTGRES_PASSWORD" not in os.environ and "CAREERCONNECT_DB_PASSWORD" not in os.environ
with engine.connect() as conn:
    assert conn.execute(text("SHOW server_version_num")).scalar_one().startswith("18")
    assert conn.execute(text("SHOW TimeZone")).scalar_one() == "UTC"
    assert conn.execute(text("SHOW shared_buffers")).scalar_one() == "64MB"
    assert conn.execute(text("SHOW max_connections")).scalar_one() == "30"
    assert conn.execute(text("SELECT current_schema()")).scalar_one() == "public"
    assert conn.execute(text("SELECT current_user")).scalar_one() == "careerconnect"
    assert not conn.execute(text("SELECT rolsuper OR rolcreatedb OR rolcreaterole "
                                 "FROM pg_roles WHERE rolname = current_user")).scalar_one()
    assert not conn.execute(text("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()")).scalar_one()

try:
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE public.smoke_runtime_must_not_create (id integer)"))
        raise AssertionError("The runtime unexpectedly has DDL privileges")
except ProgrammingError as error:
    assert error.orig.sqlstate == "42501"

bad_engine = create_engine(engine.url.set(password="intentionally-wrong"))
try:
    with bad_engine.connect():
        raise AssertionError("PostgreSQL accepted an incorrect password")
except OperationalError as exc:
    if "password authentication failed" not in str(exc):
        raise AssertionError("Expected password authentication to fail") from None
finally:
    bad_engine.dispose()

payload = json.dumps({"email_address": "postgres-smoke@example.com", "password": "Synthetic-Only1!"}).encode()
request = Request("http://127.0.0.1:8080/api/auth/register", data=payload,
                  headers={"Content-Type": "application/json"})
with urlopen(request, timeout=15) as response:
    assert response.status == 201
PY

# Prove the real Shipyard lifespan writes reminders and archives as the app role.
compose exec -T app python - <"$dir/check-deadlines.py"

# Force a database container replacement and confirm PostgreSQL kept the write.
compose up -d --no-deps --pull never --force-recreate --wait --wait-timeout 90 db
compose exec -T app python - <<'PY'
from urllib.request import Request, urlopen
import json

payload = json.dumps({"email_address": "postgres-smoke@example.com", "password": "Synthetic-Only1!"}).encode()
request = Request("http://127.0.0.1:8080/api/auth/login", data=payload,
                  headers={"Content-Type": "application/json"})
with urlopen(request, timeout=15) as response:
    assert json.load(response)["access_token"]
PY
printf 'PostgreSQL 18 smoke passed (image identity, private mounts, staged restart, no fallback, least privilege, caps, app API, persistence).\n'
