#!/bin/bash
# The host's backup of a company's VM, run as root by the installer's daily systemd timer, or by hand. Contract:
#  - reads AGE_RECIPIENT and, if set, BACKUP_COPY_SCRIPT from install.env in the install's folder (KEY=value, one per
#    line, the value optionally in single or double quotes);
#  - writes daily/dmzbot-YYYY-MM-DD.tar.age under /var/backups/dmzbot, keeps 7 of them and, in weekly/, the last one of
#    each of the 4 latest ISO weeks;
#  - runs the script BACKUP_COPY_SCRIPT names (the installer's backup-copy.sh, root's alone) as sh SCRIPT FILE, with
#    the encrypted file's path as $1: by its path, so what it says, a credential included, is in no process's command
#    line; a failed copy exits non-zero and keeps the local file;
#  - guards its own space: it writes nothing, exits non-zero and keeps the backups it has unless the backups' partition
#    has free at least what data/ uses plus 5 GiB;
#  - says how each run ended in /var/lib/dmzbot-backup/status/last (result=ok|failed, at=seconds), which the server
#    reads through a read-only mount to warn who manages bots; --record-failure writes a failure for a run that was cut
#    off before it could (the service's OnFailure=).
# Inside the archive: data/ is the data folder without its SQLite databases and the bots' DuckDB databases, databases/
# holds each one as copied from the running server (sqlite3 .backup; dmzbot data snapshot), at the same path;
# restore.sh lays them back over data/.
set -euo pipefail
umask 077
export LC_ALL=C

INSTALL_DIR="${DMZ_INSTALL_DIR:-/opt/dmzbot}"
BACKUP_DIR="${DMZ_BACKUP_DIR:-/var/backups/dmzbot}"
SERVICE=dmz
STATUS_DIR="${DMZ_BACKUP_STATUS_DIR:-/var/lib/dmzbot-backup/status}"

say() { printf 'backup: %s\n' "$*"; }
fail() { printf 'backup: %s\n' "$*" >&2; exit 1; }

record() { # ok|failed: what server/server-backup-alert.ts reads. It never changes how this run ends.
  { mkdir -p "$STATUS_DIR" && chmod 755 "$STATUS_DIR" &&
    printf 'result=%s\nat=%s\n' "$1" "$(date +%s)" >"$STATUS_DIR/last.tmp" &&
    chmod 644 "$STATUS_DIR/last.tmp" && mv -f "$STATUS_DIR/last.tmp" "$STATUS_DIR/last"; } 2>/dev/null ||
    say "could not record in $STATUS_DIR how this backup ended, so the server will not warn of it."
}

while [ $# -gt 0 ]; do
  case $1 in
    --dir) [ $# -ge 2 ] || fail "--dir needs a path."; INSTALL_DIR=$2; shift ;;
    --dir=*) INSTALL_DIR=${1#--dir=} ;;
    --record-failure)
      # A run that failed by itself has just recorded it: a second record would warn of the same run again.
      if [ -z "$(find "$STATUS_DIR/last" -mmin -5 2>/dev/null)" ] || ! grep -qx 'result=failed' "$STATUS_DIR/last"; then record failed; fi
      exit 0 ;;
    -h|--help) say "usage: backup.sh [--dir PATH]   (default /opt/dmzbot; the backups go to $BACKUP_DIR)"; exit 0 ;;
    *) printf 'backup: unknown argument: %s\n' "$1" >&2; exit 2 ;;
  esac
  shift
done

# Only the last line of this script makes a run ok: an error, or a signal, leaves it failed.
STAGE="" OUT="" FINISHED=""
on_exit() {
  [ -z "$STAGE" ] || rm -rf "$STAGE" "$OUT.partial"
  if [ -n "$FINISHED" ]; then record ok; else record failed; fi
}
trap on_exit EXIT

PARAMS="$INSTALL_DIR/install.env"
[ -f "$PARAMS" ] || fail "There is no $PARAMS. Run the installer first."
# The copy script runs as root: a file someone else can change would choose what root runs.
read -r params_owner params_mode < <(stat -c '%u %a' "$PARAMS")
if [ "$params_owner" != "$(id -u)" ] || [ $((8#$params_mode & 8#022)) -ne 0 ]; then
  fail "$PARAMS must belong to $(id -un) and be writable by no one else, because it names the command this backup runs. Fix it with: chown $(id -un) $PARAMS && chmod 600 $PARAMS"
fi

param() {
  local line value
  line=$(grep -E "^$1=" "$PARAMS" | tail -n 1) || return 0
  value=${line#*=}
  case $value in
    \"*\") value=${value#\"}; value=${value%\"} ;;
    \'*\') value=${value#\'}; value=${value%\'} ;;
  esac
  printf '%s' "$value"
}
RECIPIENT=$(param AGE_RECIPIENT)
COPY_SCRIPT=$(param BACKUP_COPY_SCRIPT)
[ -n "$RECIPIENT" ] || fail "AGE_RECIPIENT is not set in $PARAMS: the backup has no one to be encrypted to."
# Root runs it, and it may hold a credential: no one else may read or change it.
if [ -n "$COPY_SCRIPT" ]; then
  [ -f "$COPY_SCRIPT" ] || fail "BACKUP_COPY_SCRIPT in $PARAMS names $COPY_SCRIPT, which is not a file. Run the installer again with --backup-copy-command-file FILE, or with \"\" to stop copying."
  read -r copy_owner copy_mode < <(stat -c '%u %a' "$COPY_SCRIPT")
  if [ "$copy_owner" != "$(id -u)" ] || [ $((8#$copy_mode & 8#077)) -ne 0 ]; then
    fail "$COPY_SCRIPT must belong to $(id -un) and be read or changed by no one else, because this backup runs it and it may hold a credential. Fix it with: chown $(id -un) $COPY_SCRIPT && chmod 700 $COPY_SCRIPT"
  fi
fi
DATA="$INSTALL_DIR/data"
[ -d "$DATA" ] || fail "There is no data folder in $INSTALL_DIR."
command -v age >/dev/null || fail "age is not installed here: apt-get install age"

DAY=${DMZ_BACKUP_DAY:-$(date -u +%F)}
WEEK=$(date -u -d "$DAY" +%G-W%V) || fail "Not a day: $DAY"
mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/weekly"
chmod 700 "$BACKUP_DIR" "$BACKUP_DIR/daily" "$BACKUP_DIR/weekly"
exec 9>"$BACKUP_DIR/.lock"
# The backup that holds the lock records its own outcome.
flock -n 9 || { trap - EXIT; fail "Another backup is running."; }

SPARE=$((5 * 1024 * 1024 * 1024))
used=$(du -sx -B1 "$DATA" | cut -f1) || true
free=$(df -B1 --output=avail "$BACKUP_DIR" | tail -n 1 | tr -d ' ') || true
for measured in "$used" "$free"; do
  case $measured in '' | *[!0-9]*) fail "Could not measure the space of $DATA (du) or of $BACKUP_DIR (df), so no backup was written." ;; esac
done
if [ "$free" -lt $((used + SPARE)) ]; then
  fail "Not enough space for a new backup in $BACKUP_DIR: $((free / 1048576)) MiB free, and it needs what $DATA uses ($((used / 1048576)) MiB) plus 5 GiB. Nothing was written; the backups already there are kept. Free space on that partition, or move $BACKUP_DIR to a larger one."
fi

OUT="$BACKUP_DIR/daily/dmzbot-$DAY.tar.age"
STAGE=$(mktemp -d "$BACKUP_DIR/.stage.XXXXXX")
cd "$INSTALL_DIR"

databases=()
while IFS= read -r -d '' found; do
  rel=${found#./}
  if [ "$(head -c 16 "$DATA/$rel" | tr -d '\0')" = "SQLite format 3" ]; then databases+=("$rel"); fi
done < <(cd "$DATA" && find . -type f -name '*.db' -print0)

printf 'data/lost+found\n' >"$STAGE/excludes"
# Beside each copy's own owner and mode, the live file and what goes with it stay out of data/.
copied() { # rel, the suffixes of the files that go with it
  chown --reference="$DATA/$1" "$STAGE/databases/$1"
  chmod --reference="$DATA/$1" "$STAGE/databases/$1"
  local suffix
  for suffix in '' "${@:2}"; do printf 'data/%s\n' "$1$suffix"; done >>"$STAGE/excludes"
}
failed_copy() { # rel, how
  fail "Could not copy /data/$1 out of the running server ($2). Is it running? cd $INSTALL_DIR && docker compose ps"
}
for rel in "${databases[@]}"; do
  mkdir -p "$STAGE/databases/$(dirname "$rel")"
  # shellcheck disable=SC2016
  docker compose exec -T "$SERVICE" sh -c 't=$(mktemp) || exit 1; sqlite3 -bail "$1" ".backup \"$t\"" && cat "$t"; s=$?; rm -f "$t"; exit $s' \
    dmzbot-backup "/data/$rel" >"$STAGE/databases/$rel" || failed_copy "$rel" "docker compose exec"
  copied "$rel" -wal -shm -journal
done
# DuckDB locks what the server has open against every other process: the server itself makes the copy.
while IFS= read -r -d '' found; do
  rel=${found#./}
  mkdir -p "$STAGE/databases/$(dirname "$rel")"
  docker compose exec -T "$SERVICE" dmzbot data snapshot "/data/$rel" </dev/null >"$STAGE/databases/$rel" || failed_copy "$rel" "dmzbot data snapshot"
  copied "$rel" .wal
  databases+=("$rel")
done < <(cd "$DATA" && find . -mindepth 4 -maxdepth 4 -type f -path './.dmzbot/bots/*/data.duckdb' -print0)
{ printf 'dmzbot-backup 1\nday %s\n' "$DAY"; for rel in "${databases[@]}"; do printf 'database %s\n' "$rel"; done; } >"$STAGE/dmzbot-backup"

members=(dmzbot-backup)
[ ${#databases[@]} -eq 0 ] || members+=(databases)
# GNU tar exits 1 when a file changed while it was read: the live files are copied as they are, which is the point.
{ tar --numeric-owner --warning=no-file-changed -cf - --anchored --no-wildcards --exclude-from="$STAGE/excludes" -C "$INSTALL_DIR" data \
    -C "$STAGE" "${members[@]}" || [ $? -eq 1 ]; } \
  | age -r "$RECIPIENT" -o "$OUT.partial" \
  || fail "Could not write the encrypted backup."
mv "$OUT.partial" "$OUT"
ln -f "$OUT" "$BACKUP_DIR/weekly/dmzbot-$WEEK.tar.age"

prune() {
  local files=("$1"/dmzbot-*.tar.age) at
  [ -e "${files[0]}" ] || return 0
  for ((at = 0; at < ${#files[@]} - $2; at++)); do rm -f -- "${files[at]}"; done
}
prune "$BACKUP_DIR/daily" 7
prune "$BACKUP_DIR/weekly" 4
say "Written: $OUT (${#databases[@]} databases)."

if [ -n "$COPY_SCRIPT" ]; then
  if sh "$COPY_SCRIPT" "$OUT"; then
    say "Copied off this host."
  else
    status=$?
    fail "The copy off this host ($COPY_SCRIPT, which BACKUP_COPY_SCRIPT in $PARAMS names) failed (exit $status). The backup stays here: $OUT"
  fi
fi
FINISHED=yes
