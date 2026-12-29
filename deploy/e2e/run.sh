#!/usr/bin/env bash
# DmzBot's installer (deploy/install.sh) on a stock Ubuntu 24.04 or 22.04 host with Docker, run as a person runs it, over this
# checkout's own images, which the workflow builds and serves from a registry on the runner (2026-12-12-09, Task 8).
#
# What it proves, in this order:
#   - the install comes from a PACKAGE, the files of deploy/ the installer downloads, put in a folder as a release would
#     hold them; and from images signed: an image nobody signed is refused with nothing started, and the signed ones are
#     pinned by the digest that was verified. The signing is the e2e's own (deploy/e2e/signing.sh explains how, and why
#     no setting of deploy/ is needed for it);
#   - the first owner is made by the link `owner create` prints, sets a password and a code mailed to a mailbox inside the
#     server's container (deploy/e2e/mailbox.cjs, on its loopback), and then signs in with the password: a real session,
#     through Caddy, whose cookie has the __Host- prefix. The name ends in .internal, so Caddy issues a certificate of its own
#     CA at once and the e2e trusts that CA;
#   - the edge: the list of IPs (in IPv4 and IPv6, so Caddy sees the real address), the limit on the identity's writes,
#     the WAF by route, ordinary messages reaching a hook (deploy/e2e/hook-bodies.json), HSTS, an X-Forwarded-For that is
#     forged and ignored, and the event stream, authenticated and with no WAF, through Caddy;
#   - the bots' sandbox on, required and holding; the data in a file system of its own, whose ceiling holds, with the warning
#     at 80 % and the upload refused at 95 %;
#   - HTTPS back after each way the server restarts; the host's backup, and the restore that ends every session; an update
#     with the way back, and the refusals; the record of `docker exec` in the host's audit log; uninstall and install again.
# It uses only the dmzbot commands the VM has: owner create and recover, identity audit verify, token create, doctor, config
# backups and restore, browser install and status. Runs on Ubuntu 22.04 and 24.04.
#   E2E_REPO=localhost:5000/dmzbot OUT=<evidence folder> bash deploy/e2e/run.sh
# E2E_REPO holds the server image at v0.0.1 to v0.0.5 (the workflow builds them) and E2E_REPO-caddy the edge's.
# shellcheck disable=SC2024 # the evidence files are the runner's, not root's; what root alone may read goes through sudo cat
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
E2E_ROOT=$ROOT
# shellcheck source=deploy/e2e/signing.sh
. "$ROOT/deploy/e2e/signing.sh"
OUT=${OUT:-$(mktemp -d)}
mkdir -p "$OUT"
if [ "${E2E_REPO:-}" != "$E2E_REGISTRY/dmzbot" ]; then
  echo "FAILED: E2E_REPO must be $E2E_REGISTRY/dmzbot, which holds this checkout's server image at the versions below; the workflow builds and serves it" >&2
  exit 1
fi
# The versions: 1 is installed, 2 is updated to, 3 has no bots' sandbox, 4's server image was never signed and 5's edge image
# was never signed.
V1=0.0.1 V2=0.0.2 V3=0.0.3 V4=0.0.4 V5=0.0.5
DOMAIN=installer-e2e.internal
DIR=/opt/dmzbot
OWNER_EMAIL=owner@example.com
OWNER_PASSWORD=Pelican-Orbit-7-Lantern-Quartz
WORK=$(mktemp -d)
chmod 700 "$WORK"
STAGE=$WORK/package
AS_ROOT=(sudo)
SETTINGS=(DMZ_INSTALL_SKIP_DNS=1 DMZ_INSTALL_HTTPS_WAIT_S=20 "DMZ_INSTALL_SOURCE=file://$STAGE" DATA_QUOTA_GB=10)
# Under umask 000, as a root shell may have it: what the installer makes must not take its modes from there.
UMASK_000=(sh -c "umask 000; exec sh \"\$0\" \"\$@\"")
# The installer that runs is the package's copy (e2e_stage_package), which differs from deploy/install.sh in two lines.
INSTALL=("${AS_ROOT[@]}" env "${SETTINGS[@]}" "${UMASK_000[@]}" "$STAGE/deploy/install.sh")
GHCR_TOKEN_FILE=$WORK/ghcr-token
SMTP_URL_FILE=$WORK/smtp-url
AGE_KEY=$WORK/age.key
CA=$OUT/caddy-root.crt
JAR=$WORK/owner.jar
OS_VERSION=$(sed -n 's/^VERSION_ID="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' /etc/os-release)
# The clients the edge tests come from: addresses of this host (loopback carries a few more), so the source Caddy sees is the
# one the request was made from; Docker would show it the bridge's gateway otherwise.
CLIENT4_OK=198.51.100.7 CLIENT4_OTHER=198.51.100.8
SERVER6=fd00:e2e::1 CLIENT6_OK=fd00:e2e::7 CLIENT6_OTHER=fd00:e2e::8

as_root() { sudo "$@"; }
step() { printf '\n== %s\n' "$*"; }
fail() {
  printf 'FAILED: %s\n' "$*" >&2
  as_root docker compose --project-directory "$DIR" logs --tail 80 >"$OUT/compose.log" 2>&1 || true
  cosign_calls >"$OUT/cosign-calls.log" 2>/dev/null || true
  if [ -f "$DIR/compose.box.yaml" ]; then
    echo "the sandbox self-check, as it is now:"
    (cd "$DIR" && sudo docker compose exec -T dmz node dist-server/bot-box/box-check.js --public=none 2>&1 | tee "$OUT/box-check-failed.txt" | head -c 6000) || true
    (cd "$DIR" && sudo docker compose logs dmz 2>&1 | grep -E "bot box|server profile|local requests" | tail -n 10) || true
  fi
  exit 1
}
cosign_calls() { sudo cat "$E2E_COSIGN_DIR/calls.log"; }
contains() { # file words what
  grep -qF -- "$2" "$1" || fail "$3: $(tail -n 20 "$1")"
}
# The edge is in the host's network: ports 80 and 443 are held by the Caddy of this install, which the host's own list of
# listeners says by process (not a proxy of Docker's, not anything else), and Docker publishes nothing.
edge_listens() {
  local edge_pid port listening
  edge_pid=$(sudo docker inspect -f '{{.State.Pid}}' "$(cd "$DIR" && sudo docker compose ps -q caddy)")
  for port in 80 443; do
    listening=$(sudo ss -Hltnp "sport = :$port")
    grep -q "pid=$edge_pid," <<<"$listening" || fail "port $port is not held by the Caddy of this install (process $edge_pid): $listening"
    grep -q docker-proxy <<<"$listening" && fail "port $port is held through Docker's proxy"
  done
  [ -z "$(sudo docker port "$(cd "$DIR" && sudo docker compose ps -q caddy)")" ] || fail "Docker publishes ports of the edge"
}
compose_exec() { (cd "$DIR" && sudo docker compose exec -T dmz "$@"); }
box_check() { compose_exec node dist-server/bot-box/box-check.js --public=none "$@"; }
healthy_again() {
  local _
  for _ in $(seq 1 60); do
    [ "$(sudo docker inspect --format '{{.State.Health.Status}}' "$(cd "$DIR" && sudo docker compose ps -q dmz)" 2>/dev/null)" = healthy ] && return 0
    sleep 3
  done
  fail "the server did not become healthy again"
}

# The folders above the install, as the Update server button checks them (update-runner.sh): a fresh Ubuntu server has
# / and /opt root's and closed to others. A CI image may not; it is set as a server has it, never the check weakened.
prepare_like_a_server() {
  stat -c '%U:%G %a %n' / /opt /srv 2>/dev/null || true
  getfacl -p / /opt /srv 2>/dev/null || true
  for folder in / /opt /srv; do
    [ -d "$folder" ] || continue
    # A default ACL hands new folders under it modes no umask decides; a server has none.
    acl=$(getfacl -p "$folder" 2>/dev/null || true)
    if grep -q '^default:' <<<"$acl"; then
      echo "CI host: $folder has a default ACL; removed, as on a server"
      sudo setfacl -b "$folder"
    fi
    if [ "$(stat -c %u "$folder")" != 0 ] || [ $((8#$(stat -c %a "$folder") & 8#022)) != 0 ]; then
      echo "CI host: $folder is $(stat -c '%U:%G %a' "$folder"); made root's and closed to others, as on a server"
      sudo chown root:root "$folder" && sudo chmod go-w "$folder"
    fi
  done
}
# GitHub's hosted runners sometimes start with a service of the image on port 443 (outbound-proxy, seen 2026-12-17), which
# a fresh server has not. Only there, it is stopped for this run and started again at the end; the installer's own check
# is never weakened. Anything that is not a service ends the run saying so. A service the runner's network goes through
# (egress-outbound-proxy on 127.0.0.2:443, seen 2026-12-18) starts again at once: on that runner the installer's checks run,
# must name the port when something listens on it as they run (the service started again may not yet), and the run stops
# before the real install, with a warning (decisions.md#porta-443-no-ci, decisions.md#e2e-porta-443-religada).
STOPPED_UNITS=()
HOST_KEEPS_PORT=""
start_stopped_units() {
  local unit
  for unit in "${STOPPED_UNITS[@]}"; do sudo systemctl start "$unit" || echo "CI host: $unit did not start again"; done
}
free_the_ports() {
  local port line pid unit
  [ "${GITHUB_ACTIONS:-}" = true ] && [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] || return 0
  for port in 80 443; do
    line=$(sudo ss -Hltnp "sport = :$port" | head -n 1)
    [ -n "$line" ] || continue
    echo "CI host: port $port is taken: $line"
    pid=$(printf '%s' "$line" | sed -n 's/.*pid=\([0-9]*\).*/\1/p')
    unit=$(ps -o unit= -p "${pid:-0}" 2>/dev/null | tr -d ' ' || true)
    case "$unit" in
      docker.service | containerd.service | "" | -) fail "port $port is taken on this CI host by something that is not a service of its own" ;;
      *.service) ;;
      *) fail "port $port is taken on this CI host by $unit, which is not a service" ;;
    esac
    systemctl status --no-pager --lines 0 "$unit" || true
    sudo systemctl stop "$unit"
    [ -z "$(sudo ss -Hltn "sport = :$port")" ] || { sudo systemctl start "$unit"; fail "port $port is still taken after $unit stopped"; }
    if ! curl -sS -o /dev/null --retry 3 --retry-all-errors --max-time 15 https://api.github.com/; then
      sudo systemctl start "$unit" || fail "this CI host has no network without $unit, which did not start again"
      curl -sS -o /dev/null --retry 3 --retry-all-errors --max-time 15 https://api.github.com/ || fail "this CI host has no network even with $unit again"
      HOST_KEEPS_PORT=$port
      echo "::warning::CI host: its network goes through $unit on port $port, so this run checks the installer and does not install"
      continue
    fi
    STOPPED_UNITS+=("$unit")
    echo "CI host: $unit stopped for this run, as a server has port $port free"
  done
}
cleanup() {
  start_stopped_units
  sudo ip addr del "$CLIENT4_OK/32" dev lo 2>/dev/null || true
  sudo ip addr del "$CLIENT4_OTHER/32" dev lo 2>/dev/null || true
  sudo ip -6 addr del "$SERVER6/128" dev lo 2>/dev/null || true
  sudo ip -6 addr del "$CLIENT6_OK/128" dev lo 2>/dev/null || true
  sudo ip -6 addr del "$CLIENT6_OTHER/128" dev lo 2>/dev/null || true
  sudo shred -u "$AGE_KEY" 2>/dev/null || true
  rm -rf "$WORK"
}
prepare_like_a_server
trap cleanup EXIT
free_the_ports
echo "host: Ubuntu $OS_VERSION, kernel $(uname -r)"
for f in /proc/sys/kernel/apparmor_restrict_unprivileged_userns /proc/sys/user/max_user_namespaces /proc/sys/kernel/unprivileged_userns_clone; do echo "$f: $(cat "$f" 2>/dev/null || echo absent)"; done
# As a stock Ubuntu 24.04 server has it; a CI runner may relax it. 22.04 has no such setting.
if [ -e /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]; then sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=1; fi

step "what the install is given: the package, the signer, the token, the mail server and the backup's key"
# age comes from Ubuntu's own archive, as the installer takes it; the key pair is made here and the private half never
# leaves $WORK (the installer is given the public one, and is refused a private one).
sudo apt-get update -qq >/dev/null && sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq age >/dev/null
age-keygen -o "$AGE_KEY" 2>/dev/null
RECIPIENT=$(age-keygen -y "$AGE_KEY")
printf '%s\n' ghp_e2e_token_only_for_this_run >"$GHCR_TOKEN_FILE"
# The mail server is the mailbox inside the server's container, on its loopback.
printf '%s\n' "smtp://127.0.0.1:2525" >"$SMTP_URL_FILE"
chmod 600 "$GHCR_TOKEN_FILE" "$SMTP_URL_FILE"
e2e_signing_setup
e2e_stage_package "$STAGE"
# The edge's image, then the server's: signed for the version each one is at, as docker.yml's publish job signs them.
for version in $V1 $V2 $V3; do e2e_sign "$E2E_REPO:v$version" "$version" || fail "could not sign the server image at $version"; done
e2e_sign "$E2E_REPO:v$V5" "$V5" || fail "could not sign the server image at $V5"
for version in $V1 $V3 $V4; do e2e_sign "$E2E_REPO-caddy:v$version" "$version" || fail "could not sign the edge image at $version"; done
echo "signed: the server at $V1, $V2, $V3 and $V5; the edge at $V1, $V3 and $V4; never signed: the server at $V4 and the edge at $V5"
COMMON=(--acme-email e2e@example.com --age-recipient "$RECIPIENT" --owner-email "$OWNER_EMAIL" --smtp-url-file "$SMTP_URL_FILE" --smtp-from codes@example.com --ghcr-token-file "$GHCR_TOKEN_FILE")

# ---- the install ----------------------------------------------------------------------------------------------------------
# No certificate can be issued for a made-up name by a public CA, and Caddy's own CA is not trusted by the installer's
# curl: the install must stop there, with the server up, and say so. The e2e trusts that CA afterwards.
install_run() { # evidence-file, then the installer's arguments
  local status=0 file=$1
  shift
  "${INSTALL[@]}" "$@" --domain "$DOMAIN" >"$file" 2>&1 || status=$?
  cat "$file"
  [ "$status" = 1 ] || fail "the install exited $status, not 1"
  contains "$file" "DmzBot is running, but https://$DOMAIN did not answer within 20 seconds" "the install did not end at the certificate"
  [ "$(sudo docker inspect --format '{{.State.Health.Status}}' "$(cd "$DIR" && sudo docker compose ps -q dmz)")" = healthy ] || fail "the server is not healthy"
}
fetch_ca() {
  local _
  for _ in $(seq 1 60); do
    if sudo test -s "$DIR/caddy/data/caddy/pki/authorities/local/root.crt"; then
      sudo cat "$DIR/caddy/data/caddy/pki/authorities/local/root.crt" >"$CA"
      return 0
    fi
    sleep 2
  done
  fail "Caddy made no certificate authority of its own"
}
web() { curl -sS --cacert "$CA" --resolve "$DOMAIN:443:127.0.0.1" "$@"; }
code_of() { web -o /dev/null -w '%{http_code}' --max-time 10 "$@"; }
# HTTPS through Caddy, with its own CA's certificate: the server's health answers {"ok":true}, which only the edge's socket
# gets (Q235), and a request with no session is refused: a request through Caddy is a remote one, never a local one.
through_caddy() { # what happened
  local _ answer code
  for _ in $(seq 1 60); do
    answer=$(web --max-time 5 "https://$DOMAIN/api/health" 2>/dev/null || true)
    code=$(code_of "https://$DOMAIN/api/bots" 2>/dev/null || true)
    if [ "$answer" = '{"ok":true}' ] && { [ "$code" = 401 ] || [ "$code" = 403 ]; }; then
      echo "HTTPS through Caddy answers after: $1"
      return 0
    fi
    sleep 2
  done
  (cd "$DIR" && sudo docker compose ps) || true
  fail "HTTPS through Caddy did not come back after: $1"
}
install_until_https() { # evidence-file, then the installer's arguments
  install_run "$@"
  [ -s "$CA" ] || fetch_ca
  [ "$(compose_exec curl -sf --unix-socket /run/dmzbot/http.sock http://localhost/api/health || true)" = '{"ok":true}' ] || fail "the server does not answer on the edge's socket"
  [ "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 -H "Host: $DOMAIN" http://127.0.0.1/)" = 308 ] || fail "Caddy does not redirect port 80 to HTTPS"
  through_caddy "the install"
  edge_listens
}
env_has() { sudo grep -qxF -- "$1" "$DIR/.env"; }
env_get() { sudo sed -n "s/^$1=//p" "$DIR/.env" | tail -n 1; }

step "the checks alone, with a name that points nowhere: one thing to fix, nothing changed"
status=0
containers_before=$(sudo docker ps -aq | sort)
kept_listener=""
[ -z "$HOST_KEEPS_PORT" ] || kept_listener=$(sudo ss -Hltn "sport = :$HOST_KEEPS_PORT")
# Without DMZ_INSTALL_SKIP_DNS: the record is the one thing it must find to fix.
CHECK=("${AS_ROOT[@]}" env "DMZ_INSTALL_SOURCE=file://$STAGE" DATA_QUOTA_GB=10 sh "$STAGE/deploy/install.sh")
"${CHECK[@]}" --check --domain "$DOMAIN" --version "$V1" "${COMMON[@]}" >"$OUT/check.txt" 2>&1 || status=$?
cat "$OUT/check.txt"
[ "$status" = 1 ] || fail "--check exited $status, not 1"
if [ -n "$HOST_KEEPS_PORT" ]; then
  # The runner keeps the port: the checks must say so while something listens on it, and nothing else but the DNS record; no
  # install can follow here.
  contains "$OUT/check.txt" "  FIX   $DOMAIN does not resolve yet." "--check did not name the DNS record"
  if [ -n "$kept_listener" ]; then
    echo "CI host: port $HOST_KEEPS_PORT is listened on as the checks run: $kept_listener"
    [ "$(grep -c '^  FIX   ' "$OUT/check.txt")" = 2 ] || fail "--check found other than the DNS record and the taken port to fix"
    contains "$OUT/check.txt" "  FIX   Port $HOST_KEEPS_PORT is already in use" "--check did not name the taken port"
  else
    echo "CI host: nothing listens on port $HOST_KEEPS_PORT as the checks run"
    [ "$(grep -c '^  FIX   ' "$OUT/check.txt")" = 1 ] || fail "--check found more than the DNS record to fix"
  fi
  [ ! -e "$DIR" ] || fail "--check made $DIR"
  [ "$(sudo docker ps -aq | sort)" = "$containers_before" ] || fail "--check started a container"
  echo "::warning::not installed on this runner: port $HOST_KEEPS_PORT carries its network; the other runner installs"
  exit 0
fi
[ "$(grep -c '^  FIX   ' "$OUT/check.txt")" = 1 ] || fail "--check found more than the DNS record to fix"
contains "$OUT/check.txt" "  FIX   $DOMAIN does not resolve yet." "--check did not name the DNS record"
for line in "operating system: Ubuntu $OS_VERSION" "processor: x86-64" "processor cores:" "memory:" "Docker:" "free disk:" "ports 80 and 443: free" "outbound:" "user namespaces: on" "bots' sandbox: AppArmor is on" "clock: right" "version: $V1"; do
  contains "$OUT/check.txt" "  ok    $line" "--check did not pass: $line"
done
[ ! -e "$DIR" ] || fail "--check made $DIR"
[ "$(sudo docker ps -aq | sort)" = "$containers_before" ] || fail "--check started a container"

step "the checks pass once the DNS record is set aside"
"${INSTALL[@]}" --check --domain "$DOMAIN" --version "$V1" "${COMMON[@]}" | tee "$OUT/check-ready.txt"
contains "$OUT/check-ready.txt" "This server is ready for DmzBot. Nothing was changed." "--check did not pass"

step "an image nobody signed is refused: nothing is written or started, whichever of the two images it is"
sudo install -d -m 755 "$DIR" "$DIR/bin"
sudo install -m 755 "$E2E_COSIGN_DIR/cosign" "$DIR/bin/cosign"
for refused in "$V4:server image" "$V5:edge image"; do
  version=${refused%%:*}
  status=0
  "${INSTALL[@]}" --version "$version" "${COMMON[@]}" --domain "$DOMAIN" >"$OUT/refused-$version.txt" 2>&1 || status=$?
  cat "$OUT/refused-$version.txt"
  [ "$status" != 0 ] || fail "an install of $version, which is not signed, went through"
  contains "$OUT/refused-$version.txt" "is not signed by this repository's docker.yml at v$version" "the install did not say the signature is missing for $version"
  contains "$OUT/refused-$version.txt" "so nothing was started" "the install did not say nothing was started ($version)"
  if [ -e "$DIR/.env" ] || [ -e "$DIR/compose.yaml" ]; then fail "the refusal of $version left settings behind"; fi
  [ "$(sudo docker ps -aq | sort)" = "$containers_before" ] || fail "the refusal of $version started a container"
done

step "install: the server is healthy behind Caddy, on the signed images, pinned by their digests, with its data in its own file system"
install_until_https "$OUT/install.txt" --version "$V1" "${COMMON[@]}"
server_digest=$(e2e_registry_digest "$E2E_REPO:v$V1")
edge_digest=$(e2e_registry_digest "$E2E_REPO-caddy:v$V1")
[ "$(env_get DMZ_IMAGE)" = "$E2E_REPO@$server_digest" ] || fail "the install pinned $(env_get DMZ_IMAGE), not the signed $E2E_REPO@$server_digest"
[ "$(env_get CADDY_IMAGE)" = "$E2E_REPO-caddy@$edge_digest" ] || fail "the install pinned $(env_get CADDY_IMAGE), not the signed edge image"
[ "$(sudo docker inspect -f '{{.Config.Image}}' "$(cd "$DIR" && sudo docker compose ps -q dmz)")" = "$E2E_REPO@$server_digest" ] || fail "the server does not run the image that was verified"
[ "$(sudo docker inspect -f '{{.Config.Image}}' "$(cd "$DIR" && sudo docker compose ps -q caddy)")" = "$E2E_REPO-caddy@$edge_digest" ] || fail "the edge does not run the image that was verified"
# What the VM asked the signature checker: this repository's docker.yml at v$V1, and GitHub's issuer, by exact value, for each of the two images.
for image in "$E2E_REPO:v$V1" "$E2E_REPO-caddy:v$V1"; do
  sudo grep -qxF "cosign verify --certificate-identity $(e2e_identity "$V1") --certificate-oidc-issuer $E2E_ISSUER $image" "$E2E_COSIGN_DIR/calls.log" || fail "the install did not ask for the signature of $image from docker.yml at v$V1"
done
if [ -n "$(sudo grep -v '^cosign verify --certificate-identity [^ ]* --certificate-oidc-issuer [^ ]* [^ ]*$' "$E2E_COSIGN_DIR/calls.log" || true)" ]; then fail "the VM called cosign in a way other than verify with an identity and an issuer"; fi
contains "$OUT/install.txt" "Both images are signed by this repository's docker.yml at v$V1." "the install did not say the images are signed"
[ "$(sudo stat -c %a /etc/dmzbot/ghcr-token)" = 600 ] || fail "the GHCR token is readable by others"
if grep -rqF ghp_e2e_token "$OUT"; then fail "the token is in the evidence"; fi
[ "$(sudo stat -c %a "$DIR/.env")" = 600 ] || fail ".env is readable by others"
[ "$(sudo stat -c %a "$DIR/install.env")" = 600 ] || fail "install.env is readable by others"
for line in "DOMAIN=$DOMAIN" "ACME_EMAIL=e2e@example.com" "AGE_RECIPIENT=$RECIPIENT"; do sudo grep -qxF "$line" "$DIR/install.env" || fail "install.env has no $line"; done
if sudo grep -q "SMTP" "$DIR/install.env"; then fail "the mail server is in install.env, and belongs to .env"; fi
sudo grep -qxF "DMZ_SIGNIN_SMTP_URL='smtp://127.0.0.1:2525'" "$DIR/.env" || fail ".env has no mail server"
mountpoint -q "$DIR/data" || fail "the data folder is not a file system of its own"
[ "$(sudo stat -c %a "$DIR/data")" = 700 ] || fail "the data folder is open to others"
[ "$(sudo stat -c %u "$DIR/data")" = "$(sudo docker run --rm --entrypoint id "$E2E_REPO@$server_digest" -u)" ] || fail "the data folder is not the server's own"
[ -n "$(sudo ls -A "$DIR/data")" ] || fail "the server did not write its data under $DIR/data"

# ---- the first owner ------------------------------------------------------------------------------------------------------
# api METHOD PATH [JSON]: through Caddy, with the cookie jar JAR, from this host. Sets API_CODE and API_BODY. The JSON goes on
# standard input, so a password or a link's token is never in a process's arguments.
API_CODE="" API_BODY=""
api() {
  local method=$1 path=$2 data=${3:-} args
  args=(-sS --max-time 30 --cacert "$CA" --resolve "$DOMAIN:443:127.0.0.1" -X "$method" -H "Origin: https://$DOMAIN" -b "$JAR" -c "$JAR" -o "$WORK/body" -w '%{http_code}' "https://$DOMAIN$path")
  if [ -n "$data" ]; then
    API_CODE=$(printf '%s' "$data" | curl "${args[@]}" -H 'content-type: application/json' --data-binary @-) || fail "$method $path did not answer"
  else
    API_CODE=$(curl "${args[@]}") || fail "$method $path did not answer"
  fi
  API_BODY=$(cat "$WORK/body")
}
expect() { # status what
  [ "$API_CODE" = "$1" ] || fail "$2: $API_CODE, not $1 ($(printf '%s' "$API_BODY" | head -c 300))"
}
# The mailbox of the server's container (deploy/e2e/mailbox.cjs), started again whenever the container is a new one.
mailbox_up() { compose_exec node -e 'require("net").connect(2525, "127.0.0.1").on("connect", () => process.exit(0)).on("error", () => process.exit(1))' >/dev/null 2>&1; }
mailbox_start() {
  local _
  mailbox_up && return 0
  compose_exec sh -c 'cat > /tmp/e2e-mailbox.cjs' <"$ROOT/deploy/e2e/mailbox.cjs"
  (cd "$DIR" && sudo docker compose exec -d -T dmz node /tmp/e2e-mailbox.cjs)
  for _ in $(seq 1 20); do mailbox_up && return 0; sleep 1; done
  fail "the mailbox did not start in the server's container"
}
mailbox_count() { compose_exec sh -c 'ls /tmp/e2e-mailbox 2>/dev/null | wc -l' | tr -d ' \r'; }
# The 6-digit code of the newest message, once there are more than $1 messages.
mailbox_code() {
  local _ code
  for _ in $(seq 1 30); do
    if [ "$(mailbox_count)" -gt "$1" ]; then
      # shellcheck disable=SC2016 # the container's shell expands it
      code=$(compose_exec sh -c 'cat "/tmp/e2e-mailbox/$(ls /tmp/e2e-mailbox | tail -n 1)"' | grep -o 'verification code is [0-9]*' | head -n 1 | grep -o '[0-9]*$')
      [ -n "$code" ] && { printf '%s' "$code"; return 0; }
    fi
    sleep 1
  done
  fail "no sign-in code reached the mailbox"
}
# Signs the owner in with the password, in the jar JAR (a new device: a code comes by mail first).
sign_in() {
  local before challenge
  mailbox_start
  before=$(mailbox_count)
  api POST /api/identity/sign-in "$(E=$OWNER_EMAIL P=$OWNER_PASSWORD jq -n '{email: env.E, password: env.P, language: "en"}')"
  expect 200 "the password sign-in"
  case "$(jq -r .status <<<"$API_BODY")" in
    done) ;;
    code)
      challenge=$(jq -r .challengeId <<<"$API_BODY")
      api POST /api/identity/sign-in/code "$(C=$challenge K=$(mailbox_code "$before") jq -n '{challengeId: env.C, code: env.K}')"
      expect 200 "the sign-in code"
      ;;
    *) fail "the sign-in said $(jq -r .status <<<"$API_BODY")" ;;
  esac
  api GET /api/auth/session
  expect 200 "a session after the password sign-in"
}

step "the first owner: the link owner create prints, a password, a code by mail, and a real session through Caddy"
mailbox_start
before=$(mailbox_count)
# The link is the only way in, for one hour: it is kept in a variable and never shown. Not a terminal here, so the installer
# did not make it (a log must not hold a link that signs in as the owner), and said what to run.
if grep -q "/configurar#" "$OUT/install.txt"; then fail "the install put the owner's link in its output"; fi
LINK=$(compose_exec dmzbot owner create --email "$OWNER_EMAIL" | grep -F "https://$DOMAIN/configurar#" | head -n 1)
[ -n "$LINK" ] || fail "owner create printed no link for $DOMAIN"
TOKEN=${LINK#*#}
api POST /api/identity/links/check "$(T=$TOKEN jq -n '{token: env.T}')"
expect 200 "the link check"
[ "$(jq -r .kind <<<"$API_BODY")" = setup ] || fail "the link is not a setup link: $API_BODY"
api POST /api/identity/setup "$(T=$TOKEN P=$OWNER_PASSWORD jq -n '{token: env.T, name: "E2E Owner", password: env.P, language: "en"}')"
expect 200 "the owner's password"
[ "$(jq -r .status <<<"$API_BODY")" = smtp ] || fail "setup did not go on to the mail server: $API_BODY"
api POST /api/identity/setup/smtp "$(T=$TOKEN jq -n '{token: env.T}')"
expect 200 "the code to the owner's mail"
[ "$(jq -r .status <<<"$API_BODY")" = code ] || fail "no code was sent: $API_BODY"
CODE=$(mailbox_code "$before")
# Headers of the answer that opens the session: the cookies it sets.
printf '%s' "$(T=$TOKEN K=$CODE jq -n '{token: env.T, code: env.K}')" |
  curl -sS --max-time 30 --cacert "$CA" --resolve "$DOMAIN:443:127.0.0.1" -H "Origin: https://$DOMAIN" -H 'content-type: application/json' --data-binary @- \
    -D "$WORK/setup-headers" -o /dev/null -c "$JAR" "https://$DOMAIN/api/identity/setup/code" || fail "the setup code was not accepted"
head -n 1 "$WORK/setup-headers" | grep -q ' 200' || fail "the setup code was refused: $(head -n 1 "$WORK/setup-headers")"
unset LINK TOKEN CODE
grep -qi '^set-cookie: __Host-dmz_session=[^;]*; Path=/; HttpOnly; Secure; SameSite=Lax' "$WORK/setup-headers" || fail "the session cookie is not __Host-, Path=/, HttpOnly, Secure and SameSite=Lax"
if grep -i '^set-cookie:' "$WORK/setup-headers" | grep -qi 'domain='; then fail "a cookie names a Domain, which a __Host- cookie may not"; fi
api GET /api/auth/session
expect 200 "the session the link opened"
echo "the owner is in with a session, and the cookie is __Host-dmz_session"
# The link works once: it cannot make a second owner.
status=0
compose_exec dmzbot owner create --email second@example.com >"$WORK/second.txt" 2>&1 || status=$?
if [ "$status" = 0 ] || ! grep -q "already has an owner" "$WORK/second.txt"; then fail "a second owner could be made: $(head -c 300 "$WORK/second.txt")"; fi

step "sign in with the password, as the owner does after: from a new browser, with a code if the server asks for one"
OWNER_JAR=$JAR
JAR=$WORK/owner-again.jar
sign_in
api GET /api/bots
expect 200 "a list of bots with a password session"
JAR=$OWNER_JAR
api POST /api/identity/sign-in "$(E=$OWNER_EMAIL jq -n '{email: env.E, password: "not-the-password-at-all-9"}')"
expect 401 "a wrong password"

step "the event stream, signed in, through Caddy: no WAF on it, and the answer comes event by event"
# An attack-looking query: the WAF is off on this route, so Caddy lets it through to the server, which ignores it.
for query in "" "?x=%3Cscript%3Ealert(1)%3C/script%3E"; do
  curl -sSN --max-time 6 --cacert "$CA" --resolve "$DOMAIN:443:127.0.0.1" -b "$JAR" -D "$WORK/sse-headers" -o "$WORK/sse-body" "https://$DOMAIN/api/events$query" || true
  head -n 1 "$WORK/sse-headers" | grep -q ' 200' || fail "the event stream$query said: $(head -n 1 "$WORK/sse-headers")"
  grep -qi '^content-type: text/event-stream' "$WORK/sse-headers" || fail "the event stream$query is not text/event-stream"
  grep -q '^data: {"kind":"hello"' "$WORK/sse-body" || fail "the event stream$query sent no hello within 6 seconds: $(head -c 300 "$WORK/sse-body")"
done
[ "$(code_of "https://$DOMAIN/api/events")" = 401 ] || fail "the event stream answers with no session"
echo "the event stream: 200, text/event-stream, hello at once, with and without an attack-looking query"

# ---- the bots' sandbox ----------------------------------------------------------------------------------------------------
# The botSandbox field of /api/config, as the owner's session reads it (Settings shows it).
sandbox_status() {
  api GET /api/config
  expect 200 "Settings' configuration"
  jq -c '.botSandbox' <<<"$API_BODY"
}

step "the bots' sandbox: on, required and holding"
contains "$OUT/install.txt" "The bots' sandbox is on: a bot cannot read the server's settings, keys or database, or other bots' work folders." "the install did not say the sandbox is on"
sudo grep -qx "COMPOSE_FILE=compose.yaml:compose.box.yaml" "$DIR/.env" || fail ".env does not apply the sandbox's Compose settings"
sudo cmp "$STAGE/deploy/box/compose.box.yaml" "$DIR/compose.box.yaml" || fail "the sandbox's Compose settings are not the package's"
sudo cmp "$ROOT/deploy/box/profiles/seccomp-dmz-home.json" /etc/dmzbot/seccomp-dmz-home.json || fail "the seccomp profile on the host is not the repository's"
sudo grep -q '^dmz-home-narrow ' /sys/kernel/security/apparmor/profiles || fail "the AppArmor profile is not loaded"
container=$(cd "$DIR" && sudo docker compose ps -q dmz)
[ "$(sudo docker inspect -f '{{.AppArmorProfile}}' "$container")" = dmz-home-narrow ] || fail "the server does not run under the sandbox's AppArmor profile"
[ "$(sudo docker inspect -f '{{.HostConfig.Privileged}} {{json .HostConfig.CapAdd}}' "$container")" = "false null" ] || fail "the server was given privileges"
(cd "$DIR" && sudo docker compose logs dmz 2>&1) | grep -F "bot box: on (bubblewrap" || fail "the server did not start its bot box"
box_env=$(sudo docker inspect -f '{{json .Config.Env}}' "$container")
grep -qF '"DMZ_BOT_BOX=required"' <<<"$box_env" || fail "the server was not told the sandbox is required"
status=$(sandbox_status)
echo "Settings shows: $status"
jq -e '.state == "on" and .required == true' <<<"$status" >/dev/null || fail "Settings does not show the sandbox on and required: $status"
# The installer has already judged every result (it stops on all but a few named ones); here, the ones this is about.
checks=$(box_check || true)
printf '%s\n' "$checks" >"$OUT/box-check.json"
jq -e '.box == "bwrap" and ([.results[] | select(.ok) | .id] | index("config-hidden") != null and index("messages-db-hidden") != null)' <<<"$checks" >/dev/null || fail "the sandbox does not hide config.json: $checks"
# The check has teeth: with the data folder's cover taken away, config.json is readable and the check says so.
bound=$(box_check --mutate=bind-data || true)
jq -e '.failed | index("config-hidden") != null' <<<"$bound" >/dev/null || fail "the self-check did not notice an uncovered data folder: $bound"
echo "sandbox: $(jq -r '"\(.passed)/\(.total) checks passed"' <<<"$checks"); uncovered, it fails $(jq -c '.failed' <<<"$bound")"
# One command confined as a bot's turn is, in this server's own layout: it runs, and cannot read a file in the server's data
# folder that the server itself reads.
confined() { compose_exec node dist-server/bot-box/box-check.js --exec -- "$@"; }
compose_exec sh -c 'echo outside-canary > /data/.dmzbot/e2e-outside.txt'
[ "$(confined /bin/echo confined-ran)" = confined-ran ] || fail "a confined command did not run"
[ "$(compose_exec cat /data/.dmzbot/e2e-outside.txt)" = outside-canary ] || fail "the server cannot read its own canary"
if confined cat /data/.dmzbot/e2e-outside.txt; then fail "a confined command read the server's data folder"; fi
if confined sh -c 'test -e /data/.dmzbot/messages.db || test -e /data/.dmzbot/config.json'; then fail "a confined command sees the server's database or settings"; fi
compose_exec rm -f /data/.dmzbot/e2e-outside.txt
echo "a confined command runs, and cannot read the server's data folder"

step "what the installer made has fixed modes, though it ran under umask 000, and the files are the package's"
for want in "755 $DIR" "644 $DIR/compose.yaml" "644 $DIR/Caddyfile" "600 $DIR/.env" "600 $DIR/install.env" "700 $DIR/data" "755 $DIR/update.sh" "755 $DIR/backup.sh" "755 $DIR/restore.sh" "755 $DIR/health.sh" "755 $DIR/bin/cosign"; do
  [ "$(sudo stat -c '%a %n' "${want#* }")" = "$want" ] || fail "$(sudo stat -c '%a %n' "${want#* }"), not $want"
done
for file in update.sh update-runner.sh backup.sh restore.sh health.sh lib/verify.sh lib/caddyfile.sh; do
  sudo cmp "$STAGE/deploy/$file" "$DIR/$file" || fail "$file was not placed as the package has it"
done
sudo cmp "$STAGE/deploy/caddy/Caddyfile.template" "$DIR/Caddyfile.template" || fail "the Caddyfile template was not placed as the package has it"
sudo grep -qx "DMZ_PUBLIC_URL=https:.*" "$DIR/.env" || sudo grep -q "DMZ_PUBLIC_URL:" "$DIR/compose.yaml" || fail "the server has no public address"
echo "the install's folder 755, its files 644 and 755, .env and install.env 600, data 700"

step "the Update server button: systemd watches for the server's request, which only the server's own folder takes"
systemctl is-enabled --quiet dmzbot-update.path || fail "the button's path unit is not enabled"
sudo grep -qx "layout=installer" /var/lib/dmzbot-update/status/runner || fail "the runner did not say it is there"
compose_exec test -w /run/dmz-update/request || fail "the server cannot leave a request"
if compose_exec sh -c 'echo x > /run/dmz-update/status/last' 2>/dev/null; then fail "the server can write the runner's status"; fi
echo "the request folder is the server's, the status folder is read-only to it"

# ---- the edge -------------------------------------------------------------------------------------------------------------
step "the edge: HSTS, and the WAF by route (blocking on pages and sign-in, detection on the API a session reaches, none on health and the stream)"
ATTACK='q=<script>alert(1)</script>'
web -D "$WORK/health-headers" -o /dev/null "https://$DOMAIN/api/health"
grep -qi '^strict-transport-security: max-age=31536000' "$WORK/health-headers" || fail "no HSTS header: $(cat "$WORK/health-headers")"
[ "$(code_of "https://$DOMAIN/")" = 200 ] || fail "the app's page does not load"
[ "$(code_of --get --data-urlencode "$ATTACK" "https://$DOMAIN/")" = 403 ] || fail "the WAF does not block an attack on a page"
[ "$(code_of --get --data-urlencode "$ATTACK" "https://$DOMAIN/api/health")" = 200 ] || fail "the WAF is on the health probe"
[ "$(code_of --get --data-urlencode "$ATTACK" "https://$DOMAIN/assets/none.js")" != 403 ] || fail "the WAF is on the app's files"
[ "$(code_of "https://$DOMAIN/hooks/e2e")" != 403 ] || fail "a plain hook call is blocked"
[ "$(code_of --get --data-urlencode "$ATTACK" "https://$DOMAIN/hooks/e2e")" = 403 ] || fail "the WAF does not block an attack on a hook"
# A hook's body is only recorded (Q529). An attack anywhere else in the request, or in the body of another route, is still
# refused, by the edge: its refusal has no body, and the server's own has one.
ORDINARY='{"text":"hello"}' ATTACK_QUERY='q=%3Cscript%3Ealert(1)%3C%2Fscript%3E'
edge_refuses() { [ "$(web -o /dev/null -w '%{http_code} %{size_download}' --max-time 10 "$@")" = "403 0" ]; }
! edge_refuses -H 'content-type: application/json' --data "$ORDINARY" "https://$DOMAIN/hooks/e2e" || fail "an ordinary message to a hook is blocked"
edge_refuses -A "$ATTACK" -H 'content-type: application/json' --data "$ORDINARY" "https://$DOMAIN/hooks/e2e" || fail "the WAF does not block an attack in a header sent to a hook"
edge_refuses -H 'content-type: application/json' --data "$ORDINARY" "https://$DOMAIN/hooks/e2e?$ATTACK_QUERY" || fail "the WAF does not block an attack in the address of a message sent to a hook"
# Plain text is a type of body the hooks take, and only they (Q556).
! edge_refuses -H 'content-type: text/plain' --data "hello" "https://$DOMAIN/hooks/e2e" || fail "plain text sent to a hook is blocked"
edge_refuses -H 'content-type: application/octet-stream' --data "hello" "https://$DOMAIN/hooks/e2e" || fail "the WAF does not block a type of body the hooks do not take"
for path in / /api/identity/me; do
  ! edge_refuses --data-urlencode "q=hello" "https://$DOMAIN$path" || fail "the edge blocks an ordinary body sent to $path"
  edge_refuses -H 'content-type: text/plain' --data "hello" "https://$DOMAIN$path" || fail "the WAF takes plain text sent to $path"
  edge_refuses --data-urlencode "$ATTACK" "https://$DOMAIN$path" || fail "the WAF does not block an attack in a body sent to $path"
done
[ "$(code_of -b "$JAR" "https://$DOMAIN/api/identity/me")" = 200 ] || fail "the owner's session does not read /api/identity/me"
[ "$(code_of -b "$JAR" --get --data-urlencode "$ATTACK" "https://$DOMAIN/api/identity/me")" = 403 ] || fail "the WAF does not block an attack on the identity's routes"
# Detection writes to Caddy's log and blocks nothing: the attack on the API adds lines of the WAF's rules to that log. The log
# is read whole, never piped into grep -q (which leaves at its first match and takes the reader down with SIGPIPE).
caddy_log() { (cd "$DIR" && sudo docker compose logs --no-color caddy 2>&1) || true; }
caddy_log_lines() { local log; log=$(caddy_log); grep -ci "xss\|libinjection\|anomaly" <<<"$log" || true; }
before=$(caddy_log_lines)
[ "$(code_of -b "$JAR" --get --data-urlencode "$ATTACK" "https://$DOMAIN/api/bots")" = 200 ] || fail "the WAF blocks on the API a session reaches, where it only detects"
sleep 2
after=$(caddy_log_lines)
[ "$after" -gt "$before" ] || fail "the WAF's detection left nothing in Caddy's log for the attack on /api/bots ($before rule lines before, $after after). The end of the log: $(caddy_log | tail -n 15)"
echo "WAF: blocking on pages, identity and all of a hook's request but its body; detection on /api/bots; off on health, files and the stream"

# ---- hook bodies: begin (scripts/testing/deploy-e2e.test.ts runs this function against a receiver with no edge)
# hook_bodies ORIGIN ENDPOINT SECRET TABLE: sends each message of deploy/e2e/hook-bodies.json to a paused webhook and writes one
# line for each to TABLE, by category. The receiver reads and checks a paused webhook's delivery whole, then answers 409, and
# starts no run. It never answers 403: that is the edge's. The secret and the headers go in files, never in the arguments.
hook_bodies() {
  local origin=$1 endpoint=$2 secret=$3 table=$4 bodies=$ROOT/deploy/e2e/hook-bodies.json i count category sender path code refused=0
  count=$(jq length "$bodies")
  : >"$table"
  for ((i = 0; i < count; i++)); do
    category=$(jq -r ".[$i].category" "$bodies")
    sender=$(jq -r ".[$i].sender" "$bodies")
    jq -j ".[$i].body" "$bodies" >"$WORK/hook-body"
    jq -r '"content-type: " + .['"$i"'].type' "$bodies" >"$WORK/hook-headers"
    path=/hooks/$endpoint
    case "$sender" in
      secret) printf 'authorization: Bearer %s\n' "$secret" >>"$WORK/hook-headers" ;;
      address) path=$path/$secret ;;
      signed)
        path=$path/github
        printf 'x-github-event: issues\nx-github-delivery: e2e-%s\nx-hub-signature-256: sha256=%s\n' "$i" \
          "$(HOOK_SECRET=$secret node -e 'process.stdout.write(require("node:crypto").createHmac("sha256", process.env.HOOK_SECRET).update(require("node:fs").readFileSync(0)).digest("hex"))' <"$WORK/hook-body")" >>"$WORK/hook-headers"
        ;;
      *) echo "hook-bodies.json has a sender the e2e does not know: $sender" >&2; return 1 ;;
    esac
    printf 'url = "%s%s"\n' "$origin" "$path" >"$WORK/hook-url"
    code=$(web -o /dev/null -w '%{http_code}' --max-time 20 -A 'Example-Sender/1.0' -H "@$WORK/hook-headers" --data-binary "@$WORK/hook-body" -K "$WORK/hook-url") || code=${code:-000}
    case "$code" in
      409) printf 'arrived  %s\n' "$category" >>"$table" ;;
      403) printf 'blocked  %s\n' "$category" >>"$table"; refused=1 ;;
      *) printf 'error %s  %s\n' "$code" "$category" >>"$table"; refused=1 ;;
    esac
  done
  rm -f "$WORK/hook-body" "$WORK/hook-headers" "$WORK/hook-url"
  return "$refused"
}
# ---- hook bodies: end

step "ordinary messages to a hook reach the receiver through the edge"
api GET /api/bots
expect 200 "the list of bots"
hook_bot=$(jq -r '[.. | objects | select(has("threadId") and has("id")) | .id][0] // empty' <<<"$API_BODY")
[ -n "$hook_bot" ] || fail "the owner has no bot to give a webhook"
api POST /api/webhooks "$(B=$hook_bot jq -n '{name: "E2E hook", prompt: "Read it", botId: env.B}')"
expect 201 "a new webhook"
hook_id=$(jq -r .webhook.id <<<"$API_BODY") hook_endpoint=$(jq -r .webhook.endpointId <<<"$API_BODY") hook_secret=$(jq -r .credential.secret <<<"$API_BODY")
api PATCH "/api/webhooks/$hook_id" "$(jq -n '{enabled: false}')"
expect 200 "the webhook paused"
status=0 before=$(caddy_log_lines)
hook_bodies "https://$DOMAIN" "$hook_endpoint" "$hook_secret" "$OUT/hook-bodies.txt" || status=$?
cat "$OUT/hook-bodies.txt"
sleep 2
after=$(caddy_log_lines)
api DELETE "/api/webhooks/$hook_id"
expect 200 "the webhook deleted"
[ "$status" = 0 ] || fail "the edge did not let every ordinary message reach the hook's receiver: the table above says which kinds"
[ "$after" -gt "$before" ] || fail "what the hooks' bodies matched is not in Caddy's log ($before rule lines before, $after after)"

step "the limit: the identity's writes are limited per address; everything else has only a wide one"
HOST4=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')
[ -n "$HOST4" ] || fail "this host has no IPv4 address to connect to"
sudo ip addr add "$CLIENT4_OK/32" dev lo
sudo ip addr add "$CLIENT4_OTHER/32" dev lo
sudo ip -6 addr add "$SERVER6/128" dev lo nodad
sudo ip -6 addr add "$CLIENT6_OK/128" dev lo nodad
sudo ip -6 addr add "$CLIENT6_OTHER/128" dev lo nodad
# from_ip SOURCE DESTINATION curl-arguments: a request made from that address of this host to DESTINATION, which Caddy answers
# for $DOMAIN. Docker leaves the source of such a request as it is, which a request to 127.0.0.1 does not get.
from_ip() { local source=$1 destination=$2; shift 2; curl -sS --max-time 10 --cacert "$CA" --interface "$source" --resolve "$DOMAIN:443:$destination" "$@"; }
limited=0 early=0 reached=0
for i in $(seq 1 45); do
  answer=$(from_ip "$CLIENT4_OTHER" "$HOST4" -o /dev/null -w '%{http_code} %{size_download}' -X POST -H "Origin: https://$DOMAIN" -H 'content-type: application/json' \
    --data '{"email":"nobody@example.com","password":"Wrong-password-1"}' "https://$DOMAIN/api/identity/sign-in") || fail "a request from $CLIENT4_OTHER to $HOST4 did not answer"
  # Caddy's refusal has no body; the server's own has one.
  case "$answer" in
    "429 0") limited=$((limited + 1)); [ "$i" -gt 25 ] || early=$((early + 1)) ;;
    4*) reached=$((reached + 1)) ;;
  esac
done
echo "45 sign-ins from one address: $reached reached the server, $limited stopped by Caddy"
[ "$early" = 0 ] || fail "Caddy limited this address within its first 25 writes"
[ "$limited" -ge 5 ] || fail "Caddy did not limit the identity's writes: only $limited of 45 were stopped"
[ "$(from_ip "$CLIENT4_OTHER" "$HOST4" -o /dev/null -w '%{http_code}' "https://$DOMAIN/api/health")" = 200 ] || fail "the limit on writes stopped a read"
for _ in $(seq 1 60); do
  [ "$(from_ip "$CLIENT4_OTHER" "$HOST4" -o /dev/null -w '%{http_code}' "https://$DOMAIN/api/health")" = 200 ] || fail "a read from a limited address was stopped"
done
answer=$(from_ip "$CLIENT4_OK" "$HOST4" -o /dev/null -w '%{http_code} %{size_download}' -X POST -H "Origin: https://$DOMAIN" -H 'content-type: application/json' \
  --data '{"email":"nobody@example.com","password":"Wrong-password-1"}' "https://$DOMAIN/api/identity/sign-in")
[ "$answer" != "429 0" ] || fail "another address was limited with the first"
echo "reads are not limited by the writes' limit, and each address has its own"

step "the list of IPs: Caddy sees the address of the client, in IPv4 and in IPv6, and ignores an X-Forwarded-For it is sent"
calls_before=$(cosign_calls | wc -l)
install_run "$OUT/ips.txt" "${COMMON[@]}" --allowed-ips "$CLIENT4_OK $CLIENT6_OK"
sudo grep -qF "not remote_ip $CLIENT4_OK $CLIENT6_OK" "$DIR/Caddyfile" || fail "the Caddyfile does not hold the list: $(sudo grep -n remote_ip "$DIR/Caddyfile")"
sudo grep -qxF "ALLOWED_IPS=\"$CLIENT4_OK $CLIENT6_OK\"" "$DIR/install.env" || fail "install.env does not keep the list"
[ "$(cosign_calls | wc -l)" = "$calls_before" ] || fail "a run with no --version asked for a signature again"
listed() { # source destination, with the host name Caddy answers for
  local _ code
  for _ in $(seq 1 30); do
    code=$(from_ip "$1" "$2" -o /dev/null -w '%{http_code}' "${@:3}" "https://$DOMAIN/api/health" || true)
    [ "$code" = "$EXPECT" ] && return 0
    sleep 1
  done
  fail "from $1 to $2 the answer was $code, not $EXPECT"
}
EXPECT=200 listed "$CLIENT4_OK" "$HOST4"
EXPECT=403 listed "$CLIENT4_OTHER" "$HOST4"
EXPECT=403 listed "$CLIENT4_OTHER" "$HOST4" -H "X-Forwarded-For: $CLIENT4_OK"
EXPECT=403 listed "$CLIENT4_OTHER" "$HOST4" -H "X-Forwarded-For: $CLIENT4_OK, $CLIENT4_OK" -H "Forwarded: for=$CLIENT4_OK" -H "X-Real-IP: $CLIENT4_OK"
EXPECT=200 listed "$CLIENT6_OK" "[$SERVER6]"
EXPECT=403 listed "$CLIENT6_OTHER" "[$SERVER6]"
EXPECT=403 listed "$CLIENT6_OTHER" "[$SERVER6]" -H "X-Forwarded-For: $CLIENT6_OK"
# A request to 127.0.0.1 reaches Caddy through Docker's proxy, from the bridge's address: not on the list.
[ "$(code_of "https://$DOMAIN/api/health")" = 403 ] || fail "a request from the bridge's address got past the list"
echo "IPv4 and IPv6: the listed address is let in and the others are not, whatever X-Forwarded-For says"
install_until_https "$OUT/ips-off.txt" "${COMMON[@]}" --allowed-ips ""
if sudo grep -q "remote_ip" "$DIR/Caddyfile"; then fail "the Caddyfile keeps a list after it was emptied"; fi

# ---- restarts, backup and restore, run again, update ----------------------------------------------------------------------
step "HTTPS comes back by itself whenever the server restarts without Caddy"
# Caddy used to share the server's network, and stayed in the old, dead one after each of these, with 443 refused.
(cd "$DIR" && sudo docker compose restart >/dev/null 2>&1) && healthy_again && through_caddy "docker compose restart"
before=$(sudo docker inspect -f '{{.RestartCount}}' "$(cd "$DIR" && sudo docker compose ps -q dmz)")
launcher=$(sudo docker top "$(cd "$DIR" && sudo docker compose ps -q dmz)" -eo pid,args | awk '/server-launcher/ && !seen++ { print $1 }')
[ -n "$launcher" ] || fail "no server process to kill"
sudo kill -9 "$launcher"
sleep 5
healthy_again && through_caddy "kill -9 of the server process"
[ "$(sudo docker inspect -f '{{.RestartCount}}' "$(cd "$DIR" && sudo docker compose ps -q dmz)")" -gt "$before" ] || fail "Docker did not restart the killed server"
(cd "$DIR" && sudo docker compose stop dmz >/dev/null 2>&1 && sudo docker compose start dmz >/dev/null 2>&1) && healthy_again && through_caddy "stop dmz, then start dmz"
api GET /api/auth/session
expect 200 "the owner's session after the server restarted"

step "the host's backup, encrypted to the age key, and the restore that ends every session"
sudo systemctl is-enabled --quiet dmzbot-backup.timer || fail "the daily backup's timer is not enabled"
echo before-backup | sudo tee "$DIR/data/e2e-backup" >/dev/null
# A restore gives each group back as it was: one that works, and one still being put together.
activate_group() { # id
  local operations
  operations=$(G=$1 jq -nc '[{op: "activate_unit", group: env.G}]')
  api POST /api/studio/preview "$(O=$operations jq -nc '{operations: (env.O | fromjson)}')"
  expect 200 "what activating a group would do"
  api POST /api/studio/apply "$(O=$operations M=$(jq -r .mark <<<"$API_BODY") jq -nc '{operations: (env.O | fromjson), mark: env.M}')"
  expect 200 "activating a group"
}
groups_now() { api GET /api/org; expect 200 "the groups"; jq -c '[.units[] | select(.name | startswith("E2E ")) | [.name, .assembling == true]] | sort' <<<"$API_BODY"; }
for name in "E2E working" "E2E waiting"; do
  api POST /api/org/units "$(N=$name jq -nc '{name: env.N}')"
  expect 201 "making the group $name"
  group_id=$(jq -r .unit.id <<<"$API_BODY")
  if [ "$name" = "E2E working" ]; then activate_group "$group_id"; fi
done
groups_before=$(groups_now)
[ "$groups_before" = '[["E2E waiting",true],["E2E working",false]]' ] || fail "the groups before the backup: $groups_before"
sudo "$DIR/backup.sh" --dir "$DIR" | tee "$OUT/backup.txt"
archive=$(sudo sh -c 'ls /var/backups/dmzbot/daily/dmzbot-*.tar.age | tail -n 1')
[ -n "$archive" ] || fail "the backup made no archive: $(cat "$OUT/backup.txt")"
[ "$(sudo head -c 21 "$archive")" = "age-encryption.org/v1" ] || fail "the backup is not an age file"
if sudo grep -aq before-backup "$archive"; then fail "the backup holds data in the clear"; fi
[ "$(sudo stat -c %a "$archive")" = 600 ] || fail "the backup is readable by others"
echo after-backup | sudo tee "$DIR/data/e2e-backup" >/dev/null
activate_group "$group_id"
api GET /api/auth/session
expect 200 "the owner's session before the restore"
sudo "$DIR/restore.sh" "$archive" --identity-file - <"$AGE_KEY" | tee "$OUT/restore.txt"
contains "$OUT/restore.txt" "Every session was ended" "the restore did not end the sessions"
[ "$(sudo cat "$DIR/data/e2e-backup")" = before-backup ] || fail "the restore did not put the data back"
[ "$(sudo sh -c "cat $DIR/data.before-restore-*/e2e-backup")" = after-backup ] || fail "the restore did not keep the data it replaced"
sudo rm -rf "$DIR"/data.before-restore-*
healthy_again && through_caddy "the restore"
api GET /api/auth/session
expect 401 "the session the backup held, after the restore"
JAR=$WORK/owner-after-restore.jar
sign_in
groups_after=$(groups_now)
[ "$groups_after" = "$groups_before" ] || fail "the restore changed which groups work: $groups_after, not $groups_before"
audit_result=$(compose_exec dmzbot identity audit verify)
grep -q "whole" <<<"$audit_result" || fail "the audit chain is not whole after the restore"
sudo rm -f "$archive"
echo "the backup is encrypted and the restore ended every session; the owner signs in again with the password"

step "run again: the same server, the person's settings and data untouched, and the images it had verified stay"
echo "DMZ_SERVER_NAME=Installer e2e" | sudo tee -a "$DIR/.env" >/dev/null
echo kept | sudo tee "$DIR/data/e2e-marker" >/dev/null
before=$(sudo stat -c '%u:%g:%a' "$DIR/data")
pinned=$(env_get DMZ_IMAGE)
calls_before=$(cosign_calls | wc -l)
install_until_https "$OUT/again.txt" "${COMMON[@]}"
env_has "DMZ_SERVER_NAME=Installer e2e" || fail "the second run dropped a setting"
[ "$(sudo cat "$DIR/data/e2e-marker")" = kept ] || fail "the second run touched the data"
[ "$(sudo stat -c '%u:%g:%a' "$DIR/data")" = "$before" ] || fail "the second run changed the data folder"
[ "$(env_get DMZ_IMAGE)" = "$pinned" ] || fail "the second run changed the image that was verified"
[ "$(cosign_calls | wc -l)" = "$calls_before" ] || fail "a run with no --version asked for a signature again"
contains "$OUT/again.txt" "version: the one update.sh pinned here" "the installer did not keep the pin"

step "update.sh moves to a signed version, and back; it refuses one nobody signed and one with no sandbox"
v2_digest=$(e2e_registry_digest "$E2E_REPO:v$V2")
env_before=$(sudo cat "$DIR/.env")
running_version() { compose_exec curl -sf http://127.0.0.1:8799/.well-known/dmzbot/environment | sed -n 's/.*"version":"\([^"]*\)".*/\1/p'; }
[ "$(running_version)" = "$V1" ] || fail "the server says $(running_version), not $V1"
echo written-under-v1 | sudo tee "$DIR/data/e2e-update-marker" >/dev/null
status=0
sudo "$DIR/update.sh" --image "$E2E_REPO:v$V2" >"$OUT/update.txt" 2>&1 || status=$?
cat "$OUT/update.txt"
[ "$status" = 0 ] || fail "update.sh exited $status"
healthy_again
[ "$(running_version)" = "$V2" ] || fail "after the update the server says $(running_version)"
[ "$(env_get DMZ_IMAGE)" = "$E2E_REPO@$v2_digest" ] || fail "the update pinned $(env_get DMZ_IMAGE), not the signed $E2E_REPO@$v2_digest"
sudo grep -qF -- "--certificate-identity $(e2e_identity "$V2") --certificate-oidc-issuer $E2E_ISSUER " "$E2E_COSIGN_DIR/calls.log" || fail "the update did not ask for docker.yml's signature at v$V2"
[ "$(sudo cat "$DIR/data/e2e-update-marker")" = written-under-v1 ] || fail "the update lost the data"
through_caddy "the update"
echo written-under-v2 | sudo tee "$DIR/data/e2e-after-update" >/dev/null
status=0
sudo "$DIR/update.sh" --rollback --yes >"$OUT/rollback.txt" 2>&1 || status=$?
cat "$OUT/rollback.txt"
[ "$status" = 0 ] || fail "--rollback exited $status"
healthy_again
[ "$(running_version)" = "$V1" ] || fail "after --rollback the server says $(running_version)"
[ "$(sudo cat "$DIR/.env")" = "$env_before" ] || fail "after --rollback .env differs"
sudo test ! -e "$DIR/data/e2e-after-update" || fail "data written after the update survived the rollback"
through_caddy "the rollback"
for refused in "$V4:is not signed by this repository's docker.yml at v$V4" "$V3:This install runs its bots in the sandbox, and"; do
  version=${refused%%:*}
  status=0
  sudo "$DIR/update.sh" --image "$E2E_REPO:v$version" --allow-older >"$OUT/refused-update-$version.txt" 2>&1 || status=$?
  cat "$OUT/refused-update-$version.txt"
  [ "$status" = 4 ] || fail "an update to $version exited $status, not 4"
  contains "$OUT/refused-update-$version.txt" "${refused#*:}" "update.sh did not say why it refused $version"
  [ "$(running_version)" = "$V1" ] || fail "a refused update to $version changed the server"
  [ "$(sudo cat "$DIR/.env")" = "$env_before" ] || fail "a refused update to $version changed .env"
done
sudo rm -f "$DIR/data/e2e-update-marker"
api GET /api/auth/session
expect 200 "the owner's session after the update and its way back"

# What the host's audit says, printed when docker exec left no line in its log: the runner's kernel may not hand events to auditd
# (another process holds the channel, or auditd could not take it), which is not the rule's fault. Nothing here changes the check.
audit_diagnosis() {
  local pid
  echo "--- auditd, as the host has it"
  sudo systemctl status auditd --no-pager 2>&1 | tail -n 15 || true
  sudo journalctl -u auditd --no-pager 2>&1 | tail -n 15 || true
  echo "--- the rules, loaded again (augenrules --load) and as the kernel has them"
  sudo augenrules --load 2>&1 | tail -n 15 || true
  sudo auditctl -s 2>&1 || true
  sudo auditctl -l 2>&1 || true
  pid=$(sudo auditctl -s 2>/dev/null | sed -n 's/^pid \([0-9][0-9]*\)$/\1/p')
  echo "--- the process that holds the audit channel: ${pid:-none}"
  if [ -n "$pid" ] && [ "$pid" != 0 ]; then sudo ps -o pid,comm,args -p "$pid" 2>&1 || true; fi
  echo "--- the docker the rule watches, and the docker this run calls"
  echo "command -v docker: $(command -v docker); as root: $(sudo sh -c 'command -v docker'); readlink -f: $(readlink -f "$(command -v docker)")"
  sudo stat -c '%n inode %i, changed %z, modified %y' "$(readlink -f "$(command -v docker)")" 2>&1 || true
  echo "lines with the key in audit.log: $(sudo grep -c dmzbot-docker /var/log/audit/audit.log 2>&1 || true); in ausearch with no time limit: $(sudo ausearch -if /var/log/audit/audit.log -k dmzbot-docker 2>&1 | grep -c '^type=' || true)"
  echo "this step's standard input, which ausearch reads when it is not a terminal: $(readlink /proc/self/fd/0)"
  echo "--- a probe: does this kernel audit an execve at all? (a rule of its own, taken away after)"
  sudo auditctl -a always,exit -F arch=b64 -S execve -k dmzbot-probe 2>&1 || true
  sudo "$(readlink -f "$(command -v docker)")" --version >/dev/null 2>&1 || true
  sudo /bin/true
  sleep 2
  sudo ausearch -if /var/log/audit/audit.log -k dmzbot-probe -i 2>&1 | tail -n 6 || true
  echo "the watched docker, run just now, in the audit log: $(sudo ausearch -if /var/log/audit/audit.log -k dmzbot-docker -i -ts recent 2>&1 | grep -c '^type=' || true) records"
  sudo auditctl -d always,exit -F arch=b64 -S execve -k dmzbot-probe 2>&1 || true
  echo "--- the audit log's end, and the kernel's lines about audit"
  sudo tail -n 15 /var/log/audit/audit.log 2>&1 || true
  sudo journalctl -k --no-pager 2>&1 | grep -i audit | tail -n 10 || true
}

step "the host keeps a record of docker exec, and of how long sign-ins are kept"
compose_exec true
sleep 2
# journald switches the kernel's audit off when it restarts (audit_enabled=0): the rule is loaded but records nothing then.
audit_status=$(sudo auditctl -s)
grep -qx 'enabled 1' <<<"$audit_status" || { audit_diagnosis; fail "the kernel's audit is not enabled (auditctl -s: $(grep '^enabled' <<<"$audit_status"))"; }
audit_rules=$(sudo auditctl -l)
grep -q dmzbot-docker <<<"$audit_rules" || fail "the audit rule for docker is not loaded"
# The file is named: ausearch reads standard input, and not the log, when that is not a terminal (a CI step's).
audit_log=$(sudo ausearch -if /var/log/audit/audit.log -k dmzbot-docker -i -ts recent 2>&1 || true)
grep -q 'docker' <<<"$audit_log" || audit_diagnosis
grep -q 'docker' <<<"$audit_log" || fail "docker exec left no line in the audit log: $(tail -n 5 <<<"$audit_log")"
sudo grep -qx "MaxRetentionSec=180day" /etc/systemd/journald.conf.d/dmzbot.conf || fail "the journal's retention is not 180 days"
echo "docker exec is in the audit log (key dmzbot-docker)"

# ---- the data's file system -----------------------------------------------------------------------------------------------
step "the data's file system: its ceiling holds, the owner is warned at 80 %, and an upload is refused at 95 %"
read -r bsize blocks <<<"$(stat -f -c '%S %b' "$DIR/data")"
total=$((bsize * blocks))
if [ "$total" -gt $((10 * 1073741824)) ] || [ "$total" -le $((9 * 1073741824)) ]; then fail "the data's file system is $total bytes, not the 10 GB it was asked for"; fi
used_bytes() { local b f a; read -r b f a <<<"$(stat -f -c '%S %b %a' "$DIR/data")"; echo $(((f - a) * b)); }
fill_to() { # percent
  local add=$((total * $1 / 100 - $(used_bytes)))
  [ "$add" -gt 0 ] || fail "the data is already past $1 %"
  sudo fallocate -l "$add" "$DIR/data/e2e-fill-$1"
}
disk_level() { api GET /api/server/disk; expect 200 "the disk's reading"; jq -r .level <<<"$API_BODY"; }
wait_level() { # level: the server reads the volume every 30 seconds
  local _
  for _ in $(seq 1 60); do [ "$(disk_level)" = "$1" ] && return 0; sleep 2; done
  fail "the server did not reach level $1: $API_BODY"
}
[ "$(disk_level)" = ok ] || fail "the data is not under 80 % to start with: $API_BODY"
api POST /api/attachments x
[ "$API_CODE" != 507 ] || fail "an upload was refused with the disk not full"
curl -sSN --max-time 240 --cacert "$CA" --resolve "$DOMAIN:443:127.0.0.1" -b "$JAR" -o "$WORK/disk-stream" "https://$DOMAIN/api/events" &
stream=$!
sleep 2
fill_to 82
wait_level warn
api GET /api/server/disk
expect 200 "the disk's reading at 82 %"
[ "$(jq -r .usedPercent <<<"$API_BODY")" -ge 80 ] || fail "the reading says $API_BODY"
api POST /api/attachments x
[ "$API_CODE" != 507 ] || fail "an upload was refused at 82 %, before the line"
for _ in $(seq 1 30); do grep -q '"kind":"disk"' "$WORK/disk-stream" && break; sleep 1; done
grep -q '"kind":"disk"' "$WORK/disk-stream" || fail "the owner's stream carried no disk warning"
fill_to 96
wait_level full
api POST /api/attachments x
expect 507 "an upload at 96 %"
jq -e '.code == "disk_full"' <<<"$API_BODY" >/dev/null || fail "the refusal is not disk_full: $API_BODY"
api POST /api/auth/stream-ticket
expect 200 "a write that is not an upload, with the disk full"
if sudo fallocate -l 11G "$DIR/data/e2e-over"; then fail "the data's file system took more than its ceiling"; fi
sudo rm -f "$DIR/data/e2e-over" "$DIR"/data/e2e-fill-*
wait_level ok
api POST /api/attachments x
[ "$API_CODE" != 507 ] || fail "uploads are still refused after the room was made"
kill "$stream" 2>/dev/null || true
echo "the ceiling is the file system's; warned at 80 %, uploads refused at 95 %, and taken again once there is room"

# ---- uninstall ------------------------------------------------------------------------------------------------------------
step "uninstall: the server stops, the data stays"
sudo sh "$STAGE/deploy/install.sh" --uninstall | tee "$OUT/uninstall.txt"
contains "$OUT/uninstall.txt" "Your data is kept in $DIR/data" "uninstall did not say where the data is"
[ -z "$(sudo docker ps -aq --filter label=com.docker.compose.project=dmzbot)" ] || fail "uninstall left a container"
[ "$(sudo cat "$DIR/data/e2e-marker")" = kept ] || fail "uninstall touched the data"

step "install again on the kept data, which needs no new signature: the digests are the ones verified"
status=0
"${INSTALL[@]}" "${COMMON[@]}" --domain "$DOMAIN" >"$OUT/reinstall.txt" 2>&1 || status=$?
cat "$OUT/reinstall.txt"
contains "$OUT/reinstall.txt" "DmzBot is running, but https://$DOMAIN did not answer" "the reinstall did not come back up"
[ "$(sudo cat "$DIR/data/e2e-marker")" = kept ] || fail "the reinstall touched the data"
through_caddy "the reinstall"

step "uninstall takes the host's preparation back"
sudo sh "$STAGE/deploy/install.sh" --uninstall | tee "$OUT/uninstall-again.txt"
[ ! -e /etc/dmzbot/seccomp-dmz-home.json ] || fail "uninstall left the sandbox's seccomp profile"
[ ! -e /etc/apparmor.d/dmz-home-narrow ] || fail "uninstall left the sandbox's AppArmor profile"
if sudo grep -q '^dmz-home-narrow ' /sys/kernel/security/apparmor/profiles; then fail "uninstall left the AppArmor profile loaded"; fi
contains "$OUT/uninstall-again.txt" "The sandbox's profiles are removed from this server." "uninstall did not say it removed the profiles"
if sudo systemctl is-enabled --quiet dmzbot-backup.timer 2>/dev/null; then fail "uninstall left the daily backup on"; fi

printf '\nAll steps passed. Evidence: %s\n' "$OUT"
