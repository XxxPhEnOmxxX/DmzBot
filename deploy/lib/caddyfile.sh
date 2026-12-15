# shellcheck shell=sh
# The server's Caddyfile, written from deploy/caddy/Caddyfile.template and the install's parameters (install.env):
# deploy/install.sh and deploy/update.sh both load this file and call caddyfile_write, so the two never write it apart.
# POSIX sh, as `curl … | sh` and update.sh run it.
#
# install.env is data, never a script: each line is KEY=value, the value optionally in single or double quotes. It is
# read line by line and never sourced, so a value cannot run anything. Each value the template takes is checked before
# it is written in, so none can add Caddyfile of its own.

# The per-IP limits (2026-12-16, the orchestrator's decision): tight on the identity's public writes, wide on the rest.
CADDYFILE_AUTH_RATE_EVENTS_DEFAULT=30
CADDYFILE_AUTH_RATE_WINDOW_DEFAULT=1m
CADDYFILE_PAGE_RATE_EVENTS_DEFAULT=1200
CADDYFILE_PAGE_RATE_WINDOW_DEFAULT=1m

# install_env_value FILE KEY: the value of KEY in FILE, without its quotes; nothing when FILE does not set it.
install_env_value() {
  awk -v key="$2" '
    index($0, key "=") == 1 {
      value = substr($0, length(key) + 2)
      if (value ~ /^".*"$/ || value ~ /^\047.*\047$/) value = substr(value, 2, length(value) - 2)
      found = value
    }
    END { printf "%s", found }
  ' "$1"
}

# caddyfile_write TEMPLATE PARAMS OUT: writes OUT whole, or refuses on stderr and leaves OUT as it was.
caddyfile_write() {
  cf_domain=$(install_env_value "$2" DOMAIN)
  cf_email=$(install_env_value "$2" ACME_EMAIL)
  cf_ips=$(install_env_value "$2" ALLOWED_IPS)
  cf_auth_events=$(install_env_value "$2" EDGE_AUTH_RATE_EVENTS)
  cf_auth_window=$(install_env_value "$2" EDGE_AUTH_RATE_WINDOW)
  cf_page_events=$(install_env_value "$2" EDGE_PAGE_RATE_EVENTS)
  cf_page_window=$(install_env_value "$2" EDGE_PAGE_RATE_WINDOW)
  cf_auth_events=${cf_auth_events:-$CADDYFILE_AUTH_RATE_EVENTS_DEFAULT}
  cf_auth_window=${cf_auth_window:-$CADDYFILE_AUTH_RATE_WINDOW_DEFAULT}
  cf_page_events=${cf_page_events:-$CADDYFILE_PAGE_RATE_EVENTS_DEFAULT}
  cf_page_window=${cf_page_window:-$CADDYFILE_PAGE_RATE_WINDOW_DEFAULT}
  [ -n "$cf_domain" ] || { echo "install.env has no DOMAIN." >&2; return 1; }
  [ -n "$cf_email" ] || { echo "install.env has no ACME_EMAIL." >&2; return 1; }
  printf '%s' "$cf_domain" | grep -Eqx '[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*' ||
    { echo "DOMAIN in install.env is not a name like dmz.example.com." >&2; return 1; }
  printf '%s' "$cf_email" | grep -Eqx '[A-Za-z0-9._%+-]+@([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,63}' ||
    { echo "ACME_EMAIL in install.env is not an e-mail address." >&2; return 1; }
  if [ -n "$cf_ips" ]; then
    printf '%s' "$cf_ips" | grep -Eqx '[0-9A-Fa-f.:]+(/[0-9]{1,3})?( [0-9A-Fa-f.:]+(/[0-9]{1,3})?)*' ||
      { echo "ALLOWED_IPS in install.env is not a list of addresses like 203.0.113.7 198.51.100.0/24." >&2; return 1; }
  fi
  for cf_limit in "EDGE_AUTH_RATE_EVENTS $cf_auth_events" "EDGE_PAGE_RATE_EVENTS $cf_page_events"; do
    printf '%s' "${cf_limit#* }" | grep -Eqx '[1-9][0-9]{0,8}' ||
      { echo "${cf_limit%% *} in install.env is not a whole number above 0." >&2; return 1; }
  done
  for cf_limit in "EDGE_AUTH_RATE_WINDOW $cf_auth_window" "EDGE_PAGE_RATE_WINDOW $cf_page_window"; do
    printf '%s' "${cf_limit#* }" | grep -Eqx '[1-9][0-9]{0,5}(ms|s|m|h)' ||
      { echo "${cf_limit%% *} in install.env is not a time like 1m or 30s." >&2; return 1; }
  done
  # The values are checked above: none holds a quote, a brace, a backslash, an ampersand or a line break.
  awk -v heading=1 -v domain="$cf_domain" -v email="$cf_email" -v ips="$cf_ips" -v auth_events="$cf_auth_events" -v auth_window="$cf_auth_window" -v page_events="$cf_page_events" -v page_window="$cf_page_window" '
    # The heading of the template is about the template: the file written gets its own.
    NR == 1 {
      print "# Written by DmzBot\047s installer (deploy/install.sh) from Caddyfile.template and install.env, and written again"
      print "# by each run of it and each update (update.sh): change install.env beside this file, never this file."
    }
    heading && /^#/ { next }
    { heading = 0 }
    /# only with ALLOWED_IPS: begin/ { skipping = (ips == ""); next }
    /# only with ALLOWED_IPS: end/ { skipping = 0; dropped = (ips == ""); next }
    skipping { next }
    # The blank line after lines left out goes with them, as caddy fmt would have it.
    dropped && /^[ \t]*$/ { dropped = 0; next }
    { dropped = 0 }
    {
      gsub(/\{\$DOMAIN\}/, domain)
      gsub(/\{\$ACME_EMAIL\}/, email)
      gsub(/\{\$ALLOWED_IPS\}/, ips)
      gsub(/\{\$EDGE_AUTH_RATE_EVENTS\}/, auth_events)
      gsub(/\{\$EDGE_AUTH_RATE_WINDOW\}/, auth_window)
      gsub(/\{\$EDGE_PAGE_RATE_EVENTS\}/, page_events)
      gsub(/\{\$EDGE_PAGE_RATE_WINDOW\}/, page_window)
      if ($0 ~ /\{\$[A-Za-z_]+\}/) { print "The Caddyfile template names a value install.env does not give: " $0 > "/dev/stderr"; exit 1 }
      print
    }
  ' "$1" >"$3.tmp" || { rm -f "$3.tmp"; return 1; }
  mv "$3.tmp" "$3"
}
