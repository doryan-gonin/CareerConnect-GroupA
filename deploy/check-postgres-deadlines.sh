# Sourced only by check-postgres.sh --deadline-upgrade, with its disposable DB.
# Use the real pre-deadline main image, not a stripped approximation of today's model.
old_image=ghcr.io/doryan-gonin/careerconnect-groupa@sha256:702f36a08f49727727721b360eeb1615593d8ae792aa14264e3ef7c2d6259dd8
old_commit=765f6b01ae645516fa3d48d9b7b1d051f8e4bda3
docker pull --platform linux/amd64 "$old_image"
[[ $(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$old_image") == "$old_commit" ]]

owner_psql() {
  compose exec -T --user postgres db psql -X -w -v ON_ERROR_STOP=1 -d careerconnect -q "$@"
}
app_python() { compose run --rm --no-deps --pull never -T app python "$@"; }
validate_schema() { app_python -m deploy.postgres_schema validate; }
old_reader() (
  export CAREERCONNECT_IMAGE=$old_image DOCKER_DEFAULT_PLATFORM=linux/amd64
  app_python "$@"
)

docker run --platform linux/amd64 --rm --network none --read-only "$old_image" \
  python -m deploy.postgres_schema emit | owner_psql
[[ $(owner_psql -Atc 'SHOW server_version_num') == 180007 ]]
owner_psql <<'SQL'
SET ROLE careerconnect_schema_owner;
SET search_path = public;
INSERT INTO "user" (email_address, password_hash, is_recruiter, created_at, failed_attempts)
VALUES ('deadline-synthetic@example.com', 'unused', false, '2025-01-01Z', 0);
INSERT INTO job (title, company_name, description, location, category, job_type,
                 job_schedule, is_active, posted_at)
VALUES ('Synthetic old job', 'Example', 'Fixture', 'Montreal', 'Engineering', 'PERMANENT',
        'FULL_TIME', true, '2025-01-01Z');
INSERT INTO savedjob (user_id, job_id, saved_at) VALUES (1, 1, '2025-01-02Z');
INSERT INTO notification (user_id, title, message, notification_type, is_read, created_at)
VALUES (1, 'Synthetic old notification', 'Fixture', 'STATUS_UPDATE', true, '2025-01-02Z');
SQL

if validate_schema >"$sandbox/upgrade-rejected.log" 2>&1; then exit 1; fi
grep -qF 'PostgreSQL schema is missing job.deadline' "$sandbox/upgrade-rejected.log"
# The runtime role cannot switch into the owner role or apply the migration.
if compose exec -T db bash -c 'PGPASSWORD="$CAREERCONNECT_DB_PASSWORD" psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U careerconnect -d careerconnect' \
  <"$dir/migrations/001-job-deadlines.sql" >"$sandbox/runtime-ddl.log" 2>&1; then exit 1; fi
grep -qF 'permission denied to set role' "$sandbox/runtime-ddl.log"

# A colliding index must abort the entire transaction, not silently accept drift.
owner_psql -c 'SET ROLE careerconnect_schema_owner; CREATE INDEX ix_job_deadline ON public.job (title)'
if owner_psql <"$dir/migrations/001-job-deadlines.sql" >"$sandbox/migration-drift.log" 2>&1; then exit 1; fi
grep -qF 'Unexpected deadline schema' "$sandbox/migration-drift.log"
if validate_schema >"$sandbox/upgrade-rejected.log" 2>&1; then exit 1; fi
grep -qF 'PostgreSQL schema is missing job.deadline' "$sandbox/upgrade-rejected.log"
owner_psql -c 'SET ROLE careerconnect_schema_owner; DROP INDEX public.ix_job_deadline'

owner_psql <"$dir/migrations/001-job-deadlines.sql"
owner_psql <"$dir/migrations/001-job-deadlines.sql"
if validate_schema >"$sandbox/missing-recruiter-cols.log" 2>&1; then exit 1; fi
grep -qF 'PostgreSQL schema is missing profile.company_name' "$sandbox/missing-recruiter-cols.log"
if compose exec -T db bash -c 'PGPASSWORD="$CAREERCONNECT_DB_PASSWORD" psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U careerconnect -d careerconnect' \
  <"$dir/migrations/002-recruiter-profile-and-attribution.sql" >"$sandbox/runtime-ddl-002.log" 2>&1; then exit 1; fi
grep -qF 'permission denied to set role' "$sandbox/runtime-ddl-002.log"

owner_psql <"$dir/migrations/002-recruiter-profile-and-attribution.sql"
owner_psql <"$dir/migrations/002-recruiter-profile-and-attribution.sql"
validate_schema
# The runtime preflight must also reject a same-name but incorrect index.
owner_psql -c 'SET ROLE careerconnect_schema_owner; DROP INDEX public.ix_job_deadline; CREATE INDEX ix_job_deadline ON public.job (title)'
if validate_schema >"$sandbox/index-drift.log" 2>&1; then exit 1; fi
grep -qF 'PostgreSQL index mismatch for job.deadline' "$sandbox/index-drift.log"
owner_psql -c 'SET ROLE careerconnect_schema_owner; DROP INDEX public.ix_job_deadline'
owner_psql <"$dir/migrations/001-job-deadlines.sql"
owner_psql -c 'SET ROLE careerconnect_schema_owner; DROP INDEX public.ix_application_updated_by_id; CREATE INDEX ix_application_updated_by_id ON public.application (job_id)'
if validate_schema >"$sandbox/index-drift-002.log" 2>&1; then exit 1; fi
grep -qF 'PostgreSQL index mismatch for application.updated_by_id' "$sandbox/index-drift-002.log"
owner_psql -c 'SET ROLE careerconnect_schema_owner; DROP INDEX public.ix_application_updated_by_id'
owner_psql <"$dir/migrations/002-recruiter-profile-and-attribution.sql"
validate_schema

# The old image can still deserialize its rows after the additive migration.
old_reader - <<'PY'
from sqlmodel import Session
from backend.database import engine
from backend.models import Job, Notification, SavedJob

with Session(engine) as session:
    assert session.get(Job, 1).title == "Synthetic old job"
    assert session.get(SavedJob, 1).job_id == 1
    assert session.get(Notification, 1).notification_type.value == "status_update"
PY

app_python - before-opt-in <"$dir/check_postgres_deadlines.py"
compose up -d --no-deps --no-build --pull never --wait --wait-timeout 90 app
compose exec -T app python - default-off <"$dir/check_postgres_deadlines.py"

# The same shipped ASGI entrypoint starts its first sweep, not a manual CLI.
printf 'JOB_DEADLINE_SWEEP_ENABLED=true\nJOB_DEADLINE_SWEEP_INTERVAL_SECONDS=1\n' >>"$CAREERCONNECT_ENV_FILE"
compose up -d --no-deps --no-build --pull never --force-recreate --wait --wait-timeout 90 app
compose exec -T app python - enabled <"$dir/check_postgres_deadlines.py"
compose stop app
app_python - concurrent <"$dir/check_postgres_deadlines.py"

# Demonstrate the old enum reader's failure, then the approved row downgrade.
old_reader - <<'PY'
from sqlmodel import Session, select
from backend.database import engine
from backend.models import Notification

with Session(engine) as session:
    try:
        session.exec(select(Notification)).all()
    except LookupError as exc:
        assert "DEADLINE_APPROACHING" in str(exc)
    else:
        raise AssertionError("The old model unexpectedly read the new enum value")
PY
owner_psql <"$dir/migrations/001-job-deadlines-rollback-rows.sql"
owner_psql <"$dir/migrations/001-job-deadlines-rollback-rows.sql"
old_reader - <<'PY'
from sqlmodel import Session, select
from backend.database import engine
from backend.models import Notification

with Session(engine) as session:
    rows = session.exec(select(Notification).order_by(Notification.id)).all()
    assert rows[0].notification_type.value == "status_update" and rows[0].is_read
    assert [row.notification_type.value for row in rows[1:]] == ["system", "system"]
    assert all(row.title.startswith("Deadline Approaching:") for row in rows[1:])
PY
validate_schema
app_python - after-rollback <"$dir/check_postgres_deadlines.py"
printf 'PostgreSQL 18.7 deadline upgrade, Shipyard scheduler, and old-reader rollback passed.\n'
