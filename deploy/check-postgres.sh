#!/usr/bin/env bash
# Release smoke test: isolated PostgreSQL 18, disposable credentials/data, mock AI.
set -euo pipefail
umask 077
export CAREERCONNECT_IMAGE=${1:?Usage: check-postgres.sh IMAGE (must already exist locally)}
dir=$(cd -- "$(dirname -- "$0")" && pwd)
sandbox=$(mktemp -d)
project=cc-postgres-smoke-$(openssl rand -hex 6)
export CAREERCONNECT_NETWORK=$project-edge NETWORK_ALIAS=$project CAREERCONNECT_PORT=0
export CAREERCONNECT_ENV_FILE=$sandbox/app.env CAREERCONNECT_POSTGRES_ENV_FILE=$sandbox/db.env
export CAREERCONNECT_POSTGRES_INIT_FILE=$dir/postgres-init.sh

base_compose() {
  docker compose --project-name "$project" --file "$dir/compose.yaml" "$@"
}
compose() { base_compose --file "$dir/compose.postgres.yaml" "$@"; }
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
  printf 'AI_MOCK_MODE=true\nAI_API_BASE_URL=\nAI_API_KEY=\n'
} >"$CAREERCONNECT_ENV_FILE"
unset app_password

# Reject an accidentally exposed database without rendering secrets.
compose config --no-env-resolution --format json | jq -e '
  .networks.database.internal == true and
  (.services.db.ports // [] | length == 0) and
  (.services.db.networks | keys == ["database"]) and
  (.services.app.networks | keys == ["database", "edge"]) and
  (.services.db.volumes | any(.source == "postgres" and .target == "/var/lib/postgresql"))
' >/dev/null

docker network create "$CAREERCONNECT_NETWORK" >/dev/null
# A configured URL cannot change which DB the base-only app uses.
base_compose up -d --no-build --pull never --wait --wait-timeout 90
base_compose exec -T app python -c 'from backend.database import engine; assert engine.dialect.name == "sqlite"'
old_app=$(base_compose ps -q app)
compose pull db
# Stage only PostgreSQL while the base-only app keeps serving SQLite.
compose up -d --no-build --pull never --no-deps --wait --wait-timeout 90 db
[[ -n "$old_app" && $(compose ps -q app) == "$old_app" ]]
compose up -d --no-build --pull never --wait --wait-timeout 90

# Query the real app engine, then write through the public HTTP API.
compose exec -T app python - <<'PY'
from urllib.request import Request, urlopen
import json

from sqlalchemy import create_engine, text
from sqlalchemy.exc import OperationalError
from backend.config import AI_MOCK_MODE
from backend.database import engine

assert AI_MOCK_MODE and engine.dialect.name == "postgresql"
with engine.connect() as conn:
    assert conn.execute(text("SHOW server_version_num")).scalar_one().startswith("18")
    assert conn.execute(text("SHOW TimeZone")).scalar_one() == "UTC"
    assert conn.execute(text("SELECT current_user")).scalar_one() == "careerconnect"
    assert not conn.execute(text("SELECT rolsuper OR rolcreatedb OR rolcreaterole "
                                 "FROM pg_roles WHERE rolname = current_user")).scalar_one()
    assert not conn.execute(text("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()")).scalar_one()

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
printf 'PostgreSQL 18 smoke passed (isolation, least privilege, UTC, app API, persistence).\n'
