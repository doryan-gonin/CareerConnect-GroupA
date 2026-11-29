# CareerConnect on Shipyard

| Git branch | Public URL | Compose project | Local health port |
| --- | --- | --- | --- |
| `main` | `https://careerconnect.joojoo-lab.xyz` | `careerconnect-main` | `127.0.0.1:8211` |
| `MesterM/beta` | `https://careerconnect-beta.joojoo-lab.xyz` | `careerconnect-beta` | `127.0.0.1:8212` |

GitHub Actions runs `Backend` and `Frontend` on pushes and PRs. The `Release image` job builds and smoke-tests the container after both pass. On a push to either branch it publishes to `ghcr.io/doryan-gonin/careerconnect-groupa` using the built-in `GITHUB_TOKEN`; PRs and manual runs never publish or deploy. No SSH or AI secrets are needed in GitHub Actions.

Shipyard checks each branch head roughly every five minutes. It pulls the immutable image digest from the successful `Release image` job for the exact current commit, verifies the image's revision label, starts it with Docker Compose, and checks database readiness, the browser entrypoint, and the API. If those checks fail, it attempts to restore the previous digest and waits 20 minutes before retrying. Treat anyone who can push to a deployment branch as a deployer. Protect both branches with PR review and require the `Backend`, `Frontend`, and `Release image` checks before exposing them to real users. Each environment has its own edge network, JWT secret, and Docker volume (`careerconnect-main_data` or `careerconnect-beta_data`) holding resume uploads and, by default, the SQLite database. [PostgreSQL is an explicit per-environment opt-in](postgres.md). Both Shipyard deployments use live AI. GitHub CI keeps the SQLite fixtures, smoke-tests both database modes, and uses mock AI with no provider credentials.

## Install after the infrastructure PRs are reviewed

The first successful branch push creates the GHCR package (private by default). The package owner can make the package public so Shipyard can pull anonymously, or keep it private and grant a dedicated Shipyard account read access. For a private package, log into `ghcr.io` once on Shipyard as root using that account and a PAT with `read:packages` via `sudo docker login ghcr.io --username <account> --password-stdin`. Pass the token on stdin (not in the command line) and do not put it in GitHub Actions secrets. For a pre-existing package, confirm the repo has Actions write access in the package settings. The image contains source and built assets only, not deployment credentials or data.

Copy the reviewed `deploy/` files to Shipyard. Run these commands **on Shipyard**, from the reviewed repository checkout:

```bash
sudo install -d -m 0700 /etc/careerconnect
sudo install -D -m 0755 deploy/reconcile.sh /usr/local/libexec/careerconnect/reconcile.sh
sudo install -m 0644 deploy/compose.yaml /etc/careerconnect/compose.yaml
sudo install -m 0644 deploy/careerconnect@.{service,timer} /etc/systemd/system/

for env in main beta; do
  docker network inspect "careerconnect-$env-edge" >/dev/null 2>&1 ||
    docker network create "careerconnect-$env-edge"
done
sudo systemctl daemon-reload
```

Configure Shipyard's existing Caddy container to join the two external networks. Persist those attachments in its Compose config, rather than relying on `docker network connect` alone. Add the network alias `ai.joojoo-lab.xyz` for **Caddy** on each of the two networks, as on `ai-apps`. The app resolves the provider name to Caddy without attaching either app to the shared AI network, directly to CLIProxyAPI, or to the other app's network.

Before enabling the timers, provision `/etc/careerconnect/main.env` and `/etc/careerconnect/beta.env` on Shipyard, owned by root with mode `0600`. Use `openssl rand -hex 32` for each environment's JWT secret and preserve it across redeploys. Issue a separate gateway client key per environment under `api-keys` using Shipyard's existing key-management procedure. Store the keys only in the gateway config and their respective runtime files. The files should contain:

```dotenv
JWT_SECRET_KEY=<unique persistent JWT secret>
AI_MOCK_MODE=false
AI_API_BASE_URL=https://ai.joojoo-lab.xyz/v1
AI_MODEL=gpt-6-luna
AI_API_KEY=<dedicated gateway client key>
```

CareerConnect sends candidate-derived context to the AI gateway for suggestions and interview prep. Use synthetic accounts for smoke tests and confirm the project's data-processing policy before collecting real resumes. Never put keys in GitHub, the browser bundle, or shell command arguments.

Add `http://careerconnect.joojoo-lab.xyz` and `http://careerconnect-beta.joojoo-lab.xyz` to the existing Cloudflare-origin HTTP site, alongside its other hostnames. Add these handlers inside that site:

```caddyfile
import pub careerconnect careerconnect-main:8080
import pub careerconnect-beta careerconnect-beta:8080
```

Validate and reload Caddy without restarting other apps. Follow the [Cloudflare Tunnel instructions](https://developers.cloudflare.com/tunnel/get-started/#publish-an-application) to add both published application routes to the existing Shipyard tunnel, targeting `http://caddy:80` with the original Host header. The dashboard also creates proxied DNS records. Do not put cloud or app secrets in the repository.

When Caddy can reach both networks and the runtime files are ready, run `sudo systemctl enable --now careerconnect@main.timer careerconnect@beta.timer`. Verify both `https://<hostname>/healthz` and `https://<hostname>/jobs` after the first successful push run deploys. A fresh install starts on SQLite unless you explicitly enable PostgreSQL. No deployment imports existing data. Back up the database and uploads before routing real users and before a schema change. Rolling back the image does **not** roll back the database.

## Operate

```bash
# See the timer schedule, force an immediate reconciliation, and see the deployed SHA and digest.
systemctl list-timers 'careerconnect@*.timer'
sudo systemctl start careerconnect@beta.service
sudo journalctl -u careerconnect@beta.service -n 100 --no-pager
sudo jq . /var/lib/careerconnect-beta/current
```

Verify the live provider from the running containers, without printing keys or using real applicant data:

```bash
for env in main beta; do
  sudo docker exec "careerconnect-$env-app-1" python -m deploy.verify_ai
done
```

The database health check deliberately does not depend on gateway availability. To rotate a key, register its replacement in the gateway, update only that environment's runtime file, recreate that container, rerun the probe, then revoke the old key. To disable live calls, set `AI_MOCK_MODE=true` in the env file and recreate the container. On SQLite, use the Compose command below with the image digest from `current` instead of `previous`, adding `--force-recreate`. On PostgreSQL, use `shipyard_postgres up -d --no-build --pull never --force-recreate --wait --wait-timeout 90 app` from the [PostgreSQL runbook](postgres.md). Neither action removes the data volume.

For a manual rollback, pause deployments and redeploy the previous image. The following is **for SQLite only**. For an environment on PostgreSQL, use both Compose files and the same database; see [PostgreSQL operations](postgres.md). Replace `beta` with `main` and port `8212` with `8211` to roll back main:

```bash
sudo touch /var/lib/careerconnect-beta/paused
sudo systemctl stop careerconnect@beta.timer
# After any active reconciliation has finished:
image=$(sudo jq -er .image /var/lib/careerconnect-beta/previous)
sudo env CAREERCONNECT_IMAGE="$image" \
  CAREERCONNECT_NETWORK=careerconnect-beta-edge NETWORK_ALIAS=careerconnect-beta \
  CAREERCONNECT_PORT=8212 CAREERCONNECT_ENV_FILE=/etc/careerconnect/beta.env \
  docker compose -p careerconnect-beta -f /etc/careerconnect/compose.yaml \
  up -d --no-build --pull never --wait --wait-timeout 90 &&
  sudo cp /var/lib/careerconnect-beta/{previous,current}
```

Resume by removing `/var/lib/careerconnect-beta/paused` and starting its timer after fixing the branch. The current successful branch head can then deploy again. Avoid `docker compose down -v`: it deletes the volumes for the selected configuration, including uploads and database data.
