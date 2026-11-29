#!/usr/bin/env bash
# Installed independently of application releases. Pull only a verified CI digest.
set -euo pipefail
umask 077

app=${1:-}
case "$app" in
  main) branch=main; port=8211 ;;
  beta) branch=MesterM/beta; port=8212 ;;
  *) echo 'Usage: reconcile.sh main|beta' >&2; exit 2 ;;
esac

repo=doryan-gonin/CareerConnect-GroupA
state=${STATE_DIRECTORY:-/var/lib/careerconnect-$app}
config=${CAREERCONNECT_CONFIG_DIRECTORY:-/etc/careerconnect/postgres}/$app
release_kind='Shipyard PostgreSQL image '
project=careerconnect-$app
remote=https://github.com/$repo.git
api=https://api.github.com/repos/$repo
registry=ghcr.io/doryan-gonin/careerconnect-groupa
export CAREERCONNECT_NETWORK=$project-edge NETWORK_ALIAS=$project CAREERCONNECT_PORT=$port
export CAREERCONNECT_ENV_FILE=$config/app.env
export CAREERCONNECT_POSTGRES_ENV_FILE=$config/db.env
export CAREERCONNECT_POSTGRES_INIT_FILE=$config/postgres-init.sh

exec 9>"$state/reconcile.lock"
flock -n 9 || exit 0

log() { printf '[%s] %s\n' "$project" "$*"; }
compose() { docker compose --project-name "$project" --file "$config/compose.yaml" "$@"; }
postgres_running() {
  compose exec -T app python -c 'from backend.database import engine; assert engine.dialect.name == "postgresql"'
}
private_env() {
  [[ -f "$1" && ! -L "$1" ]] &&
    [[ $(stat -c '%u:%a' -- "$1" 2>/dev/null || stat -f '%u:%Lp' "$1") == "$EUID:600" ]]
}
validate_config() {
  if [[ ! -f "$config/compose.yaml" || ! -x "$CAREERCONNECT_POSTGRES_INIT_FILE" ]] ||
    ! private_env "$CAREERCONNECT_ENV_FILE" || ! private_env "$CAREERCONNECT_POSTGRES_ENV_FILE"; then
    log 'Missing PostgreSQL release files or env files not owned by the service user with mode 0600'
    return 1
  fi
  # Reject missing, non-Shipyard or ambiguous URLs without printing the input.
  if [[ $(grep -cE '^[[:space:]]*(export[[:space:]]+)?DATABASE_URL([[:space:]]*[:=]|[[:space:]]*$)' \
    "$CAREERCONNECT_ENV_FILE" 2>/dev/null || true) != 1 ]] ||
    ! grep -Eq '^DATABASE_URL=postgresql\+psycopg://careerconnect:[0-9a-f]{64}@db:5432/careerconnect\?sslmode=disable$' "$CAREERCONNECT_ENV_FILE"; then
    log 'The app env file has no valid Shipyard DATABASE_URL'
    return 1
  fi
  if ! awk -F= '
    FNR == NR && /^DATABASE_URL=/ { url = substr($0, 14); next }
    FNR == NR { next }
    /^POSTGRES_PASSWORD=[0-9a-f]+$/ { admin = $2; admins++; next }
    /^CAREERCONNECT_DB_PASSWORD=[0-9a-f]+$/ { app = $2; apps++; next }
    /^[[:space:]]*(#|$)/ { next }
    { invalid = 1 }
    END { exit !(!invalid && admins == 1 && apps == 1 && admin != app &&
                 length(admin) == 64 && length(app) == 64 &&
                 url == "postgresql+psycopg://careerconnect:" app "@db:5432/careerconnect?sslmode=disable") }
  ' "$CAREERCONNECT_ENV_FILE" "$CAREERCONNECT_POSTGRES_ENV_FILE"; then
    log 'The DB env file must contain distinct admin and app passwords matching the app configuration'
    return 1
  fi
}
branch_head() { git ls-remote --exit-code "$remote" "refs/heads/$branch" | cut -f1; }
get_github() {
  curl --fail --silent --show-error --max-time 30 \
    --header 'Accept: application/vnd.github+json' "$@"
}
valid_sha() { [[ $1 =~ ^[0-9a-f]{40}$ ]]; }
valid_image() { [[ $1 == "$registry"@* && ${1#*@} =~ ^sha256:[0-9a-f]{64}$ ]]; }
read_state() { if [[ -f "$state/$1" ]]; then cat -- "$state/$1"; fi; }

# Local operator can hold deployments (including after a manual rollback).
[[ -e "$state/paused" ]] && exit 0
validate_config
sha=$(branch_head)
valid_sha "$sha" || { log 'Invalid branch head from GitHub'; exit 1; }
current=$(read_state current)
current_sha=''
current_image=''
current_database=''
if [[ -n "$current" ]]; then
  current_sha=$(jq -er '.commit' <<< "$current")
  current_image=$(jq -er '.image' <<< "$current")
  current_database=$(jq -r '.database // empty' <<< "$current")
  if ! valid_sha "$current_sha" || ! valid_image "$current_image"; then
    log 'Invalid current release state; correct it before deploying'
    exit 1
  fi
fi
if [[ "$sha" == "$current_sha" && "$current_database" == postgresql ]]; then exit 0; fi
recent=$(read_state failed)
if [[ "$recent" == "$sha" ]] && find "$state/failed" -mmin -20 -print | grep -q .; then
  log "Backing off after a failed deployment of $sha"
  exit 0
fi
run=$(get_github --get "$api/actions/workflows/ci.yml/runs" \
  --data-urlencode "branch=$branch" --data-urlencode 'event=push' \
  --data-urlencode "head_sha=$sha" --data-urlencode 'per_page=5' | jq -r \
  --arg sha "$sha" --arg branch "$branch" --arg repo "$repo" '
    [.workflow_runs[] | select(.head_sha == $sha and .head_branch == $branch and
      .event == "push" and .head_repository.full_name == $repo)] | max_by(.id) |
    if .conclusion == "success" and .status == "completed" then .id else empty end')
if [[ -z "$run" ]]; then
  log "Waiting for successful push CI for $branch at $sha"
  exit 0
fi
[[ "$run" =~ ^[0-9]+$ ]]
jobs=$(get_github "$api/actions/runs/$run/jobs?filter=latest&per_page=100")
if ! jq -e '.jobs | any(.name == "Backend" and .conclusion == "success") and
    any(.name == "Frontend" and .conclusion == "success")' <<< "$jobs" >/dev/null; then
  log "CI run $run did not report both required jobs successful"
  exit 1
fi
image=$(jq -r --arg sha "$sha" --arg kind "$release_kind" '
    [.jobs[] | select(.name == "Release image" and .head_sha == $sha and .conclusion == "success") |
      .steps[] | select(.conclusion == "success" and (.name | startswith($kind))) |
      .name | ltrimstr($kind)] | if length == 1 then .[] else empty end' <<< "$jobs")
if ! valid_image "$image"; then
  log "CI run $run did not publish a valid release digest"
  exit 1
fi
export CAREERCONNECT_IMAGE=$image
log "Pulling $image for $sha from CI run $run"
if ! docker pull "$image" || [[ $(docker image inspect --format \
  '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image") != "$sha" ]]; then
  log 'Could not pull the image or its revision label did not match the branch head'
  printf '%s\n' "$sha" >"$state/failed"
  exit 1
fi
if [[ $(branch_head) != "$sha" || -e "$state/paused" ]]; then
  log "Not activating $sha: branch moved or deployment paused during the pull"
  exit 0
fi

# Verify the prepared schema with the candidate image and runtime role before
# Compose can replace the active app. This is read-only and never starts the DB.
if ! compose run --rm --no-deps --pull never -T app python -m deploy.postgres_schema validate; then
  log 'PostgreSQL schema not ready; initialize or migrate it before deploying'
  exit 1
fi

# Validate the running app, its browser entrypoint, and API before recording release success.
if compose up --detach --no-build --pull never --wait --wait-timeout 90 app &&
  postgres_running &&
  curl --fail --silent --show-error --max-time 5 "http://127.0.0.1:$port/jobs" |
    grep 'id="root"' >/dev/null &&
  curl --fail --silent --show-error --max-time 5 "http://127.0.0.1:$port/openapi.json" |
    jq -e '.paths["/api/auth/login"] != null' >/dev/null; then
  old_previous=$(read_state previous | jq -r '.image // empty')
  if [[ "$current_database" == postgresql ]]; then
    printf '%s\n' "$current" >"$state/previous"
  else
    # Pre-cutover releases live only in the operator's rollback snapshot.
    rm -f "$state/previous"
  fi
  jq -nc --arg commit "$sha" --arg image "$image" --arg run "$run" \
    '{commit: $commit, image: $image, run: $run, database: "postgresql"}' >"$state/current.new"
  mv -f "$state/current.new" "$state/current"
  rm -f "$state/failed"
  if [[ "$current_database" == postgresql ]] && valid_image "$old_previous" &&
    [[ "$old_previous" != "$current_image" && "$old_previous" != "$image" ]]; then
    docker image rm "$old_previous" >/dev/null || true
  fi
  log "Deployed $sha from CI run $run"
else
  log "Release $sha did not pass health checks"
  compose logs --tail=50 app >&2 || true
  printf '%s\n' "$sha" >"$state/failed"
  if [[ "$current_database" == postgresql ]]; then
    if ! (export CAREERCONNECT_IMAGE=$current_image
      compose up --detach --no-build --pull never --wait --wait-timeout 90 app && postgres_running); then
      log "Rollback to $current_sha also failed; inspect container logs"
    fi
  else
    log 'No prior PostgreSQL release; SQLite recovery requires an operator snapshot restore'
    # Only stop the candidate if Compose actually replaced the running app.
    container=$(compose ps --all --quiet app 2>/dev/null || true)
    candidate_id=$(docker image inspect --format '{{.Id}}' "$image" 2>/dev/null || true)
    if [[ -n "$container" && -n "$candidate_id" &&
      $(docker inspect --format '{{.Image}}' "$container" 2>/dev/null) == "$candidate_id" ]]; then
      compose stop app || true
    fi
  fi
  exit 1
fi
