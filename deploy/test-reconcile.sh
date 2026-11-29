#!/usr/bin/env bash
# Exercise the Shipyard gate without contacting GitHub, GHCR, or a real Docker daemon.
set -euo pipefail
umask 077
script=$(cd -- "$(dirname -- "$0")" && pwd)/reconcile.sh
sandbox=$(mktemp -d)
trap 'rm -rf -- "$sandbox"' EXIT
mkdir -p "$sandbox/bin" "$sandbox/config/"{main,beta}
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
    record='Shipyard PostgreSQL image '
    [[ $SCENARIO != legacy-digest ]] || record='Shipyard image '
    jq -nc --arg sha "$TEST_SHA" --arg image "$image" --arg record "$record" '{jobs:[
      {name:"Backend",conclusion:"success"},
      {name:"Frontend",conclusion:"success"},
      {name:"Release image",head_sha:$sha,conclusion:"success",steps:[{name:($record + $image),conclusion:"success"}]}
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
    case "$*" in
      *'{{.Id}}'*) echo sha256:candidate ;;
      *) if [[ $SCENARIO == revision-mismatch ]]; then echo "$OLD_SHA"; else echo "$TEST_SHA"; fi ;;
    esac ;;
  'inspect --format')
    if [[ $SCENARIO == legacy-preserved-unhealthy ]]; then echo sha256:legacy; else echo sha256:candidate; fi ;;
  compose\ *)
    [[ $* != *'ps --all --quiet app' ]] || echo candidate-container
    if [[ $SCENARIO == schema-missing && $* == *'postgres_schema validate'* ]]; then exit 1; fi
    if [[ $SCENARIO == wrong-engine && $* == *'exec -T app'* ]]; then exit 1; fi ;;
  pull\ *) ;;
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
  case "$SCENARIO" in
    first-unhealthy|legacy-preserved-unhealthy|same-sha-legacy)
      local commit=$OLD_SHA
      [[ $SCENARIO != same-sha-legacy ]] || commit=$TEST_SHA
      jq -nc --arg commit "$commit" --arg image "$OLD_IMAGE" '{commit:$commit,image:$image}' > "$STATE_DIRECTORY/current" ;;
    postgres-unhealthy)
      jq -nc --arg commit "$OLD_SHA" --arg image "$OLD_IMAGE" '{commit:$commit,image:$image,database:"postgresql"}' > "$STATE_DIRECTORY/current" ;;
    already-current)
      jq -nc --arg commit "$TEST_SHA" --arg image "$TEST_IMAGE" '{commit:$commit,image:$image,database:"postgresql"}' > "$STATE_DIRECTORY/current" ;;
  esac
  bash "$script" "$app"
}

config=$CAREERCONNECT_CONFIG_DIRECTORY
for env in main beta; do
  app_password=$(openssl rand -hex 32)
  printf 'DATABASE_URL=postgresql+psycopg://careerconnect:%s@db:5432/careerconnect?sslmode=disable\n' "$app_password" >"$config/$env/app.env"
  printf 'POSTGRES_PASSWORD=%s\nCAREERCONNECT_DB_PASSWORD=%s\n' "$(openssl rand -hex 32)" "$app_password" >"$config/$env/db.env"
  touch "$config/$env/compose.yaml" "$config/$env/postgres-init.sh"
  chmod 700 "$config/$env/postgres-init.sh"
done
unset app_password

for scenario in pr failed-ci wrong-sha; do
  run "$scenario"
  [[ ! -s "$DOCKER_LOG" && ! -e "$STATE_DIRECTORY/current" ]]
done
for scenario in invalid-digest legacy-digest; do
  if run "$scenario"; then exit 1; fi
  [[ ! -s "$DOCKER_LOG" && ! -e "$STATE_DIRECTORY/current" ]]
done
if run revision-mismatch; then exit 1; fi
if grep -qF 'compose ' "$DOCKER_LOG"; then exit 1; fi

mv "$config/beta/app.env" "$sandbox/valid-app.env"
if run missing-config beta; then exit 1; fi
[[ ! -s "$DOCKER_LOG" ]]
invalid_url='postgresql+psycopg://do-not-print-this@test.invalid/example'
printf 'DATABASE_URL=%s\n' "$invalid_url" >"$config/beta/app.env"
if run invalid-config beta >"$sandbox/reconcile-output" 2>&1; then exit 1; fi
[[ ! -s "$DOCKER_LOG" ]]
grep -qF 'no valid Shipyard DATABASE_URL' "$sandbox/reconcile-output"
if grep -qF "$invalid_url" "$sandbox/reconcile-output"; then exit 1; fi
printf 'DATABASE_URL=sqlite:////data/careerconnect.db\n' >"$config/beta/app.env"
if run sqlite-config beta; then exit 1; fi
[[ ! -s "$DOCKER_LOG" ]]
mv "$sandbox/valid-app.env" "$config/beta/app.env"
chmod 644 "$config/beta/app.env"
if run public-config beta; then exit 1; fi
[[ ! -s "$DOCKER_LOG" ]]
chmod 600 "$config/beta/app.env"
cp "$config/main/db.env" "$sandbox/a-db.env"
mv "$config/beta/db.env" "$sandbox/b-db.env"
mv "$sandbox/a-db.env" "$config/beta/db.env"
if run mismatched-db-config beta; then exit 1; fi
[[ ! -s "$DOCKER_LOG" ]]
mv "$sandbox/b-db.env" "$config/beta/db.env"

run healthy-main main
grep -F -- "--file $config/main/compose.yaml up " "$DOCKER_LOG" >/dev/null
run same-sha-legacy beta
grep -F -- "--file $config/beta/compose.yaml up " "$DOCKER_LOG" >/dev/null
grep -F "app_env=$config/beta/app.env db_env=$config/beta/db.env init=$config/beta/postgres-init.sh" "$DOCKER_LOG" >/dev/null
jq -e --arg image "$TEST_IMAGE" --arg commit "$TEST_SHA" \
  '.commit == $commit and .image == $image and .run == "42" and .database == "postgresql"' "$STATE_DIRECTORY/current" >/dev/null
[[ ! -e "$STATE_DIRECTORY/previous" ]]
run already-current beta
[[ ! -s "$DOCKER_LOG" ]]
if run schema-missing beta; then exit 1; fi
if grep -qF ' up ' "$DOCKER_LOG"; then exit 1; fi
[[ ! -e "$STATE_DIRECTORY/current" ]]

if run postgres-unhealthy beta; then exit 1; fi
grep -F "$OLD_IMAGE compose --project-name careerconnect-beta --file $config/beta/compose.yaml up " "$DOCKER_LOG" >/dev/null
jq -e --arg image "$OLD_IMAGE" '.image == $image and .database == "postgresql"' "$STATE_DIRECTORY/current" >/dev/null
if run first-unhealthy beta; then exit 1; fi
grep -F 'stop app' "$DOCKER_LOG" >/dev/null
if grep -qF "$OLD_IMAGE compose " "$DOCKER_LOG" || grep -qF ' down' "$DOCKER_LOG"; then exit 1; fi
if run legacy-preserved-unhealthy beta; then exit 1; fi
if grep -qF 'stop app' "$DOCKER_LOG"; then exit 1; fi
if run wrong-engine beta; then exit 1; fi
[[ ! -e "$STATE_DIRECTORY/current" ]]
printf 'Shipyard gate tests passed (PostgreSQL-only config and digest, image label, rollback, success).\n'
