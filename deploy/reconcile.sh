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
config=${CAREERCONNECT_CONFIG_DIRECTORY:-/etc/careerconnect}
project=careerconnect-$app
remote=https://github.com/$repo.git
api=https://api.github.com/repos/$repo
registry=ghcr.io/doryan-gonin/careerconnect-groupa
export CAREERCONNECT_NETWORK=$project-edge NETWORK_ALIAS=$project CAREERCONNECT_PORT=$port
export CAREERCONNECT_ENV_FILE=$config/$app.env

exec 9>"$state/reconcile.lock"
flock -n 9 || exit 0

log() { printf '[%s] %s\n' "$project" "$*"; }
compose_files=(--file "$config/compose.yaml")
postgres=false
compose() { docker compose --project-name "$project" "${compose_files[@]}" "$@"; }
configure_database() {
  [[ -e "$config/$app.postgres.enabled" ]] || return 0
  # Refuse a missing or ambiguous URL before starting even an older image,
  # whose image defaults could otherwise silently open the old SQLite file.
  if [[ $(grep -cE '^[[:space:]]*(export[[:space:]]+)?DATABASE_URL([[:space:]]*[:=]|[[:space:]]*$)' \
    "$CAREERCONNECT_ENV_FILE" 2>/dev/null || true) != 1 ]] ||
    ! grep -Eq '^DATABASE_URL=postgresql\+psycopg://careerconnect:[0-9a-f]{64}@db:5432/careerconnect\?sslmode=disable$' "$CAREERCONNECT_ENV_FILE" 2>/dev/null; then
    log 'PostgreSQL is enabled but the app env file has no valid Shipyard DATABASE_URL'
    return 1
  fi
  postgres=true
  compose_files+=(--file "$config/compose.postgres.yaml")
  export CAREERCONNECT_POSTGRES_ENV_FILE=$config/$app.postgres.env
  export CAREERCONNECT_POSTGRES_INIT_FILE=$config/postgres-init.sh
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
sha=$(branch_head)
valid_sha "$sha" || { log 'Invalid branch head from GitHub'; exit 1; }
current=$(read_state current)
current_sha=''
current_image=''
if [[ -n "$current" ]]; then
  current_sha=$(jq -er '.commit' <<< "$current")
  current_image=$(jq -er '.image' <<< "$current")
  if ! valid_sha "$current_sha" || ! valid_image "$current_image"; then
    log 'Invalid current release state; correct it before deploying'
    exit 1
  fi
fi
[[ "$sha" == "$current_sha" ]] && exit 0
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
image=$(jq -r --arg sha "$sha" '
    [.jobs[] | select(.name == "Release image" and .head_sha == $sha and .conclusion == "success") |
      .steps[] | select(.conclusion == "success" and (.name | startswith("Shipyard image "))) |
      .name | ltrimstr("Shipyard image ")] | if length == 1 then .[] else empty end' <<< "$jobs")
if ! valid_image "$image"; then
  log "CI run $run did not publish a valid release digest"
  exit 1
fi
configure_database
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

# Validate the running app, its browser entrypoint, and API before recording release success.
if compose up --detach --no-build --pull never --wait --wait-timeout 90 &&
  curl --fail --silent --show-error --max-time 5 "http://127.0.0.1:$port/jobs" |
    grep 'id="root"' >/dev/null &&
  curl --fail --silent --show-error --max-time 5 "http://127.0.0.1:$port/openapi.json" |
    jq -e '.paths["/api/auth/login"] != null' >/dev/null; then
  old_previous=$(read_state previous | jq -r '.image // empty')
  if [[ -n "$current" ]]; then printf '%s\n' "$current" >"$state/previous"; fi
  jq -nc --arg commit "$sha" --arg image "$image" --arg run "$run" \
    '{commit: $commit, image: $image, run: $run}' >"$state/current.new"
  mv -f "$state/current.new" "$state/current"
  rm -f "$state/failed"
  if valid_image "$old_previous" && [[ "$old_previous" != "$current_image" && "$old_previous" != "$image" ]]; then
    docker image rm "$old_previous" >/dev/null || true
  fi
  log "Deployed $sha from CI run $run"
else
  log "Release $sha did not pass health checks"
  compose logs --tail=50 app >&2 || true
  printf '%s\n' "$sha" >"$state/failed"
  if [[ -n "$current_image" ]]; then
    CAREERCONNECT_IMAGE=$current_image compose up --detach --no-build --pull never \
      --wait --wait-timeout 90 || log "Rollback to $current_sha also failed; inspect container logs"
  elif [[ "$postgres" == true ]]; then
    compose stop app || true  # Leave the independently staged database running.
  else
    compose down || true
  fi
  exit 1
fi
