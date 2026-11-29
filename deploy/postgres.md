# PostgreSQL cutover on Shipyard

Cut over **one environment at a time**. The tracked `compose.yaml` and new reconciler require PostgreSQL; they never activate SQLite. Do not overwrite the installed legacy `compose.yaml`, env files or reconciler while either environment still uses them. No release copies data. PostgreSQL startup creates missing tables, not missing columns or enum labels. Rehearse a separately reviewed, authorized restore for the exact branch schema, map native enum labels, and reset sequences after explicit-ID inserts. Keep `/data` mounted for resumes.

| Environment | New config directory | PostgreSQL volume | App port |
| --- | --- | --- | --- |
| `main` | `/etc/careerconnect/postgres/main` | `careerconnect-main_postgres` | 8211 |
| `beta` | `/etc/careerconnect/postgres/beta` | `careerconnect-beta_postgres` | 8212 |

Each DB uses its project's internal `database` network, no published port, and a separate role and passwords. The app connects as `careerconnect`, which owns its database but cannot create roles or databases and is not a superuser. PostgreSQL 18 uses `/var/lib/postgresql/18/docker` inside its persistent `/var/lib/postgresql` mount.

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

The DB can be staged and restarted independently while the legacy app continues serving; do not use `--remove-orphans`. Verify the installed init script matches the reviewed file, both env files are root-owned `0600`, the new config directory is root-owned `0700`, and container mount metadata shows the named volume and read-only init script. Do not print env files, raw `compose config`, or container environments. Verify the restore privately with aggregate/non-destructive checks before any traffic switch.

## 2. Activate the verified PostgreSQL release

1. Confirm the target branch's **current push CI** passed `Backend`, `Frontend` and `Release image`, and exposes exactly one `Shipyard PostgreSQL image …` digest. Smoke-test that exact digest in a disposable project (not the target Compose project), preferably on the target platform. The CI built image was tested before publishing; a PR run never publishes a release digest.
2. Restrict routing, quiesce app traffic and writes, and stop **only the selected environment's** timer. Wait for any reconcile to finish. Save a protected, root-only pre-cutover snapshot of the legacy Compose, env file, reconciler, effective systemd unit/overrides, release state and exact image digest, and consistent SQLite and upload backups. Make sure the old image can still be pulled by digest or retain a protected copy of the image. Retain these securely for the agreed rollback window; preserve the legacy files on disk for the other environment. Never place a backup or credentials in Git.
3. Install the reviewed service as an **instance-specific unit**, not as a replacement for the shared template. This replaces the selected instance's executable while leaving the other environment untouched. Confirm there are no unmanaged drop-ins overriding `ExecStart`. If `/var/lib/$project` contains a `paused` marker, resolve the reason before resuming.

   ```bash
   install -m 0644 deploy/careerconnect@.service "/etc/systemd/system/careerconnect@$env.service"
   systemctl daemon-reload
   systemctl show "careerconnect@$env.service" -p ExecStart
   systemctl start "careerconnect@$env.service"
   ```

   The new reconciler requires the staged files, verifies the push digest/revision, activates `app` against `db`, checks the running engine and the public app endpoints on loopback, and records `database: "postgresql"` in `current`. A pre-cutover `current` record does not prevent activation, even if its commit matches. The old reconciler ignores the new digest record and cannot switch either app on merge alone. On a fresh install, install and enable the tracked `careerconnect@.timer` template only for the selected instance.
4. Verify `current` has the expected commit, digest and PostgreSQL marker. Set `image` from the verified `current` record before using `shipyard_postgres` on the app. Check `/healthz` and `/jobs` and confirm the backend's database and UTC session without printing the URL:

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

## 3. Recovery and settings changes

- **PostgreSQL image rollback:** Stop the selected timer and wait for reconcile. Restore a compatible digest from `previous` only if that state contains `database: "postgresql"`. Run `shipyard_postgres up -d --no-build --pull never --wait --wait-timeout 90 app`, verify health, and update `current` to the restored release state. Do not restore or delete either volume just to roll back the image. The same command with the verified current digest and `--force-recreate` applies app settings changes.
- **Emergency SQLite recovery (operator-only):** Keep routing restricted and the timer stopped. Preserve PostgreSQL and reconcile any writes since cutover before returning to stale SQLite data. Recover the exact pre-cutover SQLite/upload state, digest, env file and Compose configuration **from the protected snapshot**. Run that snapshot's Compose manually with the same project name; do not remove orphans or volumes. Restore the selected environment's release state and legacy service binding from the snapshot without replacing files used by the other environment. Record and verify recovery before reopening traffic. Keep automation stopped until the environment is ready for a verified PostgreSQL release again. Do not add a marker, fallback URL, or alternate Compose file to the PostgreSQL release.
- **Redaction:** Keep credentials out of shell history, process arguments, logs, Git, and support bundles. Docker socket/root access can read injected secrets. Only inspect specific safe fields. Never run `down -v` or `--remove-orphans` to switch databases.
- **Local verification:** `bash deploy/check-image.sh IMAGE` uses explicitly configured SQLite; `bash deploy/check-postgres.sh IMAGE` uses generated credentials, mock AI, and disposable volumes. They must not be run with live fixtures or config.
