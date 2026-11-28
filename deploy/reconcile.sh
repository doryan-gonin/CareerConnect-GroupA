#!/usr/bin/env bash
# Installed separately from releases. Never execute host scripts from the downloaded tree.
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
config=/etc/careerconnect
project=careerconnect-$app
remote=https://github.com/$repo.git
api=https://api.github.com/repos/$repo
export CAREERCONNECT_NETWORK=$project-edge NETWORK_ALIAS=$project CAREERCONNECT_PORT=$port
export CAREERCONNECT_ENV_FILE=$config/$app.env

exec 9>"$state/reconcile.lock"
flock -n 9 || exit 0

log() { printf '[%s] %s\n' "$project" "$*"; }
compose() { docker compose --project-name "$project" --file "$config/compose.yaml" "$@"; }
branch_head() { git ls-remote --exit-code "$remote" "refs/heads/$branch" | cut -f1; }
get_github() {
  curl --fail --silent --show-error --max-time 30 \
    --header 'Accept: application/vnd.github+json' "$@"
}
valid_sha() { [[ $1 =~ ^[0-9a-f]{40}$ ]]; }
read_state() { if [[ -f "$state/$1" ]]; then cat -- "$state/$1"; fi; }

sha=$(branch_head)
valid_sha "$sha" || { log 'Invalid branch head from GitHub'; exit 1; }
current=$(read_state current)
[[ "$sha" == "$current" ]] && exit 0
# Local operator can hold deployments (including after a manual rollback).
[[ -e "$state/paused" ]] && exit 0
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
if ! get_github "$api/actions/runs/$run/jobs?filter=latest&per_page=100" | jq -e '
    .jobs | any(.name == "Backend" and .conclusion == "success") and
      any(.name == "Frontend" and .conclusion == "success")' >/dev/null; then
  log "CI run $run did not report both required jobs successful"
  exit 1
fi

work=$(mktemp -d "$state/build.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
# Build the exact verified commit without mounting server configuration or secrets.
# Archive a fetched git object rather than a checkout (no working tree filters or hooks).
git init --quiet --bare "$work/git"
git --git-dir="$work/git" fetch --quiet --no-tags --depth=1 "$remote" "$sha"
mkdir "$work/source"
git --git-dir="$work/git" archive "$sha" | tar -xf - -C "$work/source"
export CAREERCONNECT_IMAGE=shipyard/$project:$sha
log "Building $sha after CI run $run"
if ! docker build --tag "$CAREERCONNECT_IMAGE" --label "org.opencontainers.image.revision=$sha" "$work/source"; then
  printf '%s\n' "$sha" >"$state/failed"
  exit 1
fi
if [[ $(branch_head) != "$sha" || -e "$state/paused" ]]; then
  log "Not activating $sha: branch moved or deployment paused during build"
  docker image rm "$CAREERCONNECT_IMAGE" >/dev/null || true
  exit 0
fi

# Validate the running app, its browser entrypoint, and API before recording release success.
if compose up --detach --no-build --pull never --wait --wait-timeout 90 &&
  curl --fail --silent --show-error --max-time 5 "http://127.0.0.1:$port/jobs" |
    grep 'id="root"' >/dev/null &&
  curl --fail --silent --show-error --max-time 5 "http://127.0.0.1:$port/openapi.json" |
    jq -e '.paths["/api/auth/login"] != null' >/dev/null; then
  old_previous=$(read_state previous)
  if valid_sha "$current"; then printf '%s\n' "$current" >"$state/previous"; fi
  printf '%s\n' "$sha" >"$state/current.new"
  mv -f "$state/current.new" "$state/current"
  rm -f "$state/failed"
  if valid_sha "$old_previous" && [[ "$old_previous" != "$current" && "$old_previous" != "$sha" ]]; then
    docker image rm "shipyard/$project:$old_previous" >/dev/null || true
  fi
  log "Deployed $sha from CI run $run"
else
  log "Release $sha did not pass health checks"
  compose logs --tail=50 app >&2 || true
  printf '%s\n' "$sha" >"$state/failed"
  if valid_sha "$current"; then
    CAREERCONNECT_IMAGE=shipyard/$project:$current compose up --detach --no-build --pull never \
      --wait --wait-timeout 90 || log "Rollback to $current also failed; inspect container logs"
  else
    compose down || true
  fi
  docker image rm "$CAREERCONNECT_IMAGE" >/dev/null || true
  exit 1
fi
