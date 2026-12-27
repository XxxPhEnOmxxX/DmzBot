#!/bin/bash
# Builds the release's provisioning package, dmzbot-deploy-<version>.tar.gz: what a company's VM runs to install,
# update, back up and restore DmzBot, and nothing else (2026-12-12-09, Task 4). The same commit gives the same bytes,
# because the release lists the package in SHA256SUMS.txt and signs it.
#
#   scripts/pack-deploy.sh <version> <out-dir>
set -euo pipefail

usage() { echo "usage: scripts/pack-deploy.sh <version> <out-dir>" >&2; exit 2; }
[ $# -eq 2 ] || usage
version=$1 out=$2
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] || { echo "Not a version: '$version' (as 1.2.3 or 1.2.3-rc.1)." >&2; exit 2; }
[ -d "$out" ] || { echo "No folder $out to write the package to." >&2; exit 2; }

root=$(cd "$(dirname "$0")/.." && pwd)
deploy=$root/deploy
# The installer's own file, the files it fetches, and the host backup. Podman, the local stack and the root compose file
# stay out (E5); so do the Caddy image's sources, as the VM pulls that image.
files=(install.sh update.sh update-runner.sh backup.sh restore.sh health.sh lib/caddyfile.sh lib/verify.sh caddy/Caddyfile.template box/compose.box.yaml box/prepare-host.sh)
for profile in "$deploy"/box/profiles/*; do files+=("box/profiles/${profile##*/}"); done

epoch=${SOURCE_DATE_EPOCH:-$(git -C "$root" log -1 --format=%ct)}
name=dmzbot-deploy-$version
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
for file in "${files[@]}"; do
  mode=644
  case $file in *.sh) mode=755 ;; esac
  install -D -m "$mode" "$deploy/$file" "$stage/$name/$file"
done
find "$stage/$name" -type d -exec chmod 755 {} +

tar --sort=name --format=gnu --owner=0 --group=0 --numeric-owner --mtime="@$epoch" -C "$stage" -cf - "$name" \
  | gzip -n -9 > "$stage/$name.tar.gz"
mv "$stage/$name.tar.gz" "$out/$name.tar.gz"
echo "$out/$name.tar.gz"
