# CareerConnect on Shipyard

| Git branch | Public URL | Compose project | Local health port |
| --- | --- | --- | --- |
| `main` | `https://careerconnect.joojoo-lab.xyz` | `careerconnect-main` | `127.0.0.1:8211` |
| `MesterM/beta` | `https://careerconnect-beta.joojoo-lab.xyz` | `careerconnect-beta` | `127.0.0.1:8212` |

**PostgreSQL 18 is the only supported Shipyard runtime database.** Follow the [PostgreSQL staging and cutover runbook](postgres.md) before installing or activating this release on either site. The existing SQLite service and configuration stay untouched until that environment is ready. A merge alone does not switch either site: the old reconciler cannot read the new release digest record. There is no runtime SQLite toggle or fallback.

## Release gate

GitHub Actions runs `Backend` and `Frontend` on pushes and PRs. The `Release image` job builds the image and runs two smoke tests in mock AI mode with no provider credentials. `deploy/check-image.sh` explicitly selects a disposable SQLite database for the standalone image check; `deploy/check-postgres.sh` tests the tracked Shipyard Compose file against a disposable PostgreSQL 18 cluster. Unit tests and Playwright keep their isolated SQLite fixtures. On a push to either deployment branch, CI publishes the tested image to `ghcr.io/doryan-gonin/careerconnect-groupa` using the built-in `GITHUB_TOKEN`. PRs and manual runs do not publish.

Shipyard checks each branch head roughly every five minutes. It pulls the digest from the successful `Shipyard PostgreSQL image …` step for that exact push, verifies the revision label, and validates the prepared schema with the runtime role before replacing the app. The runtime does not perform DDL. Reconcile then checks PostgreSQL, the browser entrypoint and the API. On failure it backs off for 20 minutes and can only roll back the image to a previously recorded PostgreSQL release. Require `Backend`, `Frontend` and `Release image` on both branches; treat anyone who can push to them as a deployer.

The app sends `Cache-Control: no-cache, no-store, must-revalidate` with the HTML entrypoint and SPA routes, so browsers fetch the current page after a deployment without an operator clearing a cache. If an edge proxy is explicitly configured to cache HTML, configure it to respect this header or bypass its cache for HTML.

The first successful branch push creates the GHCR package (private by default). The owner can make it public or grant a dedicated Shipyard account read access. For a private package, use `sudo docker login ghcr.io --username <account> --password-stdin` with a `read:packages` PAT. Do not put the token in command arguments or GitHub Actions secrets. The image contains source and built assets, not credentials or data.

## Edge network and routing

On a fresh install, create the external Docker network for the selected environment (`main` or `beta`):

```bash
sudo docker network inspect "careerconnect-$env-edge" >/dev/null 2>&1 ||
  sudo docker network create "careerconnect-$env-edge"
```

Persist Caddy's attachment to those edge networks in its Compose configuration. Give **Caddy** the `ai.joojoo-lab.xyz` alias on each edge network so the app can reach the local HTTPS gateway. Caddy must not join either private database network. Within the existing Cloudflare-origin HTTP site, add handlers for the enabled services:

```caddyfile
import pub careerconnect careerconnect-main:8080
import pub careerconnect-beta careerconnect-beta:8080
```

Validate and reload Caddy without restarting unrelated apps. Use the [Cloudflare Tunnel instructions](https://developers.cloudflare.com/tunnel/get-started/#publish-an-application) to add approved hostnames targeting `http://caddy:80` with the original Host header. Keep routing restricted during legacy-data validation.

## Operate

```bash
systemctl list-timers 'careerconnect@*.timer'
sudo systemctl start careerconnect@beta.service
sudo journalctl -u careerconnect@beta.service -n 100 --no-pager
sudo jq . /var/lib/careerconnect-beta/current
```

The database health check deliberately does not depend on the AI gateway. Use synthetic accounts for acceptance checks. For private legacy-data validation, keep `AI_MOCK_MODE=true` and block outbound provider traffic. Signing in does not generate recommendations. Both sites can send candidate-derived context when candidates request job suggestions or interview prep. Before enabling live AI, confirm the data-processing policy, set the environment's dedicated gateway key and provider settings in `app.env`, then recreate the app with the [PostgreSQL runbook](postgres.md). Probe only an approved live provider with `sudo docker exec careerconnect-beta-app-1 python -m deploy.verify_ai`. Keep credentials out of logs, arguments, and Git.

The project volume `careerconnect-$env_data` holds uploads. Keep it mounted after cutover; it can also contain the old SQLite file, but the release cannot open that file as its database. Back up the PostgreSQL volume and uploads before schema changes. Image rollback does **not** roll back the database. Never use `docker compose down -v` on Shipyard.
