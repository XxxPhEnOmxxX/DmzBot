#!/bin/bash
# Puts a backup.sh backup back on a company's VM, run as root:
#   restore.sh FILE --identity-file KEY [--dir PATH]
# KEY is the age private key, or - to read it from standard input. The key file is removed from this machine when the
# restore ends, whether it worked or not, so the private key never stays on the VM. Every session in the backup is
# ended before the server starts again: everyone signs in again, and a channel paired by a code is paired again. The
# data the server had is kept aside.
set -euo pipefail
umask 077
export LC_ALL=C

INSTALL_DIR="${DMZ_INSTALL_DIR:-/opt/dmzbot}"
SERVICE=dmz
# As update.sh waits: a healthy server answers within seconds, two minutes leave room for a slow first start.
WAIT_S=${DMZ_RESTORE_WAIT_S:-120}

say() { printf 'restore: %s\n' "$*"; }
fail() { printf 'restore: %s\n' "$*" >&2; exit 1; }
usage() { printf 'usage: restore.sh FILE --identity-file KEY|- [--dir PATH]   (default /opt/dmzbot)\n' >&2; exit 2; }

FILE='' KEY=''
while [ $# -gt 0 ]; do
  case $1 in
    --identity-file) [ $# -ge 2 ] || usage; KEY=$2; shift ;;
    --identity-file=*) KEY=${1#--identity-file=} ;;
    --dir) [ $# -ge 2 ] || usage; INSTALL_DIR=$2; shift ;;
    --dir=*) INSTALL_DIR=${1#--dir=} ;;
    -h|--help) usage ;;
    -?*) usage ;;
    *) [ -z "$FILE" ] || usage; FILE=$1 ;;
  esac
  shift
done
if [ -z "$FILE" ] || [ -z "$KEY" ]; then usage; fi
FILE=$(realpath -m -- "$FILE")
INSTALL_DIR=$(realpath -m -- "$INSTALL_DIR")
[ "$KEY" = - ] || KEY=$(realpath -m -- "$KEY")

KEY_FILE='' WORK=''
forget_key() {
  [ -n "$KEY_FILE" ] && [ -e "$KEY_FILE" ] || return 0
  shred -u "$KEY_FILE" 2>/dev/null || rm -f "$KEY_FILE"
}
trap 'forget_key; [ -z "$WORK" ] || rm -rf "$WORK"' EXIT
if [ "$KEY" = - ]; then
  KEY_FILE=$(mktemp -p /dev/shm 2>/dev/null || mktemp)
  cat >"$KEY_FILE"
else
  [ -f "$KEY" ] || fail "There is no key file $KEY."
  KEY_FILE=$KEY
fi
key_note="The key file was removed from this machine."

[ -f "$FILE" ] || fail "There is no backup $FILE. $key_note"
[ -d "$INSTALL_DIR/data" ] || fail "There is no install in $INSTALL_DIR (no data folder). Install first, then restore. $key_note"
cd "$INSTALL_DIR"
WORK=$(mktemp -d "$INSTALL_DIR/.restore.XXXXXX")

age -d -i "$KEY_FILE" "$FILE" | tar -C "$WORK" --numeric-owner -xpf - \
  || fail "Could not open $FILE with that key. Nothing was changed. $key_note"
forget_key
if [ "$(head -n 1 "$WORK/dmzbot-backup" 2>/dev/null)" != "dmzbot-backup 1" ] || [ ! -d "$WORK/data" ]; then
  fail "$FILE is not a backup made by backup.sh. Nothing was changed. $key_note"
fi
# Only the files go over the data: the folders that hold them in databases/ are the backup's staging, with its own mode and owner,
# and must not give them to the data's folders (the server could not enter /data/.dmzbot, and found no identity database).
if [ -d "$WORK/databases" ]; then
  while IFS= read -r -d '' found; do
    rel=${found#"$WORK/databases/"}
    mkdir -p "$WORK/data/$(dirname "$rel")"
    mv -f "$found" "$WORK/data/$rel"
  done < <(find "$WORK/databases" -type f -print0)
fi

docker compose stop "$SERVICE" || fail "Could not stop the server (docker compose stop $SERVICE). Nothing was changed. $key_note"
# The data folder is a filesystem of its own (the disk quota): what is in it moves, the folder and its lost+found stay.
ASIDE="$INSTALL_DIR/data.before-restore-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir "$ASIDE"
chown --reference=data "$ASIDE"
find data -mindepth 1 -maxdepth 1 ! -name lost+found -exec mv -t "$ASIDE" -- {} +
find "$WORK/data" -mindepth 1 -maxdepth 1 ! -name lost+found -exec mv -t data -- {} +
chown --reference="$WORK/data" data
chmod --reference="$WORK/data" data
# The backup may be from before someone asked for no more messages (server/messengers/restored.ts).
HELD=''
run_in() { printf 'docker compose run --rm --no-deps %s dmzbot %s && ' "$SERVICE" "$1"; }
AGAIN="$(run_in 'identity sessions revoke --all')docker compose up -d"
if [ -f data/.dmzbot/messengers.db ]; then
  AGAIN="$(run_in 'identity sessions revoke --all')$(run_in 'messengers sign-out --all')docker compose up -d"
  { : >data/.dmzbot/messengers-restored && chown --reference=data/.dmzbot data/.dmzbot/messengers-restored; } \
    || fail "The backup's data is in place, but what bots start by the messengers could not be held, so the server stays stopped. Create the empty file $INSTALL_DIR/data/.dmzbot/messengers-restored, then run, in $INSTALL_DIR: $AGAIN. The data from before the restore is in $ASIDE. $key_note"
  HELD=1
fi

if ! docker compose run --rm --no-deps -T "$SERVICE" dmzbot identity sessions revoke --all; then
  fail "The backup's data is in place, but its sessions could not be ended, so the server stays stopped. Run, in $INSTALL_DIR: $AGAIN. The data from before the restore is in $ASIDE. $key_note"
fi
# The session a backup brings back is behind the one the service knows (server/messengers/cli.ts).
if [ -n "$HELD" ] && ! docker compose run --rm --no-deps -T "$SERVICE" dmzbot messengers sign-out --all; then
  fail "The backup's data is in place, but its channels could not be signed out, so the server stays stopped. Run, in $INSTALL_DIR: $AGAIN. The data from before the restore is in $ASIDE. $key_note"
fi
docker compose up -d || fail "The data is back and its sessions ended, but the server did not start: cd $INSTALL_DIR && docker compose up -d. $key_note"
# The server's healthcheck, asked as Compose asks it: `up -d` returns before the server has read the restored data.
healthy() {
  docker compose exec -T "$SERVICE" sh -c 'curl -sf --max-time 4 --unix-socket "${DMZ_TUNNEL_SOCKET:-/run/dmzbot/http.sock}" http://localhost/api/health' </dev/null 2>/dev/null | grep -qxF '{"ok":true}'
}
say "Waiting for the server to become healthy (up to $WAIT_S seconds)."
deadline=$(($(date +%s) + WAIT_S))
until healthy; do
  [ "$(date +%s)" -lt "$deadline" ] || fail "The data is back and its sessions ended, but the server did not become healthy within $WAIT_S seconds. See why: cd $INSTALL_DIR && docker compose logs $SERVICE --tail 100. The data from before the restore is in $ASIDE. $key_note"
  sleep 2
done
say "Restored $FILE. Every session was ended: everyone signs in again. $key_note"
[ -z "$HELD" ] || say "What bots start by themselves by the messengers is held until an administrator lets it: someone may have asked for no more messages after this backup."
[ -z "$HELD" ] || say "The channels paired by a code, such as WhatsApp, were signed out: connect them again on their page, and remove the old device on the phone."
say "The data from before the restore is in $ASIDE. Remove it once all is well."
