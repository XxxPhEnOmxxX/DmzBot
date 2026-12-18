#!/bin/bash
# Refuses to let docker.yml's publish job push to, or sign, a GHCR package that is not private (2026-12-12-09, E13: the
# repository is public, its images never are). GHCR hands a stranger a pull token for a public package and nothing for a
# private one; a package this workflow cannot read is one the push would create, with a visibility nobody chose.
#
#   GH_TOKEN=... GITHUB_ACTOR=... scripts/ghcr-private.sh ghcr.io/<owner>/<name>...
#
# SECURITY: the workflow's token and the registry's reach curl on its standard input (-K -), never in its arguments.
set -euo pipefail

fail() { echo "::error::$1"; exit 1; }
[ $# -gt 0 ] || fail "usage: scripts/ghcr-private.sh ghcr.io/<owner>/<name>..."
: "${GH_TOKEN:?}" "${GITHUB_ACTOR:?}"

for image in "$@"; do
  case $image in ghcr.io/?*/?*) ;; *) fail "$image is not an image on ghcr.io" ;; esac
  repo=${image#ghcr.io/}
  repo=${repo,,}
  token_url="https://ghcr.io/token?scope=repository:$repo:pull"

  stranger=$(curl -sS --max-time 20 "$token_url") || fail "could not ask ghcr.io whether ghcr.io/$repo is private, so nothing was published"
  if jq -e '.token? // empty' <<<"$stranger" >/dev/null 2>&1; then
    fail "ghcr.io/$repo is public: anyone can pull it. Make it private in the package's settings, then re-run this job (docs/releasing.md)."
  fi
  jq -e '.errors?[0].code == "DENIED"' <<<"$stranger" >/dev/null 2>&1 ||
    fail "ghcr.io gave an answer this job does not know about ghcr.io/$repo, so nothing was published"

  registry=$(printf 'user = "%s:%s"\n' "$GITHUB_ACTOR" "$GH_TOKEN" | curl -sS --max-time 20 -K - "$token_url" | jq -r '.token? // empty' 2>/dev/null) || registry=""
  code=000
  if [ -n "$registry" ]; then
    code=$(printf 'header = "Authorization: Bearer %s"\n' "$registry" | curl -sS -o /dev/null -w '%{http_code}' --max-time 20 -K - "https://ghcr.io/v2/$repo/tags/list") || code=000
  fi
  [ "$code" = 200 ] ||
    fail "this workflow cannot read ghcr.io/$repo: it does not exist yet, or this repository has no access to it. Create it private and give this repository write access (docs/releasing.md), then re-run this job."
  echo "ghcr.io/$repo is private."
done
