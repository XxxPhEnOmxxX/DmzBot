#!/usr/bin/env bash
# Proves that no secret of an address reaches the log of the VM's edge, the WAF's own words included (2026-12-27-65).
# Runs the image of deploy/caddy with the Caddyfile an install writes, in front of a stand-in for the server.
#   scripts/testing/edge-log-secrets.sh IMAGE
# Exits 1 when a secret was written, and 2 when the run proved nothing (a control failed).
set -euo pipefail

image=${1:?usage: edge-log-secrets.sh IMAGE}
root=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
box="dmz-edge-log-$$"
upstream=
finish() {
  docker rm -f -v "$box" >/dev/null 2>&1 || true
  [ -z "$upstream" ] || kill "$upstream" 2>/dev/null || true
  rm -rf "$work"
}
trap finish EXIT
unproven() { echo "$1" >&2; exit 2; }

printf 'DOMAIN=localhost\nACME_EMAIL=ops@example.com\n' >"$work/install.env"
# shellcheck source=deploy/lib/caddyfile.sh
. "$root/deploy/lib/caddyfile.sh"
caddyfile_write "$root/deploy/caddy/Caddyfile.template" "$work/install.env" "$work/Caddyfile" || unproven "The Caddyfile was not written."

mkdir "$work/sockets"
node "$root/scripts/testing/edge-log-secrets.mjs" upstream "$work/sockets" &
upstream=$!
for _ in $(seq 50); do [ -S "$work/sockets/http.sock" ] && [ -S "$work/sockets/hooks.sock" ] && break; sleep 0.1; done
[ -S "$work/sockets/hooks.sock" ] || unproven "The stand-in for the server did not start."
# The edge's user in the container is not this one.
chmod 755 "$work" "$work/sockets"
chmod 644 "$work/Caddyfile"
chmod 777 "$work"/sockets/*.sock

docker run -d --name "$box" -p 127.0.0.1::443 -v "$work/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$work/sockets:/run/dmzbot" "$image" >/dev/null ||
  unproven "The edge did not start."
port=$(docker port "$box" 443/tcp | head -n 1)
node "$root/scripts/testing/edge-log-secrets.mjs" check "$box" "${port##*:}"
