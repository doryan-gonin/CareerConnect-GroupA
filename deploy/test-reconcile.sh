#!/usr/bin/env bash
# Exercise the Shipyard gate without contacting GitHub, GHCR, or a real Docker daemon.
set -euo pipefail
script=$(cd -- "$(dirname -- "$0")" && pwd)/reconcile.sh
sandbox=$(mktemp -d)
trap 'rm -rf -- "$sandbox"' EXIT
mkdir -p "$sandbox/bin" "$sandbox/config"
export PATH=$sandbox/bin:$PATH DOCKER_LOG=$sandbox/docker.log
export CAREERCONNECT_CONFIG_DIRECTORY=$sandbox/config
export TEST_SHA=1234567890abcdef1234567890abcdef12345678
export OLD_SHA=abcdef1234567890abcdef1234567890abcdef12
registry=ghcr.io/doryan-gonin/careerconnect-groupa
TEST_IMAGE=$registry@sha256:$(printf 'a%.0s' {1..64})
OLD_IMAGE=$registry@sha256:$(printf 'b%.0s' {1..64})
export TEST_IMAGE OLD_IMAGE

cat > "$sandbox/bin/git" <<'MOCK'
#!/usr/bin/env bash
[[ $1 == ls-remote ]] || exit 9
printf '%s\t%s\n' "$TEST_SHA" "$4"
MOCK
cat > "$sandbox/bin/curl" <<'MOCK'
#!/usr/bin/env bash
case "$*" in
  *'/actions/workflows/ci.yml/runs'*)
    conclusion=success
    event=push
    branch=$TEST_BRANCH
    sha=$TEST_SHA
    case "$SCENARIO" in
      pr) event=pull_request ;;
      failed-ci) conclusion=failure ;;
      wrong-sha) sha=$OLD_SHA ;;
    esac
    jq -nc --arg sha "$sha" --arg conclusion "$conclusion" --arg event "$event" --arg branch "$branch" \
      '{workflow_runs:[{id:42,head_sha:$sha,head_branch:$branch,head_repository:{full_name:"doryan-gonin/CareerConnect-GroupA"},status:"completed",conclusion:$conclusion,event:$event}]}' ;;
  *'/actions/runs/42/jobs'*)
    image=$TEST_IMAGE
    [[ $SCENARIO != invalid-digest ]] || image=ghcr.io/different/image:latest
    jq -nc --arg sha "$TEST_SHA" --arg image "$image" '{jobs:[
      {name:"Backend",conclusion:"success"},
      {name:"Frontend",conclusion:"success"},
      {name:"Release image",head_sha:$sha,conclusion:"success",steps:[{name:("Shipyard image " + $image),conclusion:"success"}]}
    ]}' ;;
  *'/jobs')
    [[ $SCENARIO != *unhealthy* ]] || exit 22
    echo '<div id="root"></div>' ;;
  *'/openapi.json') echo '{"paths":{"/api/auth/login":{}}}' ;;
  *) exit 9 ;;
esac
MOCK
cat > "$sandbox/bin/docker" <<'MOCK'
#!/usr/bin/env bash
printf '%s %s\n' "${CAREERCONNECT_IMAGE:-}" "$*" >> "$DOCKER_LOG"
if [[ $1 == compose ]]; then
  printf 'app_env=%s db_env=%s init=%s\n' "$CAREERCONNECT_ENV_FILE" \
    "${CAREERCONNECT_POSTGRES_ENV_FILE:-}" "${CAREERCONNECT_POSTGRES_INIT_FILE:-}" >> "$DOCKER_LOG"
fi
case "$1 $2" in
  'image inspect')
    if [[ $SCENARIO == revision-mismatch ]]; then echo "$OLD_SHA"; else echo "$TEST_SHA"; fi ;;
  pull\ *|compose\ *) ;;
  *) exit 9 ;;
esac
MOCK
chmod +x "$sandbox/bin/"*

run() {
  export SCENARIO=$1 STATE_DIRECTORY=$sandbox/$1
  mkdir "$STATE_DIRECTORY"
  : > "$DOCKER_LOG"
  local app=${2:-main}
  export TEST_BRANCH=main
  if [[ $app == beta ]]; then TEST_BRANCH=MesterM/beta; fi
  if [[ $SCENARIO == unhealthy || $SCENARIO == postgres-unhealthy ]]; then
    jq -nc --arg commit "$OLD_SHA" --arg image "$OLD_IMAGE" '{commit:$commit,image:$image}' > "$STATE_DIRECTORY/current"
  fi
  bash "$script" "$app"
}

for scenario in pr failed-ci wrong-sha; do
  run "$scenario"
  [[ ! -s "$DOCKER_LOG" && ! -e "$STATE_DIRECTORY/current" ]]
done
if run invalid-digest; then exit 1; fi
[[ ! -s "$DOCKER_LOG" && ! -e "$STATE_DIRECTORY/current" ]]
if run revision-mismatch; then exit 1; fi
if grep -F 'compose ' "$DOCKER_LOG"; then exit 1; fi
if run unhealthy; then exit 1; fi
grep -F "$OLD_IMAGE compose " "$DOCKER_LOG" >/dev/null
jq -e --arg image "$OLD_IMAGE" '.image == $image' "$STATE_DIRECTORY/current" >/dev/null
run healthy
jq -e --arg image "$TEST_IMAGE" --arg commit "$TEST_SHA" \
  '.commit == $commit and .image == $image and .run == "42"' "$STATE_DIRECTORY/current" >/dev/null
if grep -qF compose.postgres.yaml "$DOCKER_LOG"; then exit 1; fi

# Only beta opted in, and an invalid URL must neither reach Docker nor be printed.
config=$CAREERCONNECT_CONFIG_DIRECTORY
touch "$config/beta.postgres.enabled"
invalid_url='postgresql+psycopg://do-not-print-this@test.invalid/example'
printf 'DATABASE_URL=%s\n' "$invalid_url" >"$config/beta.env"
if run postgres-invalid beta >"$sandbox/reconcile-output" 2>&1; then exit 1; fi
[[ ! -s "$DOCKER_LOG" ]]
grep -qF 'no valid Shipyard DATABASE_URL' "$sandbox/reconcile-output"
if grep -qF "$invalid_url" "$sandbox/reconcile-output"; then exit 1; fi

valid_url_line=$(printf 'DATABASE_URL=postgresql+psycopg://careerconnect:%064d@db:5432/careerconnect?sslmode=disable' 0)
printf '%s\n' "$valid_url_line" 'export DATABASE_URL = sqlite:///' >"$config/beta.env"
if run postgres-duplicate beta >"$sandbox/reconcile-output" 2>&1; then exit 1; fi
[[ ! -s "$DOCKER_LOG" ]]
printf '%s\n' "$valid_url_line" >"$config/beta.env"
run main-with-beta-opted-in
if grep -qF compose.postgres.yaml "$DOCKER_LOG"; then exit 1; fi
run postgres-healthy beta
grep -F -- "--file $config/compose.postgres.yaml up " "$DOCKER_LOG" >/dev/null
grep -F -- "app_env=$config/beta.env db_env=$config/beta.postgres.env init=$config/postgres-init.sh" "$DOCKER_LOG" >/dev/null
if run postgres-unhealthy beta; then exit 1; fi
grep -F "$OLD_IMAGE compose --project-name careerconnect-beta --file $config/compose.yaml --file $config/compose.postgres.yaml up " "$DOCKER_LOG" >/dev/null
jq -e --arg image "$OLD_IMAGE" '.image == $image' "$STATE_DIRECTORY/current" >/dev/null
if run postgres-first-unhealthy beta; then exit 1; fi
grep -F 'stop app' "$DOCKER_LOG" >/dev/null
if grep -qF ' down' "$DOCKER_LOG"; then exit 1; fi
printf 'Shipyard gate tests passed (selection, digest, image label, opt-in, rollback, success).\n'
