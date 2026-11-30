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

### Existing beta PostgreSQL: recruiter-profile and attribution upgrade

This applies **only** to the already-running `MesterM/beta` PostgreSQL release; it is not a fresh install, SQLite import, or main migration. The verified prior beta schema at `47d8ca25a3ffc412e456a4fba62590b0dab86978` has application snapshots but lacks the six new columns. Before merging, rehearse with the exact prior beta image and a candidate build: `bash deploy/check-beta-recruiter-upgrade.sh CANDIDATE_IMAGE PRIOR_BETA_IMAGE`. This check exercises the existing database upgrade, whereas `check-postgres.sh` defaults to creating a fresh schema.

1. Get release approval. Restrict beta traffic, create a root-controlled `paused` marker in beta's release state, stop **only** `careerconnect@beta.timer`, and confirm no reconcile is running. Before schema writes, verify the current beta release record and the running image revision/digest, validate the prior image against the database, and inspect the beta PostgreSQL 18.7 catalog for the expected baseline. Confirm the exact current beta branch head has green **push** CI and one published PostgreSQL digest; pull it, verify its OCI revision, and repeat the disposable rehearsal using that exact digest. Stop if any check, branch identity, or expected schema differs.
2. Quiesce incoming beta writes for a matching database/upload backup. Leave the healthy prior app running if the exact-image rehearsal confirms online compatibility. In a root-only directory with tracing disabled and `umask 077`, save beta's exact prior release state/private configuration and take a custom-format PostgreSQL archive using `pg_dump -Fc` through the DB container's local peer socket and an upload archive from the actual beta `/data` volume mounted read-only. Confirm the mount name on the running beta container; it may differ from the Compose default. Verify checksums, read/decode the DB archive in full (`pg_restore --file=/dev/null`), and list the upload archive to `/dev/null`; check both artifacts and retain them privately. Do not print archive contents or credentials. A failed verification means no migration.
3. Run the reviewed beta SQL from the approved release checkout:

   ```bash
   shipyard_postgres exec -T --user postgres db psql -X -w -v ON_ERROR_STOP=1 -d careerconnect -q \
     < deploy/migrations/002-recruiter-profile-and-attribution.sql
   ```

   The transaction switches to `careerconnect_schema_owner`, bounds lock acquisition to 5 seconds and statements to 60 seconds, and adds four nullable `varchar` fields plus nullable `application.updated_by_id` and `application.attributed_at` (`timestamptz`). It adds the author’s `user.id` foreign key and btree index, checks that the validated PostgreSQL 18 FK is enforced on ordinary writes, and performs no backfill or enum/grant changes. The prior image can stay running, but `ACCESS EXCLUSIVE` locks and a nonconcurrent index build can briefly block queries to the affected tables. A timeout or drift aborts the transaction; keep automation paused and the prior image available. With a valid schema the command is idempotent.
4. Validate the upgraded schema using the published candidate digest and the database runtime role (`deploy.postgres_schema validate`). Verify the prior digest still accepts it, then allow only supervised beta reconcile (keep the timer stopped). Check the running container revision and digest, beta `current` and `previous`, PostgreSQL runtime health, `/healthz`, `/jobs`, and the `Career Connect` HTML title. Only resume beta routing and the timer after those checks pass. Do not change the deadline scheduler settings, provider settings or credentials.

**Rollback:** Keep the additive columns, FK, index, uploads, and committed rows. Pause reconcile, restrict beta traffic, and recreate only `app` at the verified prior beta digest; verify health and correct beta state before reopening. The old image reads retained applicant snapshots, PDFs and notification text, but does not show or capture new attribution or profile fields. If the old image updates an application, the forward image suppresses the previous author: it only attributes a transition when `attributed_at` matches `updated_at`. The next transition written by the forward image restores attribution. Old notifications are not rewritten. Leave reconcile paused until a forward release is approved; no schema down migration or volume restore is needed for image rollback.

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
- **Beta application deadlines:** The API treats postings as closed at their deadline, even before the background sweep sets `job.is_active` to false. Both the sweep and notification reads use the existing `DEADLINE_REMINDER` enum. Preflight requires nullable `job.deadline` (`timestamptz`) with a valid btree index and a nullable `notification.dedupe_key` with an immediate unique index usable by `ON CONFLICT (dedupe_key)`. The current beta schema already meets these requirements; no migration is needed. The sweep defaults to every five minutes (`JOB_DEADLINE_SWEEP_INTERVAL_SECONDS=300`); `JOB_DEADLINE_REMINDER_HOURS` defaults to 72, preserving beta's reminder window.
- **Deadline rollback:** Rolling back stops future sweeps but does not undo archives or reminders already written. Dismissal retains a read notification row to preserve the dedupe key. A pre-deadline-port reader does not hide those rows, so previously dismissed reminders can reappear as read until a compatible image is restored.
- **Local verification:** `bash deploy/check-image.sh IMAGE` uses explicitly configured SQLite; `bash deploy/check-postgres.sh IMAGE [SCHEMA_IMAGE]` uses generated credentials, mock AI, and disposable volumes. The optional locally available `SCHEMA_IMAGE` provides the published baseline's DDL while all app checks use `IMAGE`. The PostgreSQL smoke rejects deadline schema drift and proves that the Shipyard lifespan creates reminders before any notification read and persists archives as the runtime role. Never run these checks with live fixtures or configuration.
