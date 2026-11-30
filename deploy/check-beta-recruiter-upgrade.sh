#!/usr/bin/env bash
# Rehearse beta only, on a new disposable PostgreSQL volume with mock AI.
# Provide the candidate and the exact previously deployed beta image, pulled locally.
set -euo pipefail
umask 077
candidate=${1:?Usage: check-beta-recruiter-upgrade.sh CANDIDATE_IMAGE PRIOR_BETA_IMAGE}
prior=${2:?Provide the exact prior beta image}
dir=$(cd -- "$(dirname -- "$0")" && pwd)
project=cc-beta-recruiter-$(openssl rand -hex 6)
sandbox=$(mktemp -d)
export CAREERCONNECT_IMAGE=$prior CAREERCONNECT_PORT=0
export CAREERCONNECT_NETWORK=$project-edge NETWORK_ALIAS=$project
export CAREERCONNECT_ENV_FILE=$sandbox/app.env CAREERCONNECT_POSTGRES_ENV_FILE=$sandbox/db.env
export CAREERCONNECT_POSTGRES_INIT_FILE=$dir/postgres-init.sh
compose() { docker compose -p "$project" -f "$dir/compose.yaml" "$@"; }
cleanup() {
  compose down --volumes >/dev/null 2>&1 || true
  docker network rm "$CAREERCONNECT_NETWORK" >/dev/null 2>&1 || true
  rm -rf -- "$sandbox"
}
trap cleanup EXIT

docker image inspect "$candidate" "$prior" >/dev/null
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

db() { compose exec -T --user postgres db psql -X -w -v ON_ERROR_STOP=1 -d careerconnect "$@"; }
validate() { compose run --rm --no-deps --pull never -T app python -m deploy.postgres_schema validate; }
start_app() { compose up -d --no-deps --no-build --pull never --force-recreate --wait --wait-timeout 90 app; }
api_check() { compose exec -T app python - "$1" <"$dir/check-beta-recruiter-upgrade.py"; }
migrate() { db -q <"$dir/migrations/002-recruiter-profile-and-attribution.sql"; }
owner() { db -q -c 'SET ROLE careerconnect_schema_owner' -c "$1"; }
expect_drift_rejected() {
  if validate >"$sandbox/drift-validate.log" 2>&1 || migrate >"$sandbox/drift-migrate.log" 2>&1; then
    echo "Unexpectedly accepted $1 drift" >&2
    exit 1
  fi
  grep -qF "$2" "$sandbox/drift-validate.log"
  grep -qF 'Unexpected recruiter profile / attribution schema' "$sandbox/drift-migrate.log"
}

docker network create "$CAREERCONNECT_NETWORK" >/dev/null
compose pull db
compose up -d --no-build --pull never --no-deps --wait --wait-timeout 90 db
volume_id=$(compose ps -q db)
platform=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$prior")
docker run --rm --platform "$platform" --network none --read-only "$prior" python -m deploy.postgres_schema emit | db -q
validate
start_app
api_check seed
prior_app=$(compose ps -q app)

export CAREERCONNECT_IMAGE=$candidate
if validate >"$sandbox/missing.log" 2>&1; then
  echo 'Unmigrated baseline unexpectedly passed the new schema gate' >&2
  exit 1
fi
grep -qF 'missing profile.company_name' "$sandbox/missing.log"

# Wrong column must roll back all attempted additions. No fixtures are edited.
db -q -c 'SET ROLE careerconnect_schema_owner' -c 'ALTER TABLE public.profile ADD COLUMN bio integer'
if migrate >"$sandbox/drift.log" 2>&1; then
  echo 'Drifted baseline unexpectedly passed the migration' >&2
  exit 1
fi
grep -qF 'Unexpected recruiter profile / attribution schema' "$sandbox/drift.log"
[[ $(db -Atq -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND ((table_name='profile' AND column_name='company_name') OR (table_name='application' AND column_name IN ('updated_by_id', 'attributed_at')))") == 0 ]]
db -q -c 'SET ROLE careerconnect_schema_owner' -c 'ALTER TABLE public.profile DROP COLUMN bio'
migrate
migrate
validate

owner 'DROP INDEX public.ix_application_updated_by_id; CREATE INDEX ix_application_updated_by_id ON public.application (updated_by_id) WHERE updated_by_id IS NOT NULL'
expect_drift_rejected 'partial attribution index' 'requires a valid btree index on application.updated_by_id'
owner 'DROP INDEX public.ix_application_updated_by_id; CREATE INDEX ix_application_updated_by_id ON public.application (updated_by_id)'
fk_error='requires an enforced and validated no-action foreign key to user.id'
owner 'ALTER TABLE public.application ALTER CONSTRAINT application_updated_by_id_fkey NOT ENFORCED'
expect_drift_rejected 'not-enforced attribution FK' "$fk_error"
owner 'ALTER TABLE public.application ALTER CONSTRAINT application_updated_by_id_fkey ENFORCED'
check_trigger=$(db -Atq -c "SELECT t.tgname FROM pg_trigger t JOIN pg_constraint c ON c.oid=t.tgconstraint WHERE c.conrelid='public.application'::regclass AND c.conname='application_updated_by_id_fkey' AND t.tgrelid=c.conrelid AND t.tgtype=17")
[[ "$check_trigger" =~ ^RI_ConstraintTrigger_c_[0-9]+$ ]]
db -q -c "ALTER TABLE public.application DISABLE TRIGGER \"$check_trigger\""
expect_drift_rejected 'disabled ordinary-write FK trigger' "$fk_error"
db -q -c "ALTER TABLE public.application ENABLE TRIGGER \"$check_trigger\""
validate
migrate
if db -q -c 'SET ROLE careerconnect' -c 'UPDATE public.application SET updated_by_id=-1' >"$sandbox/foreign-key.log" 2>&1; then
  echo 'Runtime could write an invalid attribution user ID' >&2
  exit 1
fi
grep -qF 'violates foreign key constraint "application_updated_by_id_fkey"' "$sandbox/foreign-key.log"
[[ $(compose ps -q app) == "$prior_app" ]]
api_check prior-online
start_app
api_check upgrade
compose stop app

export CAREERCONNECT_IMAGE=$prior
validate
start_app
api_check rollback
compose stop app

export CAREERCONNECT_IMAGE=$candidate
migrate
validate
start_app
api_check forward
[[ $(compose ps -q db) == "$volume_id" ]]
printf 'Beta PostgreSQL upgrade with prior app running, repeat, transactional drift rejection, previous reader/writer rollback and forward reopen passed on one unchanged DB container/volume.\n'
