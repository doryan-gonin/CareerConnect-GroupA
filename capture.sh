#!/usr/bin/env bash
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq x11-apps
# No host networking or account access. Everything below uses the container's loopback.
export VITE_API_BASE_URL=http://127.0.0.1:28659
PORT=28659 /app/.venv/bin/python /capture/before/src/frontend/e2e/serve_backend.py >/capture/api.log 2>&1 &
api=$!
workers=()
cleanup() { kill "$api" "${workers[@]}" 2>/dev/null || true; wait || true; }
trap cleanup EXIT
for stage in before after; do
  ln -sfn /app/src/frontend/node_modules "/capture/$stage/src/frontend/node_modules"
  if [[ $stage == before ]]; then port=28660; else port=28661; fi
  (cd "/capture/$stage/src/frontend"; /app/src/frontend/node_modules/.bin/vp build; exec /app/src/frontend/node_modules/.bin/vp preview --host 127.0.0.1 --port "$port" --strictPort) >"/capture/$stage.log" 2>&1 &
  workers+=("$!")
done
for port in 28659 28660 28661; do
  for ((attempt = 0; attempt < 80; attempt++)); do
    if curl -fs -o /dev/null "http://127.0.0.1:$port"; then break; fi
    if ((attempt == 79)); then tail -n 30 /capture/{api,before,after}.log; exit 1; fi
    sleep .25
  done
done
rm -f /capture/artifacts/native-dialog-events.jsonl
xvfb-run -a --server-args='-screen 0 1280x930x24' node /capture/capture.mjs desktop
xvfb-run -a --server-args='-screen 0 500x956x24' node /capture/capture.mjs mobile
