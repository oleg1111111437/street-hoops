#!/usr/bin/env bash
set -euo pipefail

browser=${CHROME_BIN:-google-chrome}
port=${SMOKE_PORT:-18080}
base_url="http://127.0.0.1:$port"
output="$(pwd)/dist"
profiles="$(mktemp -d)"
server=
cleanup() {
  if [[ -n "$server" ]]; then
    kill "$server" 2>/dev/null || true
    wait "$server" 2>/dev/null || true
  fi
  rm -rf -- "$profiles"
}
trap cleanup EXIT

mkdir -p "$output"
if curl -sS -m 1 "$base_url/health" >/dev/null 2>&1; then
  echo "Browser smoke port $port is already in use" >&2
  exit 1
fi

HOST=127.0.0.1 PORT="$port" DB_PATH=:memory: STREET_HOOPS_WEB_BUILD=1 \
  node server.mjs >"$output/browser-server.log" 2>&1 &
server=$!
timeout 10s bash -c '
  until curl -fsS "$1/health" >/dev/null 2>&1; do
    kill -0 "$2" || exit 1
    sleep .2
  done
' _ "$base_url" "$server"

open_and_confirm_render() {
  local name=$1
  local url=$2
  timeout --kill-after=3s 30s "$browser" --headless --disable-webgl --no-sandbox \
    --no-first-run --disable-background-networking --disable-dev-shm-usage \
    --user-data-dir="$profiles/$name" --virtual-time-budget=3000 --dump-dom "$url" \
    >"$profiles/$name.html" 2>"$output/browser-$name.log"
  grep -Eq '<canvas id="court"[^>]*width="[1-9][0-9]+"[^>]*height="[1-9][0-9]+"' \
    "$profiles/$name.html"
  printf '%s browser renderer started\n' "$name"
}

offline="$(node --input-type=module -e 'import { pathToFileURL } from "node:url"; console.log(pathToFileURL(process.argv[1]).href)' "$output/offline/Street-Hoops-Offline.html")"
open_and_confirm_render web "$base_url/"
open_and_confirm_render offline "$offline"
