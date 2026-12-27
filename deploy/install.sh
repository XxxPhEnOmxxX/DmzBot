#!/bin/sh
# DmzBot on a server of your own: checks the server, then installs the DmzBot server with HTTPS on your domain.
# Running it again repairs or updates the install and never touches your data.
#
#   curl -fsSL https://raw.githubusercontent.com/XxxPhEnOmxxX/DmzBot/main/deploy/install.sh | sudo sh -s -- \
#     --domain bots.example.com --acme-email ops@example.com --age-recipient age1… --owner-email owner@example.com
#   ... | sudo sh -s -- --domain bots.example.com           run again: repairs or updates, with what install.env keeps
#   ... | sudo sh -s -- --check --domain bots.example.com    only checks the server; changes nothing
#   ... | sudo sh -s -- --uninstall                          stops the server; keeps your data
#
# Nothing runs until the last line calls main, so a download that is cut off part-way runs nothing. It sends no
# telemetry. The addresses it contacts are the ones the checks name: the image registries, Let's Encrypt, GitHub's
# release list and this repository's files, and cloudflare.com/cdn-cgi/trace to learn this server's public address.
set -eu

settings() {
  SYSROOT="${DMZ_INSTALL_SYSROOT:-}"
  INSTALL_DIR="${DMZ_INSTALL_DIR:-/opt/dmzbot}"
  IMAGE_REPO=xxxphenomxxx/dmzbot
  SCRIPT_URL=https://raw.githubusercontent.com/XxxPhEnOmxxX/DmzBot/main/deploy/install.sh
  # Where the files this installer places come from: this repository at the tag of the version it installs, and at
  # main when that tag does not have them. DMZ_INSTALL_SOURCE names one copy to use instead (https://… or file:///…).
  REPOSITORY_FILES=https://raw.githubusercontent.com/XxxPhEnOmxxX/DmzBot
  SOURCE_ASKED="${DMZ_INSTALL_SOURCE:-}"
  SOURCE=""
  SOURCE_NAME=""
  # WARN-ONLY SANDBOX CHECKS. The self-check's results that do not stop an install when they fail: none of them lets a
  # bot reach what it must not, or stops bots working. Every other check, and any check this list has never heard
  # of, stops it. A result that carries its own "severity" says so itself and this list is not asked.
  SANDBOX_WARN_ONLY="keyring-denied hostname-private cpu-list-readable fly-api-hidden egress-public-allowed nested-userns-blocked"
  SECCOMP=seccomp-dmz-home.json
  APPARMOR_PROFILE=dmz-home-narrow
  PROJECT=dmzbot
  MIN_DOCKER=24
  MIN_CPUS=2
  MIN_MEMORY_MB=3500
  MIN_DISK_GB=20
  # The data folder's own file system (check_quota). DATA_COPIES: the free disk it asks for, in quotas: the image, an
  # update's copy of the data and one backup's worth. deploy/backup.sh guards its own room past that (2026-12-12-09).
  DATA_IMAGE=/var/lib/dmzbot/data.img
  DATA_QUOTA_MAX_GB=50
  DATA_QUOTA_MIN_GB=10
  DATA_MARGIN_GB=5
  DATA_COPIES=3
  QUOTA_GB=""
  MAX_CLOCK_SKEW_S=300
  OUTBOUND_PAUSE_S=2
  HEALTH_WAIT_S="${DMZ_INSTALL_HEALTH_WAIT_S:-240}"
  HTTPS_WAIT_S="${DMZ_INSTALL_HTTPS_WAIT_S:-180}"

  MODE=install
  DOMAIN=""
  # The server's first owner (2026-12-12-09, E2): made with `dmzbot owner create` once the server answers.
  OWNER_EMAIL=""
  # The mail server for the sign-in codes (M1), optional: its URL, which holds its password, comes from a file of root's
  # alone, never an argument (which shows in ps); without one, the owner sets it in /configurar.
  SMTP_URL_FILE=""
  SMTP_URL=""
  SMTP_FROM=""
  # The edge's parameters (install.env): the ACME e-mail, the addresses allowed in (none: everyone) and the limit per IP.
  ACME_EMAIL=""
  ALLOWED_IPS=""
  ALLOWED_IPS_GIVEN=""
  # The per-IP limits (2026-12-16): tight on the identity's public writes, wide against floods on the rest.
  EDGE_LIMIT_DEFAULTS="EDGE_AUTH_RATE_EVENTS=30 EDGE_AUTH_RATE_WINDOW=1m EDGE_PAGE_RATE_EVENTS=1200 EDGE_PAGE_RATE_WINDOW=1m"
  EDGE_CHANGED=no
  # The host's daily backup (deploy/backup.sh, 2026-12-12-09 Task 7): the age public key it is encrypted to, in
  # install.env, and the command that copies it off this server. The command comes from a file of root's alone and is
  # kept as root's own script, COPY_SCRIPT, which backup.sh runs by its path: it may hold a credential, and neither an
  # argument of the installer nor sh -c in backup.sh may put it in ps. install.env names the script.
  AGE_RECIPIENT=""
  COPY_COMMAND=""
  COPY_COMMAND_FILE=""
  COPY_COMMAND_GIVEN=""
  COPY_SCRIPT_NAME=backup-copy.sh
  BACKUP_DIR=/var/backups/dmzbot
  # The record of the operator's access (Q64): how long the journal, which holds sshd's log, is kept, and its most room.
  ACCESS_RETENTION=180day
  ACCESS_RETENTION_SAID="180 days"
  ACCESS_JOURNAL_MAX=1G
  # The version to install (--version) and the two images it names, DmzBot's and Caddy's. They are used only by the digest
  # their signature was verified at (2026-12-12-09, Task 5; deploy/lib/verify.sh), and from a token of this server's
  # own: --ghcr-token-file (or - for standard input) once, kept in /etc/dmzbot/ghcr-token for root alone.
  VERSION=""
  GHCR_TOKEN_FILE=""
  GHCR_TOKEN_DEST="$SYSROOT/etc/dmzbot/ghcr-token"
  CADDY_IMAGE=""
  INSTALL_DOCKER="${DMZ_INSTALL_DOCKER:-}"
  SANDBOX=yes
  FAILED=0
  DOCKER_STATE=unknown
  DOCKER_PROBLEM=""
  IMAGE=""
  PUBLIC_IP=""
}

say() { printf '%s\n' "$*"; }
fail() {
  printf '\n%s\n' "$*" >&2
  exit 1
}
ok() { printf '  ok    %s\n' "$*"; }
note() { printf '  note  %s\n' "$*"; }
fix() {
  printf '  FIX   %s\n' "$*"
  FAILED=$((FAILED + 1))
}

command_line() { # what to run again, as the person ran it
  printf 'curl -fsSL %s | sudo sh -s -- %s' "$SCRIPT_URL" "$*"
}

usage() {
  say "Usage: $(command_line '--domain bots.example.com --acme-email ops@example.com --age-recipient age1… --owner-email owner@example.com')"
  say "       $(command_line '--domain bots.example.com')   run again: repairs or updates, with what install.env keeps"
  say "       $(command_line '--check --domain bots.example.com')   only checks this server; changes nothing"
  say "       $(command_line '--uninstall')                        stops the server; keeps your data"
  say ""
  say "  --domain NAME      the name people will open, already pointing at this server"
  say "  --acme-email ADDR  the e-mail the HTTPS certificates are registered with (kept in install.env)"
  say "  --version X.Y.Z    the release to install: its images are used only when their signature is checked first"
  say "  --ghcr-token-file FILE  a file (chmod 600) holding the token that reads DmzBot's images from ghcr.io (a classic token"
  say "                     with read:packages), or - for standard input; kept in /etc/dmzbot/ghcr-token for root alone"
  say "  --owner-email ADDR the server's first owner, who gets a one-time sign-in link here (first install only)"
  say "  --smtp-url-file FILE  a file (chmod 600) holding the mail server's URL for the sign-in codes, like"
  say "                     smtps://user:PASSWORD@smtp.example.com:465; with --smtp-from ADDR, the address they come from"
  say "  --allowed-ips LIST only these addresses reach DmzBot, like \"203.0.113.7 198.51.100.0/24\"; \"\" lets everyone in"
  say "  --age-recipient KEY the age public key the daily backup is encrypted to (age1…; the private key stays elsewhere)"
  say "  --backup-copy-command-file FILE  a file (chmod 600) holding the commands that copy each backup off this server,"
  say "                     kept as a script that gets the backup's path as \$1; a credential goes in a file they name,"
  say "                     like rclone's --config, never on their command line. \"\" stops copying"
  say "  --install-docker   install Docker with Docker's official script when it is missing, without asking"
  say "  --dir PATH         where the install lives (default /opt/dmzbot)"
}

parse() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --check) MODE=check ;;
      --uninstall) MODE=uninstall ;;
      --install-docker) INSTALL_DOCKER=1 ;;
      # The bots always run in the sandbox (2026-12-12-09, Q62); compose.box.yaml is always applied.
      --no-sandbox) fail "The installer no longer takes --no-sandbox: a DmzBot server always runs its bots in the sandbox." ;;
      --domain | --owner-email | --smtp-url-file | --smtp-from | --dir | --acme-email | --allowed-ips | --age-recipient | --backup-copy-command-file | --version | --ghcr-token-file)
        [ $# -ge 2 ] || fail "$1 needs a value. $(usage)"
        case "$1" in
          --domain) DOMAIN=$2 ;;
          --owner-email) OWNER_EMAIL=$2 ;;
          --smtp-url-file) SMTP_URL_FILE=$2 ;;
          --smtp-from) SMTP_FROM=$2 ;;
          --dir) INSTALL_DIR=$2 ;;
          --acme-email) ACME_EMAIL=$2 ;;
          --allowed-ips) ALLOWED_IPS=$2 ALLOWED_IPS_GIVEN=1 ;;
          --age-recipient) AGE_RECIPIENT=$2 ;;
          --backup-copy-command-file) COPY_COMMAND_FILE=$2 COPY_COMMAND_GIVEN=1 ;;
          --version) VERSION=${2#v} ;;
          --ghcr-token-file) GHCR_TOKEN_FILE=$2 ;;
        esac
        shift
        ;;
      --domain=*) DOMAIN=${1#--domain=} ;;
      --owner-email=*) OWNER_EMAIL=${1#--owner-email=} ;;
      --smtp-url-file=*) SMTP_URL_FILE=${1#--smtp-url-file=} ;;
      --smtp-from=*) SMTP_FROM=${1#--smtp-from=} ;;
      --acme-email=*) ACME_EMAIL=${1#--acme-email=} ;;
      --allowed-ips=*) ALLOWED_IPS=${1#--allowed-ips=} ALLOWED_IPS_GIVEN=1 ;;
      --age-recipient=*) AGE_RECIPIENT=${1#--age-recipient=} ;;
      --backup-copy-command-file=*) COPY_COMMAND_FILE=${1#--backup-copy-command-file=} COPY_COMMAND_GIVEN=1 ;;
      --version=*) VERSION=${1#--version=} VERSION=${VERSION#v} ;;
      --ghcr-token-file=*) GHCR_TOKEN_FILE=${1#--ghcr-token-file=} ;;
      --dir=*) INSTALL_DIR=${1#--dir=} ;;
      -h | --help)
        usage
        exit 0
        ;;
      -*) fail "Unknown option $1. $(usage)" ;;
      *) fail "Unexpected argument $1. $(usage)" ;;
    esac
    shift
  done
  DOMAIN=$(printf '%s' "$DOMAIN" | tr '[:upper:]' '[:lower:]')
  case "$DOMAIN" in
    "") ;;
    *[!a-z0-9.-]* | .* | *. | -* | *..*) fail "$DOMAIN is not a domain name. Give the name alone, like bots.example.com, without https:// or a path." ;;
    *.*) ;;
    *) fail "$DOMAIN is not a full domain name. Give a name like bots.example.com." ;;
  esac
  if [ -n "$OWNER_EMAIL" ] && ! is_email "$OWNER_EMAIL"; then
    fail "$OWNER_EMAIL is not an e-mail address. Give the address the first owner will sign in with, like owner@example.com."
  fi
  check_smtp_options
  check_backup_options
  if [ -n "$VERSION" ] && ! printf '%s' "$VERSION" | grep -Eqx '[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?'; then
    fail "$VERSION is not a released version. Give the number of a release, like --version 0.1.151: not a tag, a branch or an image name."
  fi
  # The token goes to docker login on standard input and nowhere else: only the file it is in is named here, and it
  # is read once the images are to be downloaded. A file others can read is refused without a word of what it says.
  if [ -n "$GHCR_TOKEN_FILE" ] && [ "$GHCR_TOKEN_FILE" != - ]; then
    private_file "$GHCR_TOKEN_FILE" "the GHCR token" "the token reads DmzBot's private images"
  fi
  case "$INSTALL_DIR" in
    /?*) ;;
    *) fail "--dir needs a full path, like /opt/dmzbot." ;;
  esac
  case "$INSTALL_DIR" in
    *[!A-Za-z0-9/._-]*) fail "--dir may hold only letters, digits, / . _ and -." ;;
  esac
}

is_email() { printf '%s' "$1" | grep -Eqx '[A-Za-z0-9._%+-]+@([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,63}'; }

# A file that holds a secret: refused, without a word of what it says, when others on this server can read it.
private_file() { # file what-it-holds why-it-is-secret
  [ -f "$1" ] || fail "$1 is not a file. Write $2 in a file, chmod 600 it, and give its path."
  mode=$(stat -c '%a' "$1" 2>/dev/null || stat -f '%Lp' "$1" 2>/dev/null || true)
  case "$mode" in "" | *[!0-7]*) fail "The mode of $1 could not be read." ;; esac
  if [ $((0$mode & 077)) -ne 0 ]; then
    fail "$1 can be read by others on this server, and $3. Run: chmod 600 $1  and then run this again."
  fi
}

# The mail server's URL and sender go together. The URL is kept in .env in single quotes, which Compose reads as they
# are (a $ in the password stays one), so it may not hold a quote or a backslash: URL-encoded, they are the same URL.
check_smtp_options() {
  case "${SMTP_URL_FILE:+url}${SMTP_FROM:+from}" in
    url | from) fail "--smtp-url-file and --smtp-from go together: the mail server's URL, and the address the sign-in codes come from." ;;
    "") return 0 ;;
  esac
  private_file "$SMTP_URL_FILE" "the mail server's URL" "the mail server's URL holds its password"
  SMTP_URL=$(cat "$SMTP_URL_FILE")
  [ -n "$SMTP_URL" ] || fail "$SMTP_URL_FILE is empty: write the mail server's URL in it, like smtps://user:PASSWORD@smtp.example.com:465."
  case "$SMTP_URL" in
    *" "* | *"	"* | *"
"*) fail "The mail server's URL in $SMTP_URL_FILE must be one line, with no spaces." ;;
    *\'* | *\\*) fail "The mail server's URL in $SMTP_URL_FILE cannot be kept in .env as it is. Write a ' in it as %27 and a \\ as %5C." ;;
    smtps://?* | smtp://?*) ;;
    *) fail "The mail server's URL in $SMTP_URL_FILE must start with smtps:// or smtp://, like smtps://user:PASSWORD@smtp.example.com:465." ;;
  esac
  is_email "$SMTP_FROM" || fail "$SMTP_FROM is not an e-mail address. Give the address the sign-in codes come from, like codes@example.com."
}

# The copy command, from its file of root's alone.
read_copy_command() {
  [ -n "$COPY_COMMAND_FILE" ] || return 0
  private_file "$COPY_COMMAND_FILE" "the copy command" "a copy command may hold a credential"
  COPY_COMMAND=$(cat "$COPY_COMMAND_FILE")
  [ -n "$COPY_COMMAND" ] || fail "$COPY_COMMAND_FILE is empty: write the copy command in it, or give --backup-copy-command-file \"\" to stop copying."
}

# The backup's options, before anything runs. A private key given by mistake is never written back, not even here.
check_backup_options() {
  read_copy_command
  case "$AGE_RECIPIENT" in
    "") ;;
    AGE-SECRET-KEY-*) fail "That is an age private key, which must never be on this server. Give the public key age-keygen printed beside it (age1…), and keep the private key elsewhere." ;;
    *)
      # bech32: age1 and 58 characters of its alphabet.
      case "${AGE_RECIPIENT#age1}" in
        "$AGE_RECIPIENT" | *[!02-9ac-hj-np-z]*) recipient_ok=no ;;
        *) recipient_ok=yes ;;
      esac
      if [ "$recipient_ok" = no ] || [ ${#AGE_RECIPIENT} -ne 62 ]; then
        fail "$AGE_RECIPIENT is not an age public key: give the one age-keygen prints as \"Public key: age1…\"."
      fi
      ;;
  esac
}

is_root() { [ "$(id -u)" = 0 ]; }

need_root() {
  is_root || fail "Please run this as root: put sudo before sh, like this: $(command_line "$@")"
}

tty_available() {
  [ -t 1 ] || return 1
  (exec </dev/tty) 2>/dev/null
}

# From the install's folder, as a person and update.sh run it: Compose reads .env there, COMPOSE_FILE included.
compose() {
  (cd "$INSTALL_DIR" && docker compose "$@")
}

# Compose's own progress lines (Pulling, Creating, Started) go to a file, and reach the terminal only when it fails.
compose_quietly() {
  compose_log=$(mktemp)
  if compose "$@" >"$compose_log" 2>&1; then
    rm -f "$compose_log"
    return 0
  fi
  cat "$compose_log" >&2
  rm -f "$compose_log"
  return 1
}

env_value() { # name: its value in the install's .env, or nothing
  [ -r "$INSTALL_DIR/.env" ] || return 0
  sed -n "s/^$1=//p" "$INSTALL_DIR/.env" | tail -n 1
}

reachable() { # url: any HTTP answer counts
  curl -sS -o /dev/null --max-time 15 "$1" >/dev/null 2>&1
}

host_of() { printf '%s' "$1" | sed -e 's#^[a-z]*://##' -e 's#/.*##'; }

# The checks. Each one that fails prints one sentence saying what to fix, and none of them changes anything.

check_tools() {
  command -v curl >/dev/null 2>&1 || fix "curl isn't installed. Run: sudo apt-get install -y curl  and then run this again."
}

check_os() {
  release="$SYSROOT/etc/os-release"
  if [ ! -r "$release" ]; then
    fix "This server's operating system can't be identified. DmzBot's installer runs on Ubuntu 22.04 or 24.04: pick one of those."
    return
  fi
  field() { sed -n "s/^$1=//p" "$release" | head -n 1 | tr -d '"'; }
  os_id=$(field ID)
  os_version=$(field VERSION_ID)
  os_name=$(field PRETTY_NAME)
  [ -n "$os_name" ] || os_name="$os_id $os_version"
  case "$os_id $os_version" in
    "ubuntu 22.04" | "ubuntu 24.04") ok "operating system: $os_name" ;;
    *)
      if [ "${DMZ_INSTALL_ALLOW_UNTESTED_OS:-}" = 1 ]; then
        note "This server runs $os_name, which the installer is not tested on; going on as asked."
      else
        fix "This server runs $os_name. DmzBot's installer runs on Ubuntu 22.04 or 24.04: pick one of those, or run again with DMZ_INSTALL_ALLOW_UNTESTED_OS=1 to try anyway."
      fi
      ;;
  esac
}

check_arch() {
  arch=$(uname -m)
  if [ "$arch" = x86_64 ]; then
    ok "processor: x86-64"
  else
    fix "This server's processor is $arch. The installer supports Intel and AMD (x86-64) servers for now: pick an x86-64 server."
  fi
}

check_cpus() {
  cpus=$(nproc 2>/dev/null || echo 0)
  case "$cpus" in '' | *[!0-9]*) cpus=0 ;; esac
  if [ "$cpus" -ge "$MIN_CPUS" ]; then
    ok "processor cores: $cpus"
  else
    fix "This server has $cpus processor core. DmzBot needs at least $MIN_CPUS: pick a bigger server."
  fi
}

check_memory() {
  memory_mb=$(awk '/^MemTotal:/ { print int($2 / 1024) }' "$SYSROOT/proc/meminfo" 2>/dev/null || true)
  case "$memory_mb" in '' | *[!0-9]*) memory_mb=0 ;; esac
  memory_gb=$(awk -v m="$memory_mb" 'BEGIN { printf "%.1f", m / 1024 }')
  if [ "$memory_mb" -lt "$MIN_MEMORY_MB" ]; then
    fix "This server has $memory_gb GB of memory. DmzBot needs at least 4 GB: pick a bigger server."
    return
  fi
  ok "memory: $memory_gb GB"
  if [ "$memory_mb" -lt 7500 ]; then note "With $memory_gb GB of memory, bots will be slow when several work at once. We suggest at least 8 GB."; fi
}

existing_parent() {
  path=$1
  while [ ! -d "$path" ]; do path=$(dirname "$path"); done
  printf '%s' "$path"
}

free_gb() { df -Pk "$1" 2>/dev/null | awk 'NR == 2 { print int($4 / 1048576) }'; }

check_disk() {
  places=$(existing_parent "$INSTALL_DIR")
  if [ "$DOCKER_STATE" = ready ]; then
    docker_root=$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || true)
    if [ -n "$docker_root" ] && [ -d "$docker_root" ]; then places="$places $docker_root"; fi
  fi
  least=""
  for place in $places; do
    free=$(free_gb "$place")
    case "$free" in '' | *[!0-9]*) free=0 ;; esac
    if [ -z "$least" ] || [ "$free" -lt "$least" ]; then
      least=$free
      least_place=$place
    fi
  done
  if [ "$least" -ge "$MIN_DISK_GB" ]; then
    ok "free disk: $least GB"
  else
    fix "This server has only $least GB free at $least_place. DmzBot needs at least $MIN_DISK_GB GB: free some space or add a disk."
  fi
}

# The data folder's own file system (2026-12-12-09, Q219): its size is the install's quota, held by the kernel. Free disk
# beside it holds an update's copy of the data and a backup. QUOTA_GB: the size this run uses.
check_quota() {
  data="$INSTALL_DIR/data"
  # A disk already below DmzBot's minimum was named by check_disk: one fix is enough.
  [ "${least:-0}" -ge "$MIN_DISK_GB" ] || return 0
  if mountpoint -q "$data" 2>/dev/null; then ok "data disk: a file system of its own"; return; fi
  disk=${DATA_DISK:-$(env_value DATA_DISK)}
  asked=${DATA_QUOTA_GB:-$(env_value DATA_QUOTA_GB)}
  free=$(free_gb "$(existing_parent "$SYSROOT$(dirname "$DATA_IMAGE")")")
  case "$free" in '' | *[!0-9]*) free=0 ;; esac
  if [ -n "$disk" ]; then
    held=$(blkid -p "$disk" 2>/dev/null || true)
    if [ -n "$held" ]; then
      fix "DATA_DISK=$disk already holds something ($held). The installer formats only an empty disk, with no file system or partitions: name another, or empty it yourself."
      return
    fi
    bytes=$(lsblk -bdno SIZE "$disk" 2>/dev/null || true)
    case "$bytes" in '' | *[!0-9]*) fix "DATA_DISK=$disk is not a disk this server has. Name one lsblk lists."; return ;; esac
    QUOTA_GB=$((bytes / 1073741824))
    [ -z "$asked" ] || note "DATA_DISK is set, so the data's size is that disk's ($QUOTA_GB GB): DATA_QUOTA_GB=$asked is not used."
    need=$(((DATA_COPIES - 1) * QUOTA_GB + DATA_MARGIN_GB))
    if [ "$free" -lt "$need" ]; then
      fix "DATA_DISK=$disk ($QUOTA_GB GB) needs $need GB free beside it (an update's copy and a backup, and $DATA_MARGIN_GB GB), and this server has $free GB. Free some space."
      return
    fi
    ok "data disk: $disk, $QUOTA_GB GB of its own"
    return
  fi
  if [ -n "$asked" ]; then
    case "$asked" in '' | *[!0-9]*) fix "DATA_QUOTA_GB must be a whole number of GB, at least $DATA_QUOTA_MIN_GB."; return ;; esac
    if [ "$asked" -lt "$DATA_QUOTA_MIN_GB" ]; then fix "DATA_QUOTA_GB must be a whole number of GB, at least $DATA_QUOTA_MIN_GB."; return; fi
    need=$((DATA_COPIES * asked + DATA_MARGIN_GB))
    if [ "$free" -lt "$need" ]; then
      fix "DATA_QUOTA_GB=$asked needs $need GB free (the file system, an update's copy and a backup, and $DATA_MARGIN_GB GB beside them), and this server has $free GB. Lower it or free some space."
      return
    fi
    QUOTA_GB=$asked
  else
    # The largest size the free disk holds with its copies, up to DATA_QUOTA_MAX_GB.
    QUOTA_GB=$(((free - DATA_MARGIN_GB) / DATA_COPIES))
    [ "$QUOTA_GB" -le "$DATA_QUOTA_MAX_GB" ] || QUOTA_GB=$DATA_QUOTA_MAX_GB
    if [ "$QUOTA_GB" -lt "$DATA_QUOTA_MIN_GB" ]; then
      fix "This server has $free GB free, and DmzBot's data needs a file system of at least $DATA_QUOTA_MIN_GB GB, with room beside it for an update's copy and a backup ($((DATA_COPIES * DATA_QUOTA_MIN_GB + DATA_MARGIN_GB)) GB in all). Free some space or add a disk."
      return
    fi
  fi
  ok "data disk: $QUOTA_GB GB of its own"
}

# DOCKER_STATE: ready, or missing (the one thing the installer offers to install), or broken (the person fixes it).
check_docker() {
  DOCKER_PROBLEM=""
  if ! command -v docker >/dev/null 2>&1; then
    DOCKER_STATE=missing
    DOCKER_PROBLEM="Docker isn't installed."
    return
  fi
  DOCKER_STATE=broken
  server=$(docker version --format '{{.Server.Version}}' 2>/dev/null || true)
  if [ -z "$server" ]; then
    if is_root; then
      fix "Docker is installed but not running. Start it with: sudo systemctl enable --now docker  and then run this again."
    else
      fix "Docker did not answer. Run this with sudo, or start Docker with: sudo systemctl enable --now docker"
    fi
    return
  fi
  major=${server%%.*}
  case "$major" in '' | *[!0-9]*) major=0 ;; esac
  if [ "$major" -lt "$MIN_DOCKER" ]; then
    fix "Docker $server is too old; DmzBot needs Docker $MIN_DOCKER or newer. Update it with: curl -fsSL https://get.docker.com | sudo sh  and then run this again."
    return
  fi
  security=$(docker info --format '{{json .SecurityOptions}}' 2>/dev/null || true)
  case "$security" in
    *rootless*)
      fix "Docker runs in rootless mode here. DmzBot needs the standard Docker service: run curl -fsSL https://get.docker.com | sudo sh  and then run this again."
      return
      ;;
  esac
  if ! docker compose version >/dev/null 2>&1; then
    fix "Docker is here without its Compose plugin. Run: sudo apt-get install -y docker-compose-plugin  and then run this again."
    return
  fi
  DOCKER_STATE=ready
  ok "Docker: $server, with Compose"
}

report_docker_missing() {
  if [ "$DOCKER_STATE" = missing ]; then
    fix "$DOCKER_PROBLEM Run this again with --install-docker to install it with Docker's official script, or install it yourself with: curl -fsSL https://get.docker.com | sudo sh"
  fi
}

listener_on() { # port: the listening line, or nothing
  ss -Hltnp "sport = :$1" 2>/dev/null | head -n 1
}

own_edge_pid() { # the host's process id of this install's Caddy, or nothing: the edge shares the host's network, so its listeners are the host's
  [ "$DOCKER_STATE" = ready ] || return 0
  edge_id=$(docker ps -q --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.service=caddy" 2>/dev/null | head -n 1)
  [ -n "$edge_id" ] || return 0
  docker inspect --format '{{.State.Pid}}' "$edge_id" 2>/dev/null || true
}

check_ports() {
  if ! command -v ss >/dev/null 2>&1; then
    note "Ports 80 and 443 could not be checked because the ss tool is missing; if something else uses them, the install will say so."
    return
  fi
  busy=""
  own=""
  edge_pid=$(own_edge_pid)
  for port in 80 443; do
    line=$(listener_on "$port")
    [ -n "$line" ] || continue
    listener_pid=$(printf '%s' "$line" | sed -n 's/.*pid=\([0-9][0-9]*\).*/\1/p')
    if [ -n "$edge_pid" ] && [ "$listener_pid" = "$edge_pid" ]; then
      own=yes
      continue
    fi
    owner=$(printf '%s' "$line" | sed -n 's/.*users:(("\([^"]*\)".*/\1/p')
    if [ "$owner" = docker-proxy ]; then
      fix "Port $port is already in use by another Docker container. Find it with: sudo docker ps  and stop it, then run this again."
    else
      fix "Port $port is already in use${owner:+ by $owner}. Stop what uses it${owner:+ (for example: sudo systemctl disable --now $owner)}, then run this again."
    fi
    busy=yes
  done
  if [ -n "$busy" ]; then return; fi
  if [ -n "$own" ]; then ok "ports 80 and 443: held by this install"; else ok "ports 80 and 443: free"; fi
}

public_address() {
  curl -4 -fsS --max-time 10 https://cloudflare.com/cdn-cgi/trace 2>/dev/null | sed -n 's/^ip=//p' | head -n 1
}

local_addresses() {
  ip -o -4 addr show scope global 2>/dev/null | awk '{ print $4 }' | cut -d/ -f1
}

check_dns() {
  if [ -z "$DOMAIN" ]; then
    note "No --domain was given, so its DNS record was not checked."
    return
  fi
  if [ "${DMZ_INSTALL_SKIP_DNS:-}" = 1 ]; then
    note "The DNS record of $DOMAIN was not checked, as asked."
    return
  fi
  PUBLIC_IP=$(public_address || true)
  resolved=$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk '{ print $1 }' | sort -u | tr '\n' ' ' || true)
  resolved=${resolved% }
  target=${PUBLIC_IP:-this server\'s public address}
  if [ -z "$resolved" ]; then
    fix "$DOMAIN does not resolve yet. Add an A record for it pointing at $target at your DNS provider, wait a few minutes, then run this again."
    return
  fi
  for address in $resolved; do
    for mine in $PUBLIC_IP $(local_addresses); do
      if [ "$address" = "$mine" ]; then
        ok "DNS: $DOMAIN points at this server ($address)"
        return
      fi
    done
  done
  fix "$DOMAIN points at $resolved, not at this server ($target). Change its A record to $target (on Cloudflare, set the record to DNS only), then run this again; or set DMZ_INSTALL_SKIP_DNS=1 if a load balancer forwards ports 80 and 443 here."
}

check_outbound() {
  targets="https://ghcr.io/v2/ https://github.com/ https://pkg-containers.githubusercontent.com/ https://registry-1.docker.io/v2/ https://auth.docker.io/ https://production.cloudflare.docker.com/ https://acme-v02.api.letsencrypt.org/directory"
  if [ "$DOCKER_STATE" = missing ]; then targets="$targets https://get.docker.com/ https://download.docker.com/"; fi
  case "${SOURCE_ASKED:-$REPOSITORY_FILES}" in https://*) targets="$targets https://$(host_of "${SOURCE_ASKED:-$REPOSITORY_FILES}")/" ;; esac
  silent=""
  for url in $targets; do
    reachable "$url" || silent="$silent $url"
  done
  # A moment's loss of the network isn't a firewall: what gave no answer is asked once more, all at once, so that a
  # blocked server waits for one more timeout and not for one per address.
  [ -z "$silent" ] || sleep "$OUTBOUND_PAUSE_S"
  asking=""
  for url in $silent; do
    reachable "$url" &
    asking="$asking $!=$url"
  done
  blocked=""
  for one in $asking; do
    wait "${one%%=*}" || blocked="$blocked $(host_of "${one#*=}")"
  done
  if [ -n "$blocked" ]; then
    if [ -n "${https_proxy:-}${HTTPS_PROXY:-}" ]; then
      fix "This server reaches the internet only through a web proxy, which the installer can't use. It needs direct outbound HTTPS (port 443) to:$blocked"
    else
      fix "This server can't reach$blocked over HTTPS (port 443). Allow outbound HTTPS to them in your firewall, then run this again."
    fi
    return
  fi
  ok "outbound: the image registries and Let's Encrypt are reachable"
}

# The bots' sandbox (bubblewrap in the server's container) makes user namespaces. Only the sandbox needs them.
check_userns() {
  max=$(cat "$SYSROOT/proc/sys/user/max_user_namespaces" 2>/dev/null || echo 1)
  clone=$(cat "$SYSROOT/proc/sys/kernel/unprivileged_userns_clone" 2>/dev/null || echo 1)
  if [ "$max" = 0 ] || [ "$clone" != 1 ]; then
    fix "This server switches off user namespaces, which the bots' sandbox needs. Run: printf 'user.max_user_namespaces=63000\\nkernel.unprivileged_userns_clone=1\\n' | sudo tee /etc/sysctl.d/90-dmzbot.conf && sudo sysctl --system  and then run this again."
  else
    ok "user namespaces: on"
  fi
}

# The bots' sandbox needs two profiles on the host, which the install puts there. This only looks.
check_sandbox() {
  enabled=$(cat "$SYSROOT/sys/module/apparmor/parameters/enabled" 2>/dev/null || true)
  if [ "$enabled" != Y ] || ! command -v apparmor_parser >/dev/null 2>&1; then
    fix "This server is missing AppArmor or its tools, which the bots' sandbox needs. Run: sudo apt-get install -y apparmor  then restart the server and run this again."
    return
  fi
  # The sandbox's two profiles are Docker's to apply: a Docker that confines containers with neither would ignore them.
  if [ "$DOCKER_STATE" = ready ]; then
    case "$security" in
      *name=apparmor*name=seccomp* | *name=seccomp*name=apparmor*) ;;
      *)
        fix "Docker on this server does not confine containers with AppArmor and seccomp ($security), which the bots' sandbox needs. Install the current Docker with: curl -fsSL https://get.docker.com | sudo sh  and run this again."
        return
        ;;
    esac
  fi
  ok "bots' sandbox: AppArmor is on, so this server can be prepared for it"
}

# Whether this install already runs its bots in the sandbox (the installer added the sandbox's Compose settings).
install_has_sandbox() {
  case ":$(env_value COMPOSE_FILE):" in *:compose.box.yaml:*) return 0 ;; esac
  return 1
}

check_clock() {
  now=$(date -u +%s)
  theirs=""
  header=$(curl -sSI --max-time 15 https://ghcr.io/v2/ 2>/dev/null | tr -d '\r' | sed -n 's/^[Dd]ate: //p' | head -n 1 || true)
  if [ -n "$header" ]; then theirs=$(date -u -d "$header" +%s 2>/dev/null || true); fi
  case "$theirs" in '' | *[!0-9]*) theirs="" ;; esac
  if [ -z "$theirs" ]; then
    if [ "$(date -u +%Y)" -lt 2025 ]; then
      fix "This server's clock says $(date -u +%Y), so HTTPS certificates will be refused. Run: sudo timedatectl set-ntp true  and then run this again."
    else
      note "The clock could not be compared with the internet's; it says $(date -u '+%Y-%m-%d %H:%M') UTC."
    fi
    return
  fi
  skew=$((now - theirs))
  [ "$skew" -ge 0 ] || skew=$((-skew))
  if [ "$skew" -gt "$MAX_CLOCK_SKEW_S" ]; then
    fix "This server's clock is $((skew / 60)) minutes off, so HTTPS certificates will be refused. Run: sudo timedatectl set-ntp true  and then run this again."
    return
  fi
  ok "clock: right"
  if command -v timedatectl >/dev/null 2>&1 && [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null || echo yes)" != yes ]; then
    note "This server's clock is not kept in time. Run: sudo timedatectl set-ntp true"
  fi
}

# The release to install (--version), or the images an earlier run pinned by digest, which were verified when they were
# pinned and stay until update.sh or a run with --version changes them. For a release, IMAGE and CADDY_IMAGE are named by
# tag here and become the digests cosign verified in verify_images: no other name of an image is ever used.
check_images() {
  if [ -n "$VERSION" ]; then
    IMAGE="ghcr.io/$IMAGE_REPO:v$VERSION"
    CADDY_IMAGE="ghcr.io/$IMAGE_REPO-caddy:v$VERSION"
    ok "version: $VERSION (its images' signatures are checked before they are used)"
    if [ -z "$GHCR_TOKEN_FILE" ] && [ ! -f "$GHCR_TOKEN_DEST" ]; then
      fix "Give the token to read DmzBot's images from ghcr.io (a classic token with read:packages) in a file of root's alone: --ghcr-token-file FILE."
    fi
    return
  fi
  IMAGE=$(env_value DMZ_IMAGE)
  CADDY_IMAGE=$(env_value CADDY_IMAGE)
  case "$IMAGE" in
    *@sha256:*)
      case "$CADDY_IMAGE" in
        *@sha256:*)
          ok "version: the one update.sh pinned here; it stays until update.sh changes it"
          return
          ;;
      esac
      ;;
  esac
  IMAGE=""
  CADDY_IMAGE=""
  fix "Name the version to install with --version X.Y.Z, the release's number."
}

# The installer's own files come only from the copy named: DmzBot publishes none of its own yet (mudança 11).
check_source() {
  [ -n "$SOURCE_ASKED" ] || fix "Name where the installer's files come from with DMZ_INSTALL_SOURCE (file:///path/to/DmzBot or https://…)."
}

preflight() {
  say "Checking this server..."
  check_tools
  check_os
  check_arch
  check_cpus
  check_memory
  check_docker
  check_disk
  check_quota
  check_ports
  check_userns
  check_sandbox
  check_source
  check_images
  if ! command -v curl >/dev/null 2>&1; then
    note "The domain, outbound reach, the clock and the version were not checked, because they need curl."
    return
  fi
  check_dns
  check_outbound
  check_clock
}

install_docker() {
  say "Installing Docker with Docker's official script (get.docker.com)..."
  tmp_docker=$(mktemp)
  curl -fsSL https://get.docker.com -o "$tmp_docker" || fail "Docker's install script could not be downloaded. Check that this server can reach https://get.docker.com, then run this again."
  sh "$tmp_docker" || fail "Docker's install script failed (its output is above). Fix that, then run this again."
  rm -f "$tmp_docker"
  if command -v systemctl >/dev/null 2>&1; then systemctl enable --now docker >/dev/null 2>&1 || true; fi
}

# Docker is the one thing the installer installs for you, and only when you say so: the flag, or yes at the prompt.
offer_docker() {
  if [ "$INSTALL_DOCKER" != 1 ]; then
    answer=n
    if tty_available; then
      printf "%s Install the current Docker now with Docker's official script (get.docker.com)? [Y/n] " "$DOCKER_PROBLEM" >/dev/tty
      read -r answer </dev/tty || answer=n
    fi
    case "$answer" in
      "" | y | Y | yes | Yes) ;;
      *) fail "$DOCKER_PROBLEM Install it with: curl -fsSL https://get.docker.com | sudo sh  and then run this again, or run this again with --install-docker." ;;
    esac
  fi
  install_docker
  FAILED=0
  check_docker
  report_docker_missing
  [ "$FAILED" = 0 ] || fail "Docker still isn't usable after its install. Fix the line above, then run this again."
}

write_file() { # path, with the content on standard input: replaced in one step
  tmp_file=$(mktemp "$1.XXXXXX")
  cat >"$tmp_file"
  chmod "${2:-644}" "$tmp_file"
  mv "$tmp_file" "$1"
}

write_compose() {
  write_file "$INSTALL_DIR/compose.yaml" <<'COMPOSE'
# Written by DmzBot's installer (deploy/install.sh), and written again each time it runs: put your own settings in
# .env beside this file, which the installer keeps. The server only listens on loopback inside its container, and on
# two Unix sockets in the `edge` volume, which Caddy, in its own container, reaches it through. A request on a socket is
# always a remote one to the server. Caddy does not share the server's network: a server that restarted on its own came
# back in a new one, and left Caddy refusing HTTPS in the old one.
name: dmzbot
services:
  dmz:
    image: ${DMZ_IMAGE:?run the installer again}
    restart: unless-stopped
    init: true
    shm_size: 512m
    # Sized by the installer from this server's memory and CPU, in .env (ADR 0005 §1.2); the minimums when .env has none.
    mem_limit: ${DMZ_MEM_LIMIT:-3g}
    cpus: ${DMZ_CPUS:-2}
    pids_limit: ${DMZ_PIDS_LIMIT:-4096}
    volumes:
      - ./data:/data
      - edge:/run/dmzbot
      # The Update server button (update-runner.sh, root's folder): the server leaves a request in the first, reads the
      # outcome in the second.
      - /var/lib/dmzbot-update/request:/run/dmz-update/request
      - /var/lib/dmzbot-update/status:/run/dmz-update/status:ro
      # How the last backup ended (backup.sh writes it): the server warns who manages bots of a failed one.
      - /var/lib/dmzbot-backup/status:/run/dmz-backup:ro
    environment:
      DMZ_PORT: "8799"
      DMZ_WEBHOOK_PORT: "8800"
      DMZ_TUNNEL_SOCKET: /run/dmzbot/http.sock
      DMZ_WEBHOOK_SOCKET: /run/dmzbot/hooks.sock
      DMZ_WEBHOOK_PUBLIC_URL: https://${DOMAIN}
      DMZ_PUBLIC_URL: https://${DOMAIN}
      DMZ_SERVER_NAME: ${DMZ_SERVER_NAME:-${DOMAIN}}
      # Leaves at step 5.2 of 2026-12-14-26: a dead variable after its step 4b.1.
      # Passed only when .env sets them: an empty one would still be set, and Settings' own mail server is used when not.
      DMZ_SIGNIN_SMTP_URL:
      DMZ_SIGNIN_SMTP_FROM:
    # Through Caddy's socket, as Caddy asks: only there the server answers {"ok":true} (Q235), so healthy proves that way in.
    healthcheck:
      test: ["CMD-SHELL", "curl -sf --max-time 4 --unix-socket /run/dmzbot/http.sock http://localhost/api/health | grep -qxF '{\"ok\":true}'"]
      interval: 30s
      timeout: 5s
      retries: 3

  caddy:
    image: ${CADDY_IMAGE:?set CADDY_IMAGE in .env to the edge's image}
    restart: unless-stopped
    mem_limit: ${CADDY_MEM_LIMIT:-256m}
    cpus: ${CADDY_CPUS:-1}
    pids_limit: ${CADDY_PIDS_LIMIT:-256}
    # In the host's network, so that it sees each client's real address, IPv6 too (Docker's proxy shows the bridge's, and
    # the list of addresses and the limit per address would take everyone as one). It reaches the server over the sockets
    # below, which need no network. Nothing is published: ports 80 and 443 are the host's, and its firewall governs them.
    network_mode: host
    # Started with the server, not after it is healthy: Caddy reaches it over the socket
    # whenever it answers, so `up` never waits on the server's health.
    depends_on:
      dmz:
        condition: service_started
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - edge:/run/dmzbot
      - ./caddy/data:/data
      - ./caddy/config:/config

volumes:
  # The two sockets: in memory, made afresh by the server at each start. Not under /data, which every bot's sandbox
  # sees; the sandbox has its own /run.
  edge:
    driver_opts:
      type: tmpfs
      device: tmpfs
      o: mode=1777,size=1m
COMPOSE
}

set_param() { # name value: that one line of install.env, in its place, leaving every other line as the person wrote it
  params_file="$INSTALL_DIR/install.env"
  {
    if [ -f "$params_file" ]; then
      PARAM_KEY="$1" PARAM_LINE="$1=$2" awk 'index($0, ENVIRON["PARAM_KEY"] "=") == 1 { if (!done) print ENVIRON["PARAM_LINE"]; done = 1; next } { print } END { if (!done) print ENVIRON["PARAM_LINE"] }' "$params_file"
    else
      printf '%s=%s\n' "$1" "$2"
    fi
  } | write_file "$params_file" 600
}

unset_param() { # name
  params_file="$INSTALL_DIR/install.env"
  if grep -q "^$1=" "$params_file" 2>/dev/null; then
    { grep -v "^$1=" "$params_file" || true; } | write_file "$params_file" 600
  fi
}

param_value() { # name: its value in install.env, without quotes, or nothing
  [ -r "$INSTALL_DIR/install.env" ] || return 0
  sed -n "s/^$1=//p" "$INSTALL_DIR/install.env" | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

# The install's parameters (install.env, root's alone): what the options said, and the edge's limits when they are not
# set. update.sh reads it and never writes it; every other line stays as the person wrote it.
write_params() {
  set_param DOMAIN "$DOMAIN"
  set_param ACME_EMAIL "$ACME_EMAIL"
  if [ -n "$ALLOWED_IPS_GIVEN" ]; then
    if [ -n "$ALLOWED_IPS" ]; then set_param ALLOWED_IPS "\"$ALLOWED_IPS\""; else unset_param ALLOWED_IPS; fi
  fi
  for limit in $EDGE_LIMIT_DEFAULTS; do
    [ -n "$(param_value "${limit%%=*}")" ] || set_param "${limit%%=*}" "${limit#*=}"
  done
  set_param AGE_RECIPIENT "$AGE_RECIPIENT"
  # The copy command as it was written, byte for byte, in root's own script; install.env names it.
  if [ -n "$COPY_COMMAND_GIVEN" ]; then
    if [ -n "$COPY_COMMAND_FILE" ]; then
      write_file "$INSTALL_DIR/$COPY_SCRIPT_NAME" 700 <"$COPY_COMMAND_FILE"
      set_param BACKUP_COPY_SCRIPT "$INSTALL_DIR/$COPY_SCRIPT_NAME"
    else
      unset_param BACKUP_COPY_SCRIPT
      rm -f "$INSTALL_DIR/$COPY_SCRIPT_NAME"
    fi
  fi
}

fetch_verify() {
  make_folders "$INSTALL_DIR/lib"
  fetch deploy/lib/verify.sh "$INSTALL_DIR/lib/verify.sh"
}

# SECURITY (2026-12-12-09, Task 5): an image is used only by the digest its signature was verified at. Docker signs in to
# ghcr.io with the token (kept for root alone, given on standard input), cosign is installed at its approved version and
# checksum, and each image is checked against this repository's docker.yml at the release's tag. A signature that does
# not check stops the install: there is no other tag, no unsigned digest and no switch. A run that names no version
# keeps the digests an earlier run pinned, which were checked then.
verify_images() {
  [ -n "$VERSION" ] || return 0
  from_repository fetch_verify ||
    fail "The signature checker (deploy/lib/verify.sh) could not be downloaded from ${SOURCE_ASKED:-$REPOSITORY_FILES}. Check this server's outbound HTTPS and run this again. Nothing was started."
  # shellcheck source=SCRIPTDIR/lib/verify.sh
  . "$INSTALL_DIR/lib/verify.sh"
  if [ -n "$GHCR_TOKEN_FILE" ]; then
    ghcr_token_store "$GHCR_TOKEN_FILE" "$GHCR_TOKEN_DEST" || fail "The GHCR token could not be kept (the reason is above). Nothing was started."
  fi
  ghcr_login "$GHCR_TOKEN_DEST" || fail "Docker could not sign in to ghcr.io (the reason is above). Nothing was started."
  cosign_install "$INSTALL_DIR/bin/cosign" || fail "cosign could not be installed (the reason is above). Nothing was started."
  IMAGE=$(image_verify "$INSTALL_DIR/bin/cosign" "$IMAGE" "$VERSION") || fail "DmzBot's server image was not verified (the reason is above), so nothing was started."
  CADDY_IMAGE=$(image_verify "$INSTALL_DIR/bin/cosign" "$CADDY_IMAGE" "$VERSION") || fail "DmzBot's edge image was not verified (the reason is above), so nothing was started."
  note "Both images are signed by this repository's docker.yml at v$VERSION."
}

fetch_edge() {
  make_folders "$INSTALL_DIR/lib"
  fetch deploy/lib/caddyfile.sh "$INSTALL_DIR/lib/caddyfile.sh" &&
    fetch deploy/caddy/Caddyfile.template "$INSTALL_DIR/Caddyfile.template"
}

# The edge (2026-12-12-09): the Caddyfile is written from the repository's one template (deploy/caddy/Caddyfile.template)
# and install.env, with deploy/lib/caddyfile.sh, which update.sh uses too. A parameter it cannot take stops the install
# before the server starts. EDGE_CHANGED says whether a running Caddy must read its file again.
place_edge() {
  from_repository fetch_edge ||
    fail "The edge's Caddyfile template could not be downloaded from ${SOURCE_ASKED:-$REPOSITORY_FILES}. Check this server's outbound HTTPS and run this again."
  note "The edge's Caddyfile template is $SOURCE_NAME."
  write_params
  # shellcheck source=SCRIPTDIR/lib/caddyfile.sh
  . "$INSTALL_DIR/lib/caddyfile.sh"
  caddyfile_write "$INSTALL_DIR/Caddyfile.template" "$INSTALL_DIR/install.env" "$INSTALL_DIR/Caddyfile.next" ||
    fail "The Caddyfile could not be written from $INSTALL_DIR/install.env (the reason is above). Fix that line, or run this again with the option that sets it. Nothing was started."
  chmod 644 "$INSTALL_DIR/Caddyfile.next"
  EDGE_CHANGED=no
  if [ -f "$INSTALL_DIR/Caddyfile" ] && [ "$(cat "$INSTALL_DIR/Caddyfile")" != "$(cat "$INSTALL_DIR/Caddyfile.next")" ]; then EDGE_CHANGED=yes; fi
  mv "$INSTALL_DIR/Caddyfile.next" "$INSTALL_DIR/Caddyfile"
}

# Caddy runs as its image's user (deploy/caddy/Dockerfile): its two folders are handed to that user when they are made.
# Folders that already exist are never touched.
prepare_caddy_folders() {
  if [ -d "$INSTALL_DIR/caddy/data" ] && [ -d "$INSTALL_DIR/caddy/config" ]; then return; fi
  owner=$(docker run --rm --network none --entrypoint id "$CADDY_IMAGE" -u 2>/dev/null || true)
  group=$(docker run --rm --network none --entrypoint id "$CADDY_IMAGE" -g 2>/dev/null || true)
  case "$owner:$group" in
    *[!0-9:]* | : | :* | *:) fail "The edge's image ($CADDY_IMAGE) did not say which user it runs as. Run this again; if it still fails, send us this line." ;;
  esac
  make_folders "$INSTALL_DIR/caddy/data" "$INSTALL_DIR/caddy/config"
  chown "$owner:$group" "$INSTALL_DIR/caddy/data" "$INSTALL_DIR/caddy/config"
}

# The record of who reaches DmzBot's data from this server (2026-12-12-09, Q64; spec "Acesso do operador"): auditd
# records each run of the docker client with its arguments (docker exec and docker compose exec are each one), and the
# journal, where sshd writes each sign-in, is kept on disk for ACCESS_RETENTION. Both stay after --uninstall: they are
# this server's record, not DmzBot's.
place_access_record() {
  # The journal first: systemd-journald switches the kernel's audit off whenever it stops, so a journal restarted after
  # auditd was loaded would leave every docker command unrecorded. The drop-in has it switch audit on again each time it
  # starts (a later restart, an upgrade of systemd), the "-" letting a start go on where audit is locked.
  make_folders "$SYSROOT/etc/systemd" "$SYSROOT/etc/systemd/journald.conf.d" "$SYSROOT/etc/systemd/system" "$SYSROOT/etc/systemd/system/systemd-journald.service.d"
  write_file "$SYSROOT/etc/systemd/journald.conf.d/dmzbot.conf" <<CONF
# Written by DmzBot's installer (deploy/install.sh): the journal, where sshd writes each sign-in, kept on disk.
[Journal]
Storage=persistent
MaxRetentionSec=$ACCESS_RETENTION
SystemMaxUse=$ACCESS_JOURNAL_MAX
CONF
  write_file "$SYSROOT/etc/systemd/system/systemd-journald.service.d/dmzbot-audit.conf" <<CONF
# Written by DmzBot's installer (deploy/install.sh): the journal switches the kernel's audit off when it stops; auditd's record of
# docker commands needs it on.
[Service]
ExecStartPost=-/usr/sbin/auditctl -e 1
CONF
  { systemctl daemon-reload && systemctl restart systemd-journald; } >/dev/null 2>&1 ||
    fail "The journal could not be kept on disk (see: systemctl status systemd-journald)."
  if ! command -v augenrules >/dev/null 2>&1; then
    say "Installing auditd, which records the docker commands run here..."
    { apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -y auditd; } ||
      fail "auditd, which records the docker commands run here, could not be installed (apt-get's message is above). Run: sudo apt-get install -y auditd  and then run this again."
  fi
  docker_client=$(readlink -f "$(command -v docker)")
  make_folders "$SYSROOT/etc/audit" "$SYSROOT/etc/audit/rules.d"
  write_file "$SYSROOT/etc/audit/rules.d/dmzbot.rules" 640 <<RULES
## Written by DmzBot's installer (deploy/install.sh): each run of the docker client, with its arguments.
-w $docker_client -p x -k dmzbot-docker
RULES
  { systemctl enable --now auditd && augenrules --load; } >/dev/null 2>&1 ||
    fail "auditd could not load DmzBot's rule (see: systemctl status auditd)."
}

fetch_backup() {
  fetch deploy/backup.sh "$INSTALL_DIR/backup.sh" 755 &&
    fetch deploy/restore.sh "$INSTALL_DIR/restore.sh" 755
}

# The host's daily backup (2026-12-12-09, Task 7): backup.sh and restore.sh as the repository has them, age to encrypt,
# and a systemd timer that runs backup.sh as root once a day (Persistent: a day the server was off is made up at boot).
place_backup() {
  from_repository fetch_backup ||
    fail "backup.sh and restore.sh could not be downloaded from ${SOURCE_ASKED:-$REPOSITORY_FILES}. Check this server's outbound HTTPS and run this again."
  note "backup.sh and restore.sh are $SOURCE_NAME."
  if ! command -v age >/dev/null 2>&1; then
    say "Installing age, which encrypts the daily backup..."
    { apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -y age; } ||
      fail "age, which encrypts the daily backup, could not be installed (apt-get's message is above). Run: sudo apt-get install -y age  and then run this again."
  fi
  # How each backup ended, for the server's warning: compose.yaml mounts it read-only, and only root writes it.
  make_folders "$SYSROOT/var/lib/dmzbot-backup/status" "$SYSROOT/etc/systemd/system"
  write_file "$SYSROOT/etc/systemd/system/dmzbot-backup.service" <<UNIT
# Written by DmzBot's installer (deploy/install.sh): the host's encrypted backup, run as root.
[Unit]
Description=DmzBot's encrypted backup
Wants=docker.service
After=docker.service
OnFailure=dmzbot-backup-failed.service

[Service]
Type=oneshot
ExecStart=$INSTALL_DIR/backup.sh --dir $INSTALL_DIR
UNIT
  write_file "$SYSROOT/etc/systemd/system/dmzbot-backup-failed.service" <<UNIT
# Written by DmzBot's installer (deploy/install.sh): records a backup that failed, a run cut off before it could included.
[Unit]
Description=DmzBot's record of a failed backup

[Service]
Type=oneshot
ExecStart=$INSTALL_DIR/backup.sh --record-failure
UNIT
  write_file "$SYSROOT/etc/systemd/system/dmzbot-backup.timer" <<UNIT
# Written by DmzBot's installer (deploy/install.sh): DmzBot's backup, once a day.
[Unit]
Description=DmzBot's daily encrypted backup

[Timer]
OnCalendar=daily
RandomizedDelaySec=1h
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  { systemctl daemon-reload && systemctl enable --now dmzbot-backup.timer; } >/dev/null 2>&1 ||
    fail "The daily backup's timer could not be started (see: systemctl status dmzbot-backup.timer)."
}

fetch_health() {
  fetch deploy/health.sh "$INSTALL_DIR/health.sh" 755
}

# A server that stays up as unhealthy is restarted by the host (2026-12-27-72): Compose restarts only a process that
# ends, and no container is given Docker's socket. LogLevelMax keeps a run that finds nothing out of the journal, which
# also holds the record of who signed in by SSH; SyslogLevel keeps in it what the script and Docker print.
place_health() {
  from_repository fetch_health ||
    fail "health.sh could not be downloaded from ${SOURCE_ASKED:-$REPOSITORY_FILES}. Check this server's outbound HTTPS and run this again."
  note "health.sh is $SOURCE_NAME."
  make_folders "$SYSROOT/etc/systemd/system"
  write_file "$SYSROOT/etc/systemd/system/dmzbot-health.service" <<UNIT
# Written by DmzBot's installer (deploy/install.sh): restarts the server when its healthcheck says unhealthy.
[Unit]
Description=DmzBot's watch on the server's healthcheck
After=docker.service

[Service]
Type=oneshot
ExecStart=$INSTALL_DIR/health.sh --dir $INSTALL_DIR
SyslogLevel=notice
LogLevelMax=notice
UNIT
  write_file "$SYSROOT/etc/systemd/system/dmzbot-health.timer" <<UNIT
# Written by DmzBot's installer (deploy/install.sh): the watch on the server's healthcheck, once a minute.
[Unit]
Description=DmzBot's watch on the server's healthcheck, every minute

[Timer]
OnBootSec=5min
OnUnitActiveSec=1min
AccuracySec=5s

[Install]
WantedBy=timers.target
UNIT
  { systemctl daemon-reload && systemctl enable --now dmzbot-health.timer; } >/dev/null 2>&1 ||
    fail "The timer that watches the server's health could not be started (see: systemctl status dmzbot-health.timer)."
}

set_env() { # name value: that one line of .env, leaving every other line as the person wrote it
  env_file="$INSTALL_DIR/.env"
  {
    if [ -f "$env_file" ]; then grep -v "^$1=" "$env_file" || true; fi
    printf '%s=%s\n' "$1" "$2"
  } | write_file "$env_file" 600
}

unset_env() { # name
  env_file="$INSTALL_DIR/.env"
  if grep -q "^$1=" "$env_file" 2>/dev/null; then
    { grep -v "^$1=" "$env_file" || true; } | write_file "$env_file" 600
  fi
}

write_settings() {
  if [ ! -f "$INSTALL_DIR/.env" ]; then
    write_file "$INSTALL_DIR/.env" 600 <<'ENV'
# DmzBot's settings on this server. The installer sets DOMAIN, DMZ_IMAGE, CADDY_IMAGE and COMPOSE_FILE, and DMZ_MEM_LIMIT and
# DMZ_CPUS when they are not set, and keeps every other line.
ENV
  fi
  set_env DOMAIN "$DOMAIN"
  set_env DMZ_IMAGE "$IMAGE"
  set_env CADDY_IMAGE "$CADDY_IMAGE"
  # The server's limits, sized by this server's memory and CPU (check_memory, check_cpus); a value already set is kept.
  # A gigabyte of memory stays with the system and Caddy.
  [ -n "$(env_value DMZ_MEM_LIMIT)" ] || set_env DMZ_MEM_LIMIT "$((memory_mb - 1024))m"
  [ -n "$(env_value DMZ_CPUS)" ] || set_env DMZ_CPUS "$cpus"
  if [ -n "$SMTP_URL_FILE" ]; then
    set_env DMZ_SIGNIN_SMTP_URL "'$SMTP_URL'"
    set_env DMZ_SIGNIN_SMTP_FROM "$SMTP_FROM"
  fi
}

fetch() { # path-in-the-repository destination [mode]: 1 when SOURCE does not have it
  tmp_fetch=$(mktemp "$2.XXXXXX")
  if curl -fsSL --max-time 60 "$SOURCE/$1" -o "$tmp_fetch" 2>/dev/null && [ -s "$tmp_fetch" ]; then
    chmod "${3:-644}" "$tmp_fetch"
    mv "$tmp_fetch" "$2"
    return 0
  fi
  rm -f "$tmp_fetch"
  return 1
}

# The version the downloaded image says it is, as the repository tags it (v1.2.3), or nothing.
image_version() {
  docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.version"}}' "$IMAGE" 2>/dev/null |
    sed -n 's/^v\{0,1\}\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)$/v\1/p' | head -n 1
}

# Tries each place the repository's files may come from, in order: the copy that was asked
# for and nothing else; or the tag of the installed version, then main. Leaves SOURCE_NAME saying which one had them.
from_repository() { # what-to-fetch
  if [ -n "$SOURCE_ASKED" ]; then
    SOURCE=$SOURCE_ASKED
    SOURCE_NAME=$SOURCE_ASKED
    "$1"
    return
  fi
  version=${VERSION:+v$VERSION}
  [ -n "$version" ] || version=$(image_version || true)
  if [ -n "$version" ]; then
    SOURCE="$REPOSITORY_FILES/$version"
    SOURCE_NAME="DmzBot $version's own"
    if "$1"; then return 0; fi
  fi
  SOURCE="$REPOSITORY_FILES/main"
  SOURCE_NAME="the newest in the repository${version:+ ($version has none)}"
  "$1"
}

fetch_update() {
  fetch deploy/update.sh "$INSTALL_DIR/update.sh" 755
}

# update.sh (deploy/update.sh) updates with a backup and a way back; it is this repository's file, placed as it is.
place_update() {
  if from_repository fetch_update; then note "update.sh is $SOURCE_NAME."; fi
}

fetch_runner() {
  fetch deploy/update-runner.sh "$INSTALL_DIR/update-runner.sh" 755
}

data_owner() { # the data folder's user and group, as numbers: the server's container runs as them
  stat -c '%u:%g' "$INSTALL_DIR/data" 2>/dev/null || stat -f '%u:%g' "$INSTALL_DIR/data" 2>/dev/null
}

# The Update server button: update-runner.sh (deploy/update-runner.sh) has systemd run update.sh when the server asks,
# and nothing else. Without it, or without systemd, the app shows the command to run here instead.
place_button() {
  [ -f "$INSTALL_DIR/update.sh" ] || return 0
  if ! from_repository fetch_runner; then
    note "The app cannot update this server: update-runner.sh could not be downloaded. Update it with: sudo $INSTALL_DIR/update.sh"
    return 0
  fi
  button_log=$(mktemp)
  if sh "$INSTALL_DIR/update-runner.sh" --install --dir "$INSTALL_DIR" --user "$(data_owner)" --no-restart >"$button_log" 2>&1; then
    note "The app can update this server: Settings, Updates, Update server."
  else
    reason=$(tail -n 1 "$button_log")
    note "The app cannot update this server${reason:+ ($reason)}. Update it with: sudo $INSTALL_DIR/update.sh"
  fi
  rm -f "$button_log"
}

# The sandbox's host preparation and Compose settings are this repository's own (deploy/box, with its profiles/ folder),
# fetched and used as they are, all four from the same place.
fetch_sandbox() {
  make_folders "$INSTALL_DIR/box" "$INSTALL_DIR/box/profiles"
  fetch deploy/box/prepare-host.sh "$INSTALL_DIR/box/prepare-host.sh" 755 &&
    fetch deploy/box/compose.box.yaml "$INSTALL_DIR/compose.box.yaml" &&
    fetch "deploy/box/profiles/$SECCOMP" "$INSTALL_DIR/box/profiles/$SECCOMP" &&
    fetch "deploy/box/profiles/$APPARMOR_PROFILE.apparmor" "$INSTALL_DIR/box/profiles/$APPARMOR_PROFILE.apparmor"
}

# An image that runs the hardened profile says so in its settings: DMZ_SERVER_IMAGE=1 (DMZ_IMAGE=server in builds from
# before the rename). update.sh's image_has_sandbox reads the same two; scripts/server-installer.test.ts holds them equal.
image_has_sandbox() {
  case "$(docker image inspect -f '{{json .Config.Env}}' "$1" 2>/dev/null || true)" in
    *'"DMZ_SERVER_IMAGE=1"'* | *'"DMZ_IMAGE=server"'*) return 0 ;;
  esac
  return 1
}

# Sets SANDBOX to on once the server will start with the sandbox's settings; stops the install when it cannot.
prepare_sandbox() {
  # compose.nobox.yaml, left by an install that opted out before, stays until .env names other files: removed earlier,
  # a failed download or preparation below would leave .env naming a file that is gone, and every later
  # `docker compose` and update would fail.
  if ! image_has_sandbox "$IMAGE"; then
    # An image from before the sandbox ignores compose.box.yaml's DMZ_BOT_BOX=required: it would run the bots unconfined.
    # Never installed (2026-12-12-09, Q62).
    if install_has_sandbox; then
      # .env already names the new image: the server's container's goes back (running or not), else what .env named
      # before this run, so a later `docker compose up` cannot start the one without the sandbox.
      kept=$(docker inspect -f '{{.Config.Image}}' "$(compose ps -a -q dmz 2>/dev/null | head -n 1)" 2>/dev/null || true)
      [ -n "$kept" ] || kept=$PREVIOUS_IMAGE
      if [ -n "$kept" ]; then set_env DMZ_IMAGE "$kept"; fi
      fail "This install runs its bots in the sandbox, and $IMAGE has none, so it would run them without it. The server was not restarted. Name a version that has the sandbox with --version."
    fi
    fail "$IMAGE has no bots' sandbox, so it would run them without it. Name a version that has the sandbox with --version."
  fi
  if ! from_repository fetch_sandbox; then
    fail "The files that prepare this server for the bots' sandbox could not be downloaded from ${SOURCE_ASKED:-$REPOSITORY_FILES}. Check this server's outbound HTTPS and run this again."
  fi
  say "Preparing this server for the bots' sandbox..."
  note "The sandbox's files are $SOURCE_NAME."
  DMZBOT_OWN_PROJECT="$PROJECT" DMZBOT_PROFILES_DIR="$INSTALL_DIR/box/profiles" sh "$INSTALL_DIR/box/prepare-host.sh" >/dev/null ||
    fail "This server could not be prepared for the bots' sandbox (the reason is above). Fix that and run this again."
  set_env COMPOSE_FILE compose.yaml:compose.box.yaml
  rm -f "$INSTALL_DIR/compose.nobox.yaml"
  SANDBOX=on
}

# The self-check failed: the server it just started is stopped, so it never serves bots outside a sandbox that holds.
sandbox_fail() { # why
  compose_quietly stop dmz || true
  fail "$1 DmzBot was stopped, so no bot runs until this is fixed. To see why: cd $INSTALL_DIR && sudo docker compose start dmz && sudo docker compose exec dmz node dist-server/bot-box/box-check.js --public=none  and send us what it prints. Then run this again."
}

sandbox_field() { # result name: that field of one result of the self-check
  printf '%s' "$1" | sed -n "s/.*\"$2\":\"\([^\"]*\)\".*/\1/p"
}

# The server's own self-check of the sandbox, as a bot meets it. A failed check stops the install unless it is one of
# SANDBOX_WARN_ONLY (or says "severity":"warn" itself); a self-check that gives no answer stops it too.
check_sandbox_runs() {
  [ "$SANDBOX" = on ] || return 0
  say "Checking that the bots' sandbox holds..."
  report=$(compose exec -T dmz node dist-server/bot-box/box-check.js --public=none 2>/dev/null | tr -d '\n' || true)
  case "$report" in
    *'"box":"bwrap"'*'"results":[{'*) ;;
    *) sandbox_fail "DmzBot's bots' sandbox gave no answer to its self-check, so bots may not be separated from the server." ;;
  esac
  case "$report" in
    *'"id":"config-hidden","ok":true'*) ;;
    *) sandbox_fail "DmzBot's sandbox self-check did not show that a bot cannot read the server's settings (config-hidden), so bots are not safely separated from the server." ;;
  esac
  stopping=""
  set -f
  old_ifs=$IFS
  IFS='
'
  for result in $(printf '%s' "$report" | sed 's/},{/}\
{/g' | grep '"ok":false' || true); do
    IFS=$old_ifs
    id=$(sandbox_field "$result" id)
    detail=$(sandbox_field "$result" detail)
    severity=$(sandbox_field "$result" severity)
    if [ -z "$severity" ]; then
      severity=must
      case " $SANDBOX_WARN_ONLY " in *" $id "*) [ -z "$id" ] || severity=warn ;; esac
    fi
    if [ "$severity" = warn ]; then
      note "The sandbox's self-check did not pass $id${detail:+ ($detail)}, a check that only warns: bots are still kept from the server's settings and keys."
    else
      stopping="$stopping ${id:-an unnamed check}${detail:+ ($detail)},"
    fi
  done
  IFS=$old_ifs
  set +f
  if [ -z "$stopping" ]; then
    case "$report" in
      *'"failed":[]'*) ;;
      *) case "$report" in *'"ok":false'*) ;; *) stopping=" checks it did not name," ;; esac ;;
    esac
  fi
  [ -z "$stopping" ] || sandbox_fail "DmzBot's bots' sandbox failed its self-check:${stopping%,}. Bots are not safely separated from the server."
  say "The bots' sandbox is on: a bot cannot read the server's settings, keys or database, or other bots' work folders."
  note "Bots on this server share one home folder for their AI engines, so a bot can read what other bots' engines keep there (their conversation history and settings), and the bots' web browser runs outside the sandbox. Give sign-ins to this server only to people who may see each other's bots' work."
}

# A new data folder is handed to the user the image runs as. A folder that already exists is never touched.
prepare_data() {
  if [ -d "$INSTALL_DIR/data" ]; then return; fi
  owner=$(docker run --rm --network none --entrypoint id "$IMAGE" -u 2>/dev/null || true)
  group=$(docker run --rm --network none --entrypoint id "$IMAGE" -g 2>/dev/null || true)
  case "$owner:$group" in
    *[!0-9:]* | : | :* | *:) fail "The DmzBot image did not say which user it runs as. Run this again; if it still fails, send us this line." ;;
  esac
  mkdir -m 700 "$INSTALL_DIR/data"
  chown "$owner:$group" "$INSTALL_DIR/data"
}

# Puts the data folder on its own file system (check_quota sized it): an ext4 image, or DATA_DISK when named, mounted by
# a systemd unit that Docker waits for at boot, so the server never starts on the bare folder beneath. A folder already
# mounted is left as it is; one with files and no mount stops the install, and nothing is moved.
prepare_data_volume() {
  data="$INSTALL_DIR/data"
  if mountpoint -q "$data" 2>/dev/null; then return; fi
  if [ -n "$(find "$data" -mindepth 1 -maxdepth 1 2>/dev/null | head -n 1)" ]; then
    fail "$data has files and is not on a file system of its own. Nothing was moved: move them out, or empty the folder, and run this again."
  fi
  owner=$(data_owner)
  disk=${DATA_DISK:-$(env_value DATA_DISK)}
  if [ -n "$disk" ]; then
    what=$disk options=defaults
    mkfs.ext4 -q -F -m 0 -L dmzbot-data "$disk" || fail "DATA_DISK=$disk could not be formatted (the message is above). Nothing else was changed."
    set_env DATA_DISK "$disk"
  else
    what=$DATA_IMAGE options=loop
    image="$SYSROOT$DATA_IMAGE"
    # An image from an earlier run is kept as it is: its size is the one written in .env.
    if [ ! -f "$image" ]; then
      mkdir -p "$(dirname "$image")"
      chmod 700 "$(dirname "$image")"
      fallocate -l "${QUOTA_GB}G" "$image" || fail "The data's file system ($DATA_IMAGE, $QUOTA_GB GB) could not be made (the message is above)."
      chmod 600 "$image"
      mkfs.ext4 -q -F -m 0 -L dmzbot-data "$image" || fail "The data's file system ($DATA_IMAGE) could not be formatted (the message is above)."
    fi
    set_env DATA_QUOTA_GB "$QUOTA_GB"
  fi
  unit=$(systemd-escape --path --suffix=mount "$data")
  make_folders "$SYSROOT/etc/systemd/system" "$SYSROOT/etc/systemd/system/docker.service.d"
  write_file "$SYSROOT/etc/systemd/system/$unit" <<UNIT
# Written by DmzBot's installer (deploy/install.sh): DmzBot's data on a file system of its own (DATA_QUOTA_GB).
[Unit]
Description=DmzBot's data folder
Before=docker.service

[Mount]
What=$what
Where=$data
Type=ext4
Options=$options

[Install]
WantedBy=multi-user.target
UNIT
  write_file "$SYSROOT/etc/systemd/system/docker.service.d/dmzbot-data.conf" <<CONF
# Written by DmzBot's installer (deploy/install.sh): Docker starts DmzBot only once its data folder is mounted.
[Unit]
RequiresMountsFor=$data
CONF
  { systemctl daemon-reload && systemctl enable --now "$unit"; } >/dev/null 2>&1 ||
    fail "The data's file system could not be mounted on $data (see: systemctl status $unit)."
  chown "$owner" "$data"
  chmod 700 "$data"
}

wait_healthy() {
  waited=0
  while [ "$waited" -lt "$HEALTH_WAIT_S" ]; do
    container=$(compose ps -q dmz 2>/dev/null | head -n 1 || true)
    if [ -n "$container" ] && [ "$(docker inspect --format '{{.State.Health.Status}}' "$container" 2>/dev/null || true)" = healthy ]; then return 0; fi
    sleep 5
    waited=$((waited + 5))
  done
  return 1
}

# Through Caddy, the server in server mode answers its health with {"ok":true} and nothing else (Q235): what it tells its
# own machine names the app and its pid, so an answer that only names DmzBot is not the edge reaching it.
https_answers() {
  [ "$(curl -fsS --max-time 10 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/health" 2>/dev/null)" = '{"ok":true}' ]
}

wait_https() {
  waited=0
  while [ "$waited" -lt "$HTTPS_WAIT_S" ]; do
    if https_answers; then return 0; fi
    sleep 5
    waited=$((waited + 5))
  done
  return 1
}

# An install's folder, or its data, that others may write to (made by hand, or by an installer before this one) is closed
# to them: root runs what is in it.
close_to_others() { # folder, judged where a link to it leads
  if [ -n "$(find -H "$1" -prune \( -perm -020 -o -perm -002 \) 2>/dev/null)" ]; then
    chmod go-w "$1"
    note "$1 could be changed by others on this server; now only its owner can change it."
  fi
}

# A new folder is made 755; one that is there keeps its own mode, only closed to others when it was open (a folder its
# owner made 700 stays 700).
make_folders() { # folder...
  for folder in "$@"; do
    if [ -d "$folder" ]; then close_to_others "$folder"; else install -d -m 755 "$folder"; fi
  done
}

install_server() {
  say ""
  say "Installing DmzBot in $INSTALL_DIR..."
  if [ -d "$INSTALL_DIR/data" ]; then close_to_others "$INSTALL_DIR/data"; fi
  make_folders "$INSTALL_DIR" "$INSTALL_DIR/caddy"
  PREVIOUS_IMAGE=$(env_value DMZ_IMAGE)
  verify_images
  write_compose
  write_settings
  say "Downloading DmzBot..."
  compose_quietly pull -q || fail "DmzBot could not be downloaded (Docker's message is above). Check this server's outbound HTTPS, then run this again."
  place_update
  prepare_sandbox
  place_edge
  prepare_data
  prepare_data_volume
  prepare_caddy_folders
  place_button
  place_access_record
  place_backup
  place_health
  say "Starting DmzBot..."
  compose_quietly up -d --remove-orphans || fail "DmzBot could not be started (Docker's message is above). Fix that, then run this again."
  # Caddy runs with its admin API off, so it reads a new Caddyfile only when it starts.
  if [ "$EDGE_CHANGED" = yes ]; then
    compose_quietly restart caddy || fail "Caddy could not be restarted with its new Caddyfile (Docker's message is above). Fix that, then run this again."
  fi
  wait_healthy || fail "DmzBot started but did not report healthy within $HEALTH_WAIT_S seconds. Its log: cd $INSTALL_DIR && sudo docker compose logs dmz --tail 50"
  check_sandbox_runs
  say "Waiting for the HTTPS certificate of $DOMAIN..."
  wait_https || fail "DmzBot is running, but https://$DOMAIN did not answer within $HTTPS_WAIT_S seconds, usually because the certificate could not be issued. Check that $DOMAIN points at this server and that ports 80 and 443 are open in your provider's firewall, then run this again. Caddy's reason: cd $INSTALL_DIR && sudo docker compose logs caddy --tail 30"
}

# The first owner (2026-12-12-09, E2; ADR 0016 §1.3): `dmzbot owner create` makes their one-time setup link, which
# works for one hour. The only way in for the first admin: no pair, no list of addresses. The link goes only to a
# terminal: in a log, it would let whoever reads it become the owner. Without --owner-email (a later run), the way back in.
first_owner() {
  owner_command="cd $INSTALL_DIR && sudo docker compose exec dmz dmzbot owner create --email $OWNER_EMAIL"
  recover_command="cd $INSTALL_DIR && sudo docker compose exec dmz dmzbot owner recover"
  if [ -z "$OWNER_EMAIL" ]; then
    say "To get back in as the owner: $recover_command"
    return
  fi
  if [ ! -t 1 ]; then
    say "To give the first owner, $OWNER_EMAIL, their sign-in link, run this on this server and open the link it prints:"
    say "  $owner_command"
    say "(The link is not made here because this output is not a terminal: a log must not hold a link that signs in as the owner.)"
    return
  fi
  owner_errors=$(mktemp)
  if made=$(compose exec -T dmz dmzbot owner create --email "$OWNER_EMAIL" 2>"$owner_errors"); then
    rm -f "$owner_errors"
    link=$(printf '%s\n' "$made" | grep -F "https://$DOMAIN/" | head -n 1 || true)
    [ -n "$link" ] || fail "DmzBot is running, but owner create printed no link for $DOMAIN. Make it with: $owner_command"
    say "The first owner, $OWNER_EMAIL, signs in with this link. It works once, for one hour, and is shown only here:"
    say "  $link"
  else
    why=$(head -n 1 "$owner_errors")
    rm -f "$owner_errors"
    case "$why" in
      *"already has an owner"*) say "This server already has an owner. To get back in as the owner: $recover_command" ;;
      *) fail "DmzBot is running, but the first owner's link could not be made ($why). Make it with: $owner_command" ;;
    esac
  fi
}

finish() {
  say ""
  say "DmzBot is running at https://$DOMAIN"
  say ""
  first_owner
  if [ -n "$(env_value DMZ_SIGNIN_SMTP_URL)" ]; then
    say "Sign-in codes are sent through the mail server in .env."
  else
    say "No mail server was given for the sign-in codes: the owner sets one at https://$DOMAIN/configurar."
  fi
  say ""
  say "The data is backed up every day, encrypted, to $BACKUP_DIR (see: systemctl list-timers dmzbot-backup.timer)."
  say "To restore one, with the private key brought only for it: sudo $INSTALL_DIR/restore.sh FILE --identity-file -"
  say "Each SSH sign-in is kept in the journal for $ACCESS_RETENTION_SAID (journalctl -u ssh), and auditd records every docker command run on this server (sudo ausearch -if /var/log/audit/audit.log -k dmzbot-docker -i)."
  say ""
  if [ -x "$INSTALL_DIR/update.sh" ]; then
    say "To update later, with a backup first and a way back:  sudo $INSTALL_DIR/update.sh"
  else
    say "To update later, run this command again."
  fi
  say ""
  say "Settings: $INSTALL_DIR/install.env and $INSTALL_DIR/.env    Your data: $INSTALL_DIR/data    Run this command again to repair."
}

run_install() {
  need_root "--domain ${DOMAIN:-bots.example.com}"
  if [ -z "$DOMAIN" ]; then DOMAIN=$(param_value DOMAIN); fi
  if [ -z "$DOMAIN" ]; then DOMAIN=$(env_value DOMAIN); fi
  [ -n "$DOMAIN" ] || fail "Say which name people will open, like this: $(command_line '--domain bots.example.com --acme-email ops@example.com --age-recipient age1… --owner-email owner@example.com')"
  if [ -z "$ACME_EMAIL" ]; then ACME_EMAIL=$(param_value ACME_EMAIL); fi
  [ -n "$ACME_EMAIL" ] || fail "Say which e-mail the HTTPS certificates are registered with, like this: $(command_line "--domain $DOMAIN --acme-email ops@example.com")"
  if [ -z "$AGE_RECIPIENT" ]; then AGE_RECIPIENT=$(param_value AGE_RECIPIENT); fi
  [ -n "$AGE_RECIPIENT" ] || fail "Say which age public key the daily backup is encrypted to (age-keygen prints it; keep the private key off this server), like this: $(command_line "--domain $DOMAIN --acme-email $ACME_EMAIL --age-recipient age1…")"
  if [ ! -f "$INSTALL_DIR/install.env" ] && [ -z "$OWNER_EMAIL" ]; then
    fail "Say who the server's first owner is, by the e-mail they will sign in with, like this: $(command_line "--domain $DOMAIN --acme-email $ACME_EMAIL --age-recipient age1… --owner-email owner@example.com")"
  fi
  preflight
  if [ "$FAILED" != 0 ]; then
    report_docker_missing
    fail "This server is not ready: fix the $FAILED line(s) marked FIX above, then run this again. Nothing was changed."
  fi
  if [ "$DOCKER_STATE" = missing ]; then offer_docker; fi
  install_server
  finish
}

run_check() {
  if [ -z "$DOMAIN" ]; then DOMAIN=$(env_value DOMAIN); fi
  preflight
  report_docker_missing
  if [ "$FAILED" != 0 ]; then
    fail "This server is not ready: fix the $FAILED line(s) marked FIX above. Nothing was changed."
  fi
  say ""
  say "This server is ready for DmzBot. Nothing was changed."
}

# Stops the server and removes its containers. The data, the settings and the certificates stay where they are.
run_uninstall() {
  need_root --uninstall
  [ -f "$INSTALL_DIR/compose.yaml" ] || fail "DmzBot isn't installed in $INSTALL_DIR, so there is nothing to stop."
  command -v docker >/dev/null 2>&1 || fail "Docker isn't installed here, so DmzBot isn't running. Your data is in $INSTALL_DIR/data."
  say "Stopping DmzBot..."
  if [ -f "$INSTALL_DIR/health.sh" ]; then
    systemctl disable --now dmzbot-health.timer >/dev/null 2>&1 ||
      say "The watch on the server's health could not be turned off: sudo systemctl disable --now dmzbot-health.timer"
  fi
  compose_quietly down --remove-orphans || fail "DmzBot could not be stopped (Docker's message is above)."
  if [ -f "$INSTALL_DIR/update-runner.sh" ]; then sh "$INSTALL_DIR/update-runner.sh" --remove --dir "$INSTALL_DIR" >/dev/null 2>&1 || true; fi
  if [ -f "$INSTALL_DIR/backup.sh" ]; then
    if systemctl disable --now dmzbot-backup.timer >/dev/null 2>&1; then
      say "The daily backup is off; the backups made are kept in $BACKUP_DIR."
    else
      say "The daily backup could not be turned off: sudo systemctl disable --now dmzbot-backup.timer"
    fi
  fi
  say "DmzBot is stopped and its containers are removed."
  say "Your data is kept in $INSTALL_DIR/data, your settings in $INSTALL_DIR/.env and the HTTPS certificates in $INSTALL_DIR/caddy."
  say "To start it again: $(command_line "--domain $(env_value DOMAIN)")"
  say "This command never deletes your data. To delete it yourself: sudo rm -rf $INSTALL_DIR"
  # The host preparation is taken back: the two profiles go, unless a container still runs under them (a connector's).
  if [ -f "$INSTALL_DIR/box/prepare-host.sh" ] && [ -f "$SYSROOT/etc/dmzbot/$SECCOMP" ]; then
    sh "$INSTALL_DIR/box/prepare-host.sh" --remove || say "The sandbox's profiles could not be removed: /etc/dmzbot/$SECCOMP and /etc/apparmor.d/$APPARMOR_PROFILE."
  fi
  if [ -n "$(docker ps -aq --filter name=dmzbot-connector 2>/dev/null || true)" ]; then
    say "This server is still connected to DmzBot. To disconnect it, run the uninstall command DmzBot shows for the connector."
  fi
}

main() {
  # SECURITY: what this makes in the install's folder is run by root later (compose.yaml, update.sh), so its modes are
  # set here and by each write, never left to the caller's umask: a root shell with umask 000 would make them writable
  # by everyone on the server.
  umask 022
  settings
  parse "$@"
  case "$MODE" in
    check) run_check ;;
    uninstall) run_uninstall ;;
    *) run_install ;;
  esac
}

main "$@"
