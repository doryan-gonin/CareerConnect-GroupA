#!/usr/bin/env bash
# Run the release image with mock AI, no external credentials, and disposable data.
set -euo pipefail
image=${1:?Usage: check-image.sh IMAGE}
container=$(docker run --detach --rm --publish 127.0.0.1::8080 --read-only \
  --tmpfs /data:rw,noexec,nosuid,nodev,uid=10001,gid=10001,mode=0700,size=16m \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=16m --cap-drop ALL --security-opt no-new-privileges \
  --env JWT_SECRET_KEY=ci-only-image-smoke-key-not-for-production \
  --env AI_MOCK_MODE=true "$image")
trap 'docker rm -f "$container" >/dev/null' EXIT
port=$(docker port "$container" 8080/tcp | cut -d: -f2)
base_url=http://127.0.0.1:$port
if ! curl --fail --silent --show-error --retry 20 --retry-connrefused \
  --retry-max-time 30 --max-time 3 "$base_url/healthz" | jq -e '.status == "ok"' >/dev/null; then
  docker logs "$container" >&2
  exit 1
fi
curl --fail --silent --show-error --max-time 5 "$base_url/jobs" | grep 'id="root"' >/dev/null
curl --fail --silent --show-error --max-time 5 "$base_url/openapi.json" |
  jq -e '.paths["/api/auth/login"] != null' >/dev/null
printf 'Image passed readiness, SPA, and API checks.\n'
