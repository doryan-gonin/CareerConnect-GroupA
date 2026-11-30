# PostgreSQL cutover on Shipyard

Cut over **one environment at a time**. The tracked `compose.yaml` and new reconciler require PostgreSQL; they never activate SQLite. Do not overwrite the installed legacy `compose.yaml`, env files or reconciler while either environment still uses them. No release copies data. The Shipyard app never creates or migrates tables. Prepare the schema explicitly before activating the release. Rehearse a separately reviewed, authorized restore for the exact branch schema, map native enum labels, and reset sequences after explicit-ID inserts. Keep `/data` mounted for resumes.

| Environment | New config directory | PostgreSQL volume | App port |
| --- | --- | --- | --- |
| `main` | `/etc/careerconnect/postgres/main` | `careerconnect-main_postgres` | 8211 |
| `beta` | `/etc/careerconnect/postgres/beta` | `careerconnect-beta_postgres` | 8212 |

Each DB uses its project's internal `database` network, no published port, and independent passwords. `postgres` owns the database. The scoped `careerconnect_schema_owner` role owns the `public` schema and its objects, but cannot log in. The runtime role has `search_path=public`; the `PUBLIC` pseudo-role has no permissions on that schema. The app's `careerconnect` role has database CONNECT, schema/type USAGE, table SELECT/INSERT/UPDATE/DELETE, and sequence USAGE; it does not inherit the owner role and cannot run schema DDL. Only the DB container gets the admin credential. PostgreSQL 18 uses `/var/lib/postgresql/18/docker` inside its persistent `/var/lib/postgresql` mount. Each DB starts with a 512 MiB memory limit, 64 MiB shared buffers and a 30-connection limit. Validate restore/load headroom; these are not production capacity guarantees.

## 1. Stage PostgreSQL without restarting the app

Run from a reviewed checkout in a root shell on Shipyard, with tracing disabled. Set `env` to `beta` or `main`. Use a current Docker Compose plugin. Keep `AI_MOCK_MODE=true` and block provider egress while validating legacy data; do not enable live AI or public access without approval.

```bash
set +x
set -euo pipefail
umask 077
case "$env" in main) port=8211 ;; beta) port=8212 ;; *) exit 2 ;; esac
project=careerconnect-$env
state=/var/lib/$project
config=/etc/careerconnect/postgres/$env
libexec=/usr/local/libexec/careerconnect/postgres-$env
install -d -m 0700 /etc/careerconnect/postgres "$config"
install -m 0644 deploy/compose.yaml "$config/compose.yaml"
install -m 0755 deploy/postgres-init.sh "$config/postgres-init.sh"
install -D -m 0755 deploy/reconcile.sh "$libexec/reconcile.sh"
```

Stage independent DB credentials once. The following preserves the existing JWT secret and environment-specific settings; on a fresh install it generates a JWT secret. `DATABASE_URL` belongs only in the new `app.env`, not shell arguments or the legacy env file.

```bash
# Fails if either new env file already exists; don't rerun over existing credentials.
if [[ -e "$config/db.env" || -e "$config/app.env" ]]; then
  printf 'Staged credentials already exist; refusing to overwrite them.\n' >&2
  exit 1
fi
set -o noclobber
{
  printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)"
  printf 'CAREERCONNECT_DB_PASSWORD=%s\n' "$(openssl rand -hex 32)"
} >"$config/db.env"
{
  if [[ -f "/etc/careerconnect/$env.env" ]]; then
    awk '!/^[[:space:]]*(export[[:space:]]+)?(AI_MOCK_MODE|DATABASE_URL)([[:space:]]*[:=]|[[:space:]]*$)/' \
      "/etc/careerconnect/$env.env"
  else
    printf 'JWT_SECRET_KEY=%s\n' "$(openssl rand -hex 32)"
  fi
  printf '\nAI_MOCK_MODE=true\n'
  awk -F= '/^CAREERCONNECT_DB_PASSWORD=[0-9a-f]+$/ {
    printf "DATABASE_URL=postgresql+psycopg://careerconnect:%s@db:5432/careerconnect?sslmode=disable\n", $2
  }' "$config/db.env"
} >"$config/app.env"
set +o noclobber
```

The password in `DATABASE_URL` is the app password, never the admin password. `sslmode=disable` is only for this private bridge; other PostgreSQL URLs default to `sslmode=require` when not specified. The Shipyard cluster uses UTC to preserve the application's existing timezone-naive UTC columns. Changing `db.env` does not rotate passwords on an existing volume; coordinate database-side rotation and the app update. Never reinitialize an existing volume to retry unless it is confirmed disposable.

Use the following helper. During **DB-only staging**, `image` is a required Compose placeholder that is not used to start or pull the app (use the current recorded digest if available). **Never start the app with a placeholder or a pre-cutover image.**

```bash
shipyard_postgres() (
  export CAREERCONNECT_IMAGE=${image:?set image} CAREERCONNECT_PORT=$port
  export CAREERCONNECT_NETWORK=$project-edge NETWORK_ALIAS=$project
  export CAREERCONNECT_ENV_FILE=$config/app.env
  export CAREERCONNECT_POSTGRES_ENV_FILE=$config/db.env
  export CAREERCONNECT_POSTGRES_INIT_FILE=$config/postgres-init.sh
  docker compose -p "$project" -f "$config/compose.yaml" "$@"
)
image=$(jq -r '.image // empty' "$state/current" 2>/dev/null || true)
image=${image:-unused-for-db-staging}
shipyard_postgres config --quiet
shipyard_postgres pull db
shipyard_postgres up -d --no-deps --no-build --pull never --wait --wait-timeout 90 db
```

The DB can be staged and restarted independently while the legacy app continues serving; do not use `--remove-orphans`. Verify the installed init script matches the reviewed file, both env files are root-owned `0600`, the new config directory is root-owned `0700`, and container mount metadata shows the named volume and read-only init script. Do not print env files, raw `compose config`, or container environments.
## 2. Prepare and validate the schema before starting the app

Confirm the target branch's **current push CI** passed `Backend`, `Frontend` and `Release image`, and exposes exactly one `Shipyard PostgreSQL image …` digest. Set `image` to that digest, pull it, and verify its OCI revision matches the commit. Smoke-test the exact digest in a disposable project, preferably on the target platform. PR runs never publish a release digest.

**Fresh database:** Generate initial DDL from the verified app image with no network and no credentials. Apply it as a root operator via a local socket inside the DB container. The SQL runs as the NOLOGIN schema owner for that transaction only. Run this once against an empty `public` schema, not against an imported or previously bootstrapped schema:

```bash
docker run --rm --network none --read-only "$image" python -m deploy.postgres_schema emit |
  shipyard_postgres exec -T --user postgres db psql -X -w -v ON_ERROR_STOP=1 -d careerconnect -q
```

**Legacy import:** Prefer creating the target schema with the same command and loading mapped data only into it using the reviewed restore process. If the restore creates objects itself, it must finish them under `careerconnect_schema_owner` in `public` with the required grants. Existing `public` imports need no schema remapping. Do not replay source database/role ownership or add schema-owner membership to the app role. A volume initialized by an earlier revision may still have an app-owned database or app-owned objects; the Docker init script does not rerun. Use a fresh dedicated volume or an explicit, separately reviewed ownership/schema migration; never delete populated data to retry.

**Both paths:** Validate grants, tables, columns and enum labels using the same app image and runtime credentials. This command does not start the app or run DDL. Verify any import privately with aggregate/non-destructive checks, including write isolation, before any traffic switch. Schema validation does not replace data checks or a migration/rollback rehearsal.

```bash
shipyard_postgres run --rm --no-deps --pull never -T app python -m deploy.postgres_schema validate
```

### Existing main database: job deadlines (#290, #139)

**Main only.** Do not run the fresh-schema emitter against the existing database. Before merging or scheduling the release, agree on an owner and maintenance window, rehearse against the exact prior and candidate images, and review [the migration](migrations/001-job-deadlines.sql) and [the rollback row conversion](migrations/001-job-deadlines-rollback-rows.sql). On a disposable AMD64 Docker context, run `bash deploy/check-postgres.sh IMAGE` for a fresh PostgreSQL 18.7 database and `bash deploy/check-postgres.sh IMAGE --deadline-upgrade` for the upgrade from the published `765f6b0` image. The latter seeds only synthetic data and verifies the old reader before and after rollback.

1. On Shipyard, restrict main traffic and writes; create `/var/lib/careerconnect-main/paused`, stop `careerconnect@main.timer`, and wait for `careerconnect@main.service` and any manual reconcile to finish. Use the `shipyard_postgres` helper above with `env=main`, the main paths, and the recorded image. Save the protected release state, exact rollback digest, root-only configuration, and verified PostgreSQL and upload backups. Leave the beta project and automation alone. Stop `app` (`shipyard_postgres stop app`) and confirm that no other app or maintenance process writes to this database.
2. Confirm PostgreSQL 18.7, the expected owner/runtime roles, and the intended main database privately. Apply the checked-in SQL from the reviewed checkout as the database operator via the DB container's local peer socket:

   ```bash
   shipyard_postgres exec -T --user postgres db psql -X -w -v ON_ERROR_STOP=1 -d careerconnect -q \
     < deploy/migrations/001-job-deadlines.sql
   ```

   The SQL switches to `careerconnect_schema_owner` only inside the transaction. It adds two nullable `timestamp with time zone` columns without defaults or backfills, creates the nonunique btree `ix_job_deadline`, and inserts `DEADLINE_APPROACHING` before `SYSTEM`. No rows or grants change. `ALTER TABLE` requires `ACCESS EXCLUSIVE`; the nonconcurrent index is built in the same transaction, so hold the maintenance window until commit. The lock timeout is 5 seconds and the statement timeout is 60 seconds; a `psql` error closes the transaction without partial DDL. Check contention/drift and review the plan before retrying. Reapplying on the correct schema is safe; mismatched column, index or enum definitions fail closed. A fresh database already has these objects and needs no upgrade.
3. Set `image` to the exact green main push digest and use the command above to validate it as the runtime role, before replacing the app. Keep `JOB_DEADLINE_SWEEP_ENABLED` absent or `false` in main's protected `app.env`. As long as no `DEADLINE_APPROACHING` rows exist, the pre-#290 image can still read the database with the additive schema. After validation, remove the pause marker **only** for the supervised reconcile; leave the timer stopped while checking the recorded digest, `/healthz`, `/jobs`, and approved authenticated checks. If reconcile does not activate the intended verified image, keep traffic restricted and pause again. Do not treat a successful unit exit as proof of activation.
4. Enable background writes only after explicit owner approval of rollback. Pause/wait for reconcile again and use only the verified current digest. Set `JOB_DEADLINE_SWEEP_ENABLED=true` in main's protected `app.env` and recreate **only** `app` (`shipyard_postgres up -d --no-deps --no-build --pull never --force-recreate --wait --wait-timeout 90 app`). The first sweep runs at startup, then every 300 seconds by default. It archives expired jobs and creates reminders within 48 hours for candidates who saved a job and have not applied. Check readiness, sanitized sweep errors, and approved aggregate or synthetic evidence; do not list user notifications or expose credentials. Disabling the flag and recreating stops future sweeps; it does not undo writes already committed.
5. Resume routing after checks. **If the flag is enabled, leave the pause marker in place and the timer stopped until its rollback target (`current` before the next rollout) is known to read the new enum and the owner approves resuming reconcile.** Before that approval, do not manually start reconcile either. Do not use image-only rollback to any pre-#290 digest once new rows exist. Future deployments must use compatible fallback images or the procedure below.

**Rollback to a pre-#290 image.** Pause and stop reconcile as above; restrict traffic, stop all app writers, and remove the flag from `app.env`. Prefer rolling back to a build that still knows the new enum. If the target cannot decode it, take a fresh protected backup, count affected rows (no row contents in logs), and get explicit approval to reclassify the reminders as `SYSTEM` before starting the old image:

```bash
shipyard_postgres exec -T --user postgres db psql -X -w -v ON_ERROR_STOP=1 -d careerconnect -q \
  < deploy/migrations/001-job-deadlines-rollback-rows.sql
shipyard_postgres exec -T --user postgres db psql -X -w -v ON_ERROR_STOP=1 -d careerconnect -Atqc \
  "SELECT count(*) FROM public.notification WHERE notification_type::text = 'DEADLINE_APPROACHING'"
```

The count must be `0` before the old image starts. This preserves notification IDs, contents, read state, and per-deadline delivery markers, but the reclassified reminders remain `SYSTEM` on re-upgrade. It does not reopen automatically archived jobs or remove deadlines: the old image does not enforce deadlines on still-active postings. Review and approve that user-visible impact before reopening access. Keep the additive schema in place and follow the image rollback steps below without restoring the volume or discarding post-release writes. Keep reconcile paused until a compatible forward release is approved.

**Reminder deduplication:** Removing and re-saving a job does not resend a reminder for the exact same deadline while the original notification from this release is retained, including after the row conversion above. Dismissing the notification alone does not resend while the saved-job marker remains. Reminders generated by development builds before this fix had no exact deadline in their reference and are not backfilled. If both the bookmark and reminder are deleted, both delivery records are gone and a later re-save may trigger another reminder. Durable deduplication after both deletions is tracked in [#295](https://github.com/doryan-gonin/CareerConnect-GroupA/issues/295).

### Existing databases: recruiter profile & application attribution

Before deploying a build containing `feat/recruiter-profile-and-applicant-ux` to an existing PostgreSQL database (`main` or `beta`), stop the app and apply [the recruiter profile & attribution migration](migrations/002-recruiter-profile-and-attribution.sql) as the database operator, then run `python -m deploy.postgres_schema validate`:

```bash
shipyard_postgres exec -T --user postgres db psql -X -w -v ON_ERROR_STOP=1 -d careerconnect -q \
  < deploy/migrations/002-recruiter-profile-and-attribution.sql
shipyard_postgres run --rm --no-deps --pull never -T app python -m deploy.postgres_schema validate
```

The migration adds four nullable `varchar` columns (`company_name`, `job_title`, `location`, `bio`) to `public.profile` and nullable `updated_by_id` (referencing `public."user"(id)`, indexed by `ix_application_updated_by_id`) to `public.application`. No existing rows or permissions are modified, so the previous application image remains compatible with the additive schema.

## 3. Activate the verified PostgreSQL release

1. Restrict routing, quiesce app traffic and writes, and stop **only the selected environment's** timer. Wait for any reconcile to finish. Save a protected, root-only pre-cutover snapshot of the legacy Compose, env file, reconciler, effective systemd unit/overrides, release state and exact image digest, and consistent SQLite and upload backups. Make sure the old image can still be pulled by digest or retain a protected copy of the image. Retain these securely for the agreed rollback window; preserve the legacy files on disk for the other environment. Never place a backup or credentials in Git.
2. Install the reviewed service as an **instance-specific unit**, not as a replacement for the shared template. This replaces the selected instance's executable while leaving the other environment untouched. Confirm there are no unmanaged drop-ins overriding `ExecStart`. If `/var/lib/$project` contains a `paused` marker, resolve the reason before resuming.

   ```bash
   install -m 0644 deploy/careerconnect@.service "/etc/systemd/system/careerconnect@$env.service"
   systemctl daemon-reload
   systemctl show "careerconnect@$env.service" -p ExecStart
   systemctl start "careerconnect@$env.service"
   ```

   The new reconciler requires the staged files, verifies the push digest/revision, validates the prepared schema before it can replace the app, then starts `app` against `db`, checks the running engine and the public app endpoints on loopback, and records `database: "postgresql"` in `current`. A pre-cutover `current` record does not prevent activation, even if its commit matches. The old reconciler ignores the new digest record and cannot switch either app on merge alone. On a fresh install, install and enable the tracked `careerconnect@.timer` template only for the selected instance.
3. Verify `current` has the expected commit, digest and PostgreSQL marker. Set `image` from the verified `current` record before using `shipyard_postgres` on the app. Check `/healthz` and `/jobs` and confirm the backend's database and UTC session without printing the URL:

   ```bash
   image=$(jq -er 'select(.database == "postgresql") | .image' "$state/current")
   shipyard_postgres exec -T app python - <<'PY'
   from sqlalchemy import text
   from backend.database import engine

   assert engine.dialect.name == "postgresql"
   with engine.connect() as conn:
       assert conn.execute(text("SELECT current_database()")).scalar_one() == "careerconnect"
       assert conn.execute(text("SHOW TimeZone")).scalar_one() == "UTC"
   print("PostgreSQL database and session verified.")
   PY
   ```

   Verify authorizations and any approved authenticated read/write checks privately, including separation between sites, before resuming routing and enabling the selected timer. Do not resume a failed cutover just because `systemctl start` returned success: reconcile may exit cleanly while waiting for CI or if paused.

## 4. Recovery and settings changes

- **PostgreSQL image rollback:** Stop the selected timer and wait for reconcile. Restore a compatible digest from `previous` only if that state contains `database: "postgresql"`. Run `shipyard_postgres up -d --no-build --pull never --wait --wait-timeout 90 app`, verify health, and update `current` to the restored release state. Do not restore or delete either volume just to roll back the image. The same command with the verified current digest and `--force-recreate` applies app settings changes.
- **Emergency SQLite recovery (operator-only):** Keep routing restricted and the timer stopped. Preserve PostgreSQL and reconcile any writes since cutover before returning to stale SQLite data. Recover the exact pre-cutover SQLite/upload state, digest, env file and Compose configuration **from the protected snapshot**. Run that snapshot's Compose manually with the same project name; do not remove orphans or volumes. Restore the selected environment's release state and legacy service binding from the snapshot without replacing files used by the other environment. Record and verify recovery before reopening traffic. Keep automation stopped until the environment is ready for a verified PostgreSQL release again. Do not add a marker, fallback URL, or alternate Compose file to the PostgreSQL release.
- **Redaction:** Keep credentials out of shell history, process arguments, logs, Git, and support bundles. Docker socket/root access can read injected secrets. Only inspect specific safe fields. Never run `down -v` or `--remove-orphans` to switch databases.
- **Local verification:** `bash deploy/check-image.sh IMAGE` uses explicitly configured SQLite; `bash deploy/check-postgres.sh IMAGE` uses generated credentials, mock AI, and disposable volumes. They must not be run with live fixtures or config.
