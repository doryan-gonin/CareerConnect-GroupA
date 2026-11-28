# CareerConnect on Shipyard

| Git branch | Public URL | Compose project | Local health port |
| --- | --- | --- | --- |
| `main` | `https://careerconnect.joojoo-lab.xyz` | `careerconnect-main` | `127.0.0.1:8211` |
| `MesterM/beta` | `https://careerconnect-beta.joojoo-lab.xyz` | `careerconnect-beta` | `127.0.0.1:8212` |

GitHub Actions runs `Backend` and `Frontend` on pushes and PRs. Shipyard's two timers check the branch heads every five minutes. Only the **current branch head** with a successful **push** run of `ci.yml` and both jobs successful can deploy. PR and manually dispatched runs never deploy. The host needs outbound access to GitHub and container image registries; GitHub gets no server credentials. Treat anyone who can push to a deployment branch as a deployer. Protect both branches with PR review and the `Backend` and `Frontend` required checks before exposing them to real users.

The host builds the verified SHA, starts it with Docker Compose, then checks database readiness, the browser entrypoint, and the API. If those checks fail, it attempts to restore the previous image and waits 20 minutes before retrying that SHA. Each environment has its own network, JWT secret, and Docker volume (`careerconnect-main_data` or `careerconnect-beta_data`) holding the SQLite database and resume uploads. AI starts in mock mode; turn it off only when a provider and its data-sharing policy have been approved.

## Install after the infrastructure PRs are reviewed

Copy the reviewed `deploy/` files to Shipyard. Run these commands **on Shipyard**, from the reviewed repository checkout:

```bash
sudo install -d -m 0700 /etc/careerconnect
sudo install -D -m 0755 deploy/reconcile.sh /usr/local/libexec/careerconnect/reconcile.sh
sudo install -m 0644 deploy/compose.yaml /etc/careerconnect/compose.yaml
sudo install -m 0644 deploy/careerconnect@.{service,timer} /etc/systemd/system/

for env in main beta; do
  # Create once. Do not regenerate JWT secrets during upgrades.
  sudo sh -c 'set -eu; umask 077; f=/etc/careerconnect/$1.env
    if [ ! -e "$f" ]; then
      secret=$(openssl rand -hex 32)
      printf "JWT_SECRET_KEY=%s\nAI_MOCK_MODE=true\n" "$secret" >"$f"
    fi' sh "$env"
  docker network inspect "careerconnect-$env-edge" >/dev/null 2>&1 ||
    docker network create "careerconnect-$env-edge"
done
sudo systemctl daemon-reload
sudo systemctl enable --now careerconnect@main.timer careerconnect@beta.timer
```

Configure Shipyard's existing Caddy container to join the two external networks. Persist those attachments in its Compose config, rather than relying on `docker network connect` alone. Add `http://careerconnect.joojoo-lab.xyz` and `http://careerconnect-beta.joojoo-lab.xyz` to the existing Cloudflare-origin HTTP site, alongside its other hostnames. Add these handlers inside that site:

```caddyfile
import pub careerconnect careerconnect-main:8080
import pub careerconnect-beta careerconnect-beta:8080
```

Validate and reload Caddy without restarting other apps. Follow the [Cloudflare Tunnel instructions](https://developers.cloudflare.com/tunnel/get-started/#publish-an-application) to add both published application routes to the existing Shipyard tunnel, targeting `http://caddy:80` with the original Host header. The dashboard also creates proxied DNS records. Do not put cloud or app secrets in the repository.

Verify both `https://<hostname>/healthz` and `https://<hostname>/jobs` after the first successful push run deploys. The two hosts are fresh installs; no existing app data is imported. Back up each volume before routing real users and before a schema change. Rolling back the image does **not** roll back the database.

## Operate

```bash
# See the timer schedule, force an immediate reconciliation, and see the deployed SHA.
systemctl list-timers 'careerconnect@*.timer'
sudo systemctl start careerconnect@beta.service
sudo journalctl -u careerconnect@beta.service -n 100 --no-pager
sudo cat /var/lib/careerconnect-beta/current
```

For a manual rollback, pause deployments and redeploy the previous image. Replace `beta` with `main` and port `8212` with `8211` to roll back main:

```bash
sudo touch /var/lib/careerconnect-beta/paused
sudo systemctl stop careerconnect@beta.timer
# After any active reconciliation has finished:
sha=$(sudo cat /var/lib/careerconnect-beta/previous)
sudo env CAREERCONNECT_IMAGE="shipyard/careerconnect-beta:$sha" \
  CAREERCONNECT_NETWORK=careerconnect-beta-edge NETWORK_ALIAS=careerconnect-beta \
  CAREERCONNECT_PORT=8212 CAREERCONNECT_ENV_FILE=/etc/careerconnect/beta.env \
  docker compose -p careerconnect-beta -f /etc/careerconnect/compose.yaml \
  up -d --no-build --pull never --wait --wait-timeout 90
printf '%s\n' "$sha" | sudo tee /var/lib/careerconnect-beta/current >/dev/null
```

Resume by removing `/var/lib/careerconnect-beta/paused` and starting its timer after fixing the branch. The current successful branch head can then deploy again. Avoid `docker compose down -v`: it deletes the database and uploads.
