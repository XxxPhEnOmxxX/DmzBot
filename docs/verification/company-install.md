# Company install on a real VM

This is the check by hand of [Install for a company on a VM](../deploy-vps.md). Run it on a real VM with a real domain before the first client, and again for each change that this recipe covers.

The e2e in Actions proves the same install on a runner with an `.internal` name and Caddy's own CA. This recipe proves what the e2e cannot:

- a real domain with a valid certificate;
- the client's real address at the edge, over IPv4 and IPv6;
- a signed release image pulled with the VM's own token;
- mail delivered to a real mailbox.

The VM runs only signed release images, so each check uses a **test release**. The `Release` workflow leaves a draft; the user publishes it (ADR 0009). There is no other channel and no pre-release image.

## What the user provides

The person running this recipe does not do these; the user does:

1. **The VM.**
   - Ubuntu 24.04 on x86-64, with Docker.
   - At least 2 CPU cores, 3.5 GB of memory and 20 GB free, plus the room the data quota needs (see below).
   - Ports 80 and 443 free.
   - The kernel setting `kernel.apparmor_restrict_unprivileged_userns=1` left as Ubuntu ships it.
2. **A real domain** with an `A` record (and an `AAAA` record, for the IPv6 check) pointing at the VM. On Cloudflare, use **DNS only**.
3. **The private repository** (ADR 0009).
4. **A test release.** Run the `Release` workflow on a commit with green CI. It leaves the draft `v<version>` with notes in `docs/releases/<version>.md`. The user publishes the draft, which creates the tag and the signed images.
5. **A classic GitHub token** with only `read:packages`, from the user's account, for this VM only, with an expiry date. Write the expiry down in the report.
6. **An `age` key pair.** The public key goes to the installer; the private key stays off the VM.
7. **The certificate authority's email address.** If wanted: a list of allowed addresses, and an SMTP address (otherwise a local mailbox, as the guide describes).

## Install

1. On the VM, download the release's `dmzbot-deploy-<version>.tar.gz`, its signature `dmzbot-deploy-<version>.tar.gz.sigstore.json` and `SHA256SUMS.txt`.
2. Check them as the guide's "Download and check the package" says: `sha256sum --check --ignore-missing SHA256SUMS.txt` passes, and `cosign verify-blob`, with `release.yml@refs/heads/main` as the identity, answers `Verified OK`.
3. Unpack the package and run, with the token and the SMTP address in files:

```sh
chmod 600 ./ghcr-token ./smtp-url ./copy-command
sudo ./install.sh --domain <domain> --acme-email <address> --ghcr-token-file ./ghcr-token \
  --age-recipient <age1…> --owner-email <owner> [--allowed-ips "<list>"] \
  [--smtp-url-file ./smtp-url --smtp-from "<from>"] [--backup-copy-command-file ./copy-command]
```

The installer refuses a token, SMTP or copy-command file that others on the VM can read. Run it from a terminal, so it prints the owner's link.

Keep the terminal's output for the report, **without the owner's link**.

## Acceptance checks

Each check names the spec's acceptance criterion it proves. Record each result as passed, failed, or could not be run, with the reason.

### 1. The checked package installs server mode, with HTTPS and the owner's link only in the terminal

1. The installer ends with the owner's link. Search the VM for the link's token; it must not appear anywhere: `sudo grep -r "<token>" /opt/dmzbot /var/log /var/lib/docker/containers 2>/dev/null` finds nothing. Search for the token itself, not the whole link.
2. Open the link in a browser: the certificate is valid for the domain, the owner sets a password and signs in.
3. `curl -s https://<domain>/api/health` answers `{"ok":true}`. `curl -sI https://<domain>/api/health` answers `401`: only `GET` is public.
4. `curl -s https://<domain>/.well-known/dmzbot/environment` shows the server's `environmentId` and `label`, and no version.
5. `curl -s -o /dev/null -w '%{http_code}' https://<domain>/api/bots` answers `401` or `403` with no session.

### 2. The edge

The limits and the list are the lines `EDGE_AUTH_RATE_EVENTS`, `EDGE_AUTH_RATE_WINDOW`, `EDGE_PAGE_RATE_EVENTS`, `EDGE_PAGE_RATE_WINDOW` and `ALLOWED_IPS` of `/opt/dmzbot/install.env`; the installer writes `/opt/dmzbot/Caddyfile` from them.

1. **HSTS:** `curl -sI https://<domain>/` shows `Strict-Transport-Security: max-age=31536000`.
2. **List of addresses:** from an address outside the list, any page answers `403`; from one inside, it loads.
3. **Limit:** more than `EDGE_AUTH_RATE_EVENTS` (30) sign-in attempts in `EDGE_AUTH_RATE_WINDOW` (1 minute) from one address reach `429` before the application's own lock.
4. **WAF:**
   - A Core Rule Set test payload on the sign-in route, `/api/identity/sign-in`, is blocked.
   - The same payload on the signed-in API is let through and recorded in Caddy's log.
   - The event stream keeps flowing for a signed-in person.
5. **Real address:** the server's audit (`Settings → Audit`) shows the client's real address for a sign-in, over IPv4 and over IPv6. A forged `X-Forwarded-For` sent from the client does not change it.

### 3. No image without the right signature runs

This is the check on the real release. The e2e in Actions proves the refusal itself, with a wrong signature.

1. `cosign verify` of the running images' digests passes with `--certificate-identity https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/docker.yml@refs/tags/v<version>` and `--certificate-oidc-issuer https://token.actions.githubusercontent.com`.
2. The installer's output shows the check for both images (`dmz` and `caddy`), and `/opt/dmzbot/.env` names each by digest (`@sha256:…`), never by tag.
3. `ps -ef` during the install never shows the token, and `/etc/dmzbot/ghcr-token` is mode `600`, owned by root.
4. `sudo /opt/dmzbot/update.sh` to the second test release shows the signature check before it stops the server.

### 4. The daily backup is encrypted, rotated and restorable, and the restore ends the sessions

1. `systemctl list-timers dmzbot-backup.timer` shows the backup's daily timer.
2. Run `sudo /opt/dmzbot/backup.sh`. A file appears in `/var/backups/dmzbot/daily/` (folder `700`, file `600`), and `head -c 30` of the file shows the `age` header, not a tar.
3. With `--backup-copy-command-file`, the copy arrives where the command puts it, and `ps -ef` during the copy does not show its credential.
4. Sign in from a second browser. On your own computer, copy the backup over and restore it:

   ```sh
   sudo /opt/dmzbot/restore.sh <file> --identity-file - < <private key>
   ```

   - Both browsers are signed out and sign in again.
   - What was in the data before the restore is in `/opt/dmzbot/data.before-restore-<time>`.
   - The VM has no copy of the private key.

### 5. The documentation teaches only server mode for a VM

The guide, followed from top to bottom, gets to the owner's first sign-in with no step it does not describe, and nothing in it pairs, pipes a script into `sudo sh`, or uses Podman.

### 6. No secret in a log, process argument or commit

During the install, an update and a restore:

- `ps -ef` and `journalctl` never show the token, the SMTP password, the private key or the owner's link;
- `docker compose logs` never shows them either.

### 7. The user checked this VM

The user reads this report, checks it on the VM, and says so. Only then does the 2026-12-12-09 line become `verificada`.

### Disk space and operator access

1. **Data file system.** `findmnt /opt/dmzbot/data` shows the data on its own file system of the quota's size. Fill it in a test install past 80 %: the server warns whoever manages it. Past 95 %, an upload is refused with a translated message.
2. **Operator access.**
   - A `docker exec` into the `dmz` container appears in `sudo ausearch -if /var/log/audit/audit.log -k dmzbot-docker -i`.
   - `journalctl -u ssh` shows your own SSH sign-in, and `/etc/systemd/journald.conf.d/dmzbot.conf` keeps the journal on disk for 180 days, at most 1 GB.

## Not proven outside the real VM

The e2e in Actions and the tests on the development machine cannot prove these. Each one says what to check on the real VM, with the real domain and a test release. If one fails, record it in the report and do not publish the install to a client.

1. **Signed images from the real registry.** The installer installs cosign 3.1.6 and checks each image, by digest, against `docker.yml` at the release's tag. The e2e proves the refusal with a wrong signature; only the real GHCR proves that a real release's images pass, with the VM's own token. Check: the install ends with both images by digest, `cosign verify` as in section 3 passes, and an update to a second test release passes the check too.
2. **The package's signature.** Check `cosign verify-blob` of the real `dmzbot-deploy-<version>.tar.gz` with `release.yml@refs/heads/main`, as the guide says, and that the installer's files come from the unpacked package.
3. **The data's own file system after a reboot.** Reboot the VM. `findmnt /opt/dmzbot/data` still shows the data's file system, the server is `healthy` and the owner can sign in. The mount unit has to come before Docker.
4. **The client's real address at the edge.** Caddy runs in the host's network, and the e2e proves the address in IPv4 and in IPv6 on a runner. On the VM, from a client of its own, over IPv4 and over IPv6 if the domain has an AAAA record, the edge's log and the list of allowed addresses must see that address and not the host's. Ports 80 and 443 are the host's now: check that the host's firewall (`ufw`, for example) lets in both, 80 as well because the certificate is issued over it, and that `sudo ss -ltnp 'sport = :443'` names `caddy`.
5. **The browser inside the box on Ubuntu 24.04.** With `kernel.apparmor_restrict_unprivileged_userns=1` as Ubuntu ships it, open a page in a bot's browser. It must work with no `No usable sandbox!` and no AppArmor `DENIED` for `userns` in `sudo journalctl -k --since -10m`. If it fails, keep the `DENIED` line; `deploy/box/prepare-host.sh` is where the fix goes. The development machine has a different kernel (26.04) and runs a system container, so it cannot prove this.
6. **A mailbox the server can reach.** The server runs in a container, so the VM's `127.0.0.1` is not its own. With a real SMTP address, a sign-in code and an invitation reach a real mailbox. A local mailbox is not documented until a way for the container to reach it is proven.
7. **The record of the operator's access.** The development machine has no `auditctl`, so only the VM proves the rule. After the install, `sudo auditctl -l` lists the `dmzbot-docker` rule, and `sudo ausearch -if /var/log/audit/audit.log -k dmzbot-docker -i` shows a `docker compose exec` (the file is named because `ausearch` reads standard input when it is not a terminal). After `sudo systemctl restart systemd-journald`, `sudo auditctl -s` still says `enabled 1`: the journal's drop-in turns the audit back on.
8. **The daily backup on its own.** The day after the install, `/var/backups/dmzbot/daily/` has a new file the timer made and `journalctl -u dmzbot-backup.service` shows no failure. Restore it as section 4 says. After the restore, `/opt/dmzbot/data/.dmzbot` has the owner and mode it had before, the server starts and `docker compose exec dmz dmzbot identity audit verify` answers `whole`.
9. **The Update server button.** In Settings, as an admin, **Update server** under **Updates** updates to the second test release, and a bad release rolls back.
10. **Full disk.** The check "Disk space and operator access" fills the data file system to 80 % and 95 %; the backups' partition must still have room for `backup.sh`'s own check.

## Report

Record the following:

- the release's version;
- the VM's size;
- the token's expiry date;
- each check's result, with its evidence: commands and their output with secrets removed, and screenshots of the browser steps;
- what could not be run, and why.
