#!/bin/sh
# DmzBot's watch on the server's healthcheck (2026-12-27-72): Compose's `restart: unless-stopped` only starts a process
# that ends, so a server that stays up as `unhealthy` is restarted from the host. Run every minute, as root, by
# dmzbot-health.timer, which deploy/install.sh makes: no container is given Docker's socket for this.
#   health.sh [--dir FOLDER]
set -eu

# A server this young may still be starting: it is left the time to come up.
GRACE_S=300

DIR=/opt/dmzbot
if [ "${1:-}" = --dir ] && [ $# -ge 2 ]; then DIR=$2; fi
cd "$DIR"

# update.sh watches the health of what it starts, and goes back by itself: its lock says it is at work.
holder=$(cat .update/lock/pid 2>/dev/null || true)
case "$holder" in
  '' | *[!0-9]*) ;;
  *) if kill -0 "$holder" 2>/dev/null; then exit 0; fi ;;
esac

# Without -a, which would also list what a `docker compose run` left behind.
server=$(docker compose ps -q dmz | head -n 1)
[ -n "$server" ] || exit 0
# A stopped container keeps its last health: only one that runs is restarted, never one somebody stopped.
state=$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.State.StartedAt}}' "$server")
read -r status health started <<STATE
$state
STATE
[ "$status" = running ] && [ "$health" = unhealthy ] || exit 0
[ $(($(date +%s) - $(date -d "$started" +%s))) -ge "$GRACE_S" ] || exit 0

# <4> is the journal's warning level.
echo "<4>DmzBot's server is up but unhealthy (its healthcheck fails): restarting it. Its log: cd $DIR && sudo docker compose logs dmz"
docker restart "$server" >/dev/null
