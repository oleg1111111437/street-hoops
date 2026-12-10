#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null || ! node -e 'if(Number(process.versions.node.split(".")[0])<22)process.exit(1)'; then
  echo 'Install Node.js 22 or newer from https://nodejs.org/ and reopen this launcher.'
  read -r -p 'Press Return to exit.' _
  exit 1
fi
echo 'Street Hoops - open http://localhost:8080 in Chrome or Safari.'
echo 'Keep this Terminal open while playing; Ctrl+C stops the server.'
HOST=127.0.0.1 PORT=8080 node server.mjs
