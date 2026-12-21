#!/usr/bin/env bash
# The image smoke's Caddy (.github/workflows/docker.yml) is in the host's network and listens on every address. Some of
# GitHub's hosted runners keep their way out on 127.0.0.2:443 (egress-outbound-proxy, decisions.md#smoke-porta-443), and
# stopping it leaves them without network. Only there, the Caddyfile given is made to listen on 127.0.0.1 alone, which
# is all the smoke asks. Exit 3: the port is held where 127.0.0.1 or ::1 would answer, so the stack cannot be asked.
set -euo pipefail
caddyfile=$1
[ "${GITHUB_ACTIONS:-}" = true ] && [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] || exit 0
taken=""
for port in 80 443; do
  while read -r _ _ _ address _; do
    [ -n "$address" ] || continue
    case "${address%:*}" in
      "*" | 0.0.0.0 | 127.0.0.1 | "[::]" | "[::1]" | "[::ffff:127.0.0.1]")
        echo "::warning::$address is taken on this runner: the tenant stack is not run here"
        exit 3
        ;;
    esac
    taken="$taken $address"
  done <<<"$(ss -Hltn "sport = :$port")"
done
[ -n "$taken" ] || exit 0
grep -qx '{' "$caddyfile" || { echo "$caddyfile has no global options block"; exit 1; }
sed -i '0,/^{$/s//{\n\tdefault_bind 127.0.0.1/' "$caddyfile"
echo "::warning::taken on this runner:$taken; the tenant stack's Caddy listens on 127.0.0.1 only"
