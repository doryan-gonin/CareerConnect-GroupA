# PostgreSQL on Shipyard

PostgreSQL 18 is an opt-in database for either environment. Do not treat this procedure as a SQLite migration: the new cluster starts empty, `create_all()` creates missing tables (not missing columns or enum labels), and the app does not copy rows or files. Use a separately reviewed and rehearsed import if you need existing data. Keep `/data` mounted in either mode for resumes. Back up both the database and uploads before switching or changing schemas.

| Environment | App env file | DB env file | Opt-in marker | PostgreSQL volume |
| --- | --- | --- | --- | --- |
| `main` | `main.env` | `main.postgres.env` | `main.postgres.enabled` | `careerconnect-main_postgres` |
| `beta` | `beta.env` | `beta.postgres.env` | `beta.postgres.enabled` | `careerconnect-beta_postgres` |

All files above are under `/etc/careerconnect` (root-owned, `0700`). Each project has its own internal `database` network. Neither DB has a published port, an edge-network attachment, nor a connection to the other environment. Each app connects as `careerconnect`, which owns its own database but cannot create roles or databases and is not a PostgreSQL superuser.

## Stage the database without switching the app

1. Confirm the new SQLite release is healthy before planning the switch. Install the reviewed `reconcile.sh` and base Compose file using the [normal install paths](README.md#install-after-the-infrastructure-prs-are-reviewed). Use Docker Compose 2.24.4 or newer for `!reset` support. Also install:

   ```bash
   sudo install -m 0644 deploy/compose.postgres.yaml /etc/careerconnect/compose.postgres.yaml
   sudo install -m 0755 deploy/postgres-init.sh /etc/careerconnect/postgres-init.sh
   ```

2. In a root shell on Shipyard, set `env=beta` (or `env=main`) and run the following once. It writes two independent 32-byte random passwords to a new root-only file without printing them. Do not enable tracing. Repeat separately for the other environment; never reuse passwords between them.

   ```bash
   set +x
   set -e
   umask 077
   set -o noclobber
   {
     printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)"
     printf 'CAREERCONNECT_DB_PASSWORD=%s\n' "$(openssl rand -hex 32)"
   } >"/etc/careerconnect/$env.postgres.env"
   set +o noclobber
   ```

3. Define this helper in the same root shell. It resolves the installed files and current immutable image for only the selected environment:

   ```bash
   shipyard_postgres() (
     set -e
     case "$env" in main) port=8211 ;; beta) port=8212 ;; *) exit 2 ;; esac
     project=careerconnect-$env
     config=/etc/careerconnect
     image=$(jq -er .image "/var/lib/$project/${release:-current}")
     export CAREERCONNECT_IMAGE=$image CAREERCONNECT_PORT=$port
     export CAREERCONNECT_NETWORK=$project-edge NETWORK_ALIAS=$project
     export CAREERCONNECT_ENV_FILE=$config/$env.env
     export CAREERCONNECT_POSTGRES_ENV_FILE=$config/$env.postgres.env
     export CAREERCONNECT_POSTGRES_INIT_FILE=$config/postgres-init.sh
     docker compose -p "$project" -f "$config/compose.yaml" \
       -f "$config/compose.postgres.yaml" "$@"
   )
   shipyard_postgres config --quiet
   shipyard_postgres pull db
   shipyard_postgres up -d --no-deps --no-build --pull never --wait --wait-timeout 90 db
   ```

   This does not replace the app or enable the overlay in reconcile. PostgreSQL 18 mounts `/var/lib/postgresql`; its default data directory is `/var/lib/postgresql/18/docker`. The official image only runs the init script and sets passwords on a fresh data volume. Changing the env file does **not** rotate an existing role; coordinate a database-side password change with the app/env update. Never delete or reinitialize a volume to retry unless it is confirmed disposable. PostgreSQL major upgrades require a separate data upgrade plan.

## Switch and verify one environment at a time

1. Pause deployments for the selected environment (`touch /var/lib/careerconnect-$env/paused`, stop its timer, and wait for any reconcile to finish). Quiesce app traffic and writes as directed by the restore runbook. Back up the old SQLite data and uploads and confirm the destination schema/data are ready for the current image. Release setup does not provide the import.
2. Preserve the other settings in `/etc/careerconnect/$env.env`. Ensure it is root-owned `0600` and contains exactly one `DATABASE_URL` entry. The URL format is `postgresql+psycopg://careerconnect:<64-hex-app-password>@db:5432/careerconnect?sslmode=disable`. The app password is `CAREERCONNECT_DB_PASSWORD`, **not** the admin password. Remove any old `DATABASE_URL` line using a root-only editor with swap/backups disabled, then append without putting the URL or password into command arguments or output:

   ```bash
   set +x
   umask 077
   awk -F= '/^CAREERCONNECT_DB_PASSWORD=[0-9a-f]+$/ {
     printf "DATABASE_URL=postgresql+psycopg://careerconnect:%s@db:5432/careerconnect?sslmode=disable\n", $2
   }' "/etc/careerconnect/$env.postgres.env" >>"/etc/careerconnect/$env.env"
   ```

   `sslmode=disable` is only for this private bridge: the stock PostgreSQL container has no TLS endpoint. The app defaults to `sslmode=require` for PostgreSQL URLs without an explicit mode. The Shipyard database runs in UTC so SQLModel's existing timezone-naive columns stay consistent with SQLite's UTC convention. Verify the schema for the specific branch; main and beta are independent. An import must also map any native PostgreSQL enum labels and reset ID sequences after inserting explicit IDs.
3. Create the marker and switch the app using the current verified image:

   ```bash
   install -m 0600 /dev/null "/etc/careerconnect/$env.postgres.enabled"
   shipyard_postgres up -d --no-build --pull never --force-recreate --wait --wait-timeout 90 app
   ```

   Check `/healthz`, `/jobs`, and non-destructive authenticated checks for the chosen environment. Confirm the process is using PostgreSQL without exposing the URL:

   ```bash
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

4. Resume routing and remove the pause/start the environment's timer only after verification. Reconcile reads the marker for future updates and rollbacks, so keep both Compose files and the marker installed. It intentionally does not apply config changes to an already recorded image digest; use the manual `up` above for the initial switch and settings changes.

## Roll back or operate

- **Image only:** Pause as above. Run `release=previous shipyard_postgres up -d --no-build --pull never --wait --wait-timeout 90 app` using a digest verified compatible with the PostgreSQL schema. Keep the marker, URL and volume. Verify health before making `previous` the `current` release state per the [normal rollback procedure](README.md#operate). Automatic image rollback also uses both Compose files and does not restore data.
- **Database switch:** Do not simply remove the marker if PostgreSQL has accepted writes; the old SQLite file will be stale. Stop writes, coordinate a separately reviewed restoration or data reconciliation, and only then restore the SQLite app settings and redeploy with base Compose. Keep the PostgreSQL volume and backup for recovery. Do not use `down -v` or `--remove-orphans` when switching.
- **Redaction:** Do not print the env files, run `docker compose config` without `--quiet`, use `docker inspect` to print container environments, or paste trace output. Docker socket/root access grants access to secrets. Keep credentials out of shell arguments, logs and Git.
- **Local verification:** `bash deploy/check-postgres.sh IMAGE` exercises this overlay with a disposable Compose project, generated credentials and mock AI; it verifies application writes survive replacing the PostgreSQL 18 container. It uses no live configuration or fixtures. CI also retains the existing SQLite release smoke and test suites.
