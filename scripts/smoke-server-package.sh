#!/usr/bin/env bash
# Starts a package made by scripts/package-server.sh and checks that it answers: the health check with the version
# of the package, and the web app. It uses a scratch configuration, a scratch database and a free port.
#
#   scripts/smoke-server-package.sh <package.tar.gz> <version>
set -euo pipefail

[ $# -eq 2 ] || { echo "usage: scripts/smoke-server-package.sh <package.tar.gz> <version>" >&2; exit 64; }
version=$2

work=$(mktemp -d "${TMPDIR:-/tmp}/smarternews-smoke.XXXXXX")
pid=""
cleanup() {
  if [ -n "$pid" ]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

tar -xzf "$1" -C "$work"
port=$(node -e 'const s = require("node:net").createServer().listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); })')
mkdir "$work/config" "$work/data"
echo "listen: 127.0.0.1:$port" >"$work/config/config.yaml"

cd "$work/smarternews"
SMARTERNEWS_CONFIG_DIR="$work/config" SMARTERNEWS_DATA_DIR="$work/data" \
  node apps/server/src/main.ts serve >"$work/log" 2>&1 &
pid=$!

health=""
for _ in $(seq 1 60); do
  if health=$(curl -fsS --max-time 5 "http://127.0.0.1:$port/api/v1/health" 2>/dev/null); then break; fi
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.5
done
case "$health" in
  *"\"version\":\"$version\""*) ;;
  *)
    echo "smoke-server-package: no healthy answer with version $version: ${health:-no answer}" >&2
    # The log may name the token files, not the tokens.
    cat "$work/log" >&2
    exit 1
    ;;
esac
page=$(curl -fsS --max-time 5 "http://127.0.0.1:$port/")
case "$page" in
  *'<div id="root"'*) ;;
  *) echo "smoke-server-package: the web app is not served" >&2; exit 1 ;;
esac
echo "smoke-server-package: ok ($health)"
