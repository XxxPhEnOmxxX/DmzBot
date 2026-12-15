# Company install on a real VM

<!-- PENDENTE 12-09: rascunho da Tarefa 9 (roteiro da Tarefa 10). Os passos marcados dependem das Tarefas 3, 4, 5, 6 e 8; nenhum marcador "PENDENTE 12-09" pode sobrar no fechamento. -->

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

<!-- PENDENTE 12-09 (Tarefas 5 e 6): a conferência das imagens e as opções do install.sh. -->

1. On the VM, download the release's `dmzbot-deploy-<version>.tar.gz`, its signature `dmzbot-deploy-<version>.tar.gz.sigstore.json` and `SHA256SUMS.txt`.
2. Check them as the guide's "Download and check the package" says: `sha256sum --check --ignore-missing SHA256SUMS.txt` passes, and `cosign verify-blob`, with `release.yml@refs/heads/main` as the identity, answers `Verified OK`.
3. Unpack the package and run, with the token and the SMTP address in files:

```sh
sudo ./install.sh --domain <domain> --acme-email <address> --ghcr-token-file ./ghcr-token \
  --age-recipient <age1…> --owner-email <owner> [--allowed-ips "<list>"] [--smtp-url-file ./smtp-url --smtp-from "<from>"]
```

Keep the terminal's output for the report, **without the owner's link**.

## Acceptance checks

Each check names the spec's acceptance criterion it proves. Record each result as passed, failed, or could not be run, with the reason.

### 1. The checked package installs server mode, with HTTPS and the owner's link only in the terminal

1. The installer ends with the owner's link. Search the VM for the link's token; it must not appear anywhere: `sudo grep -r "<token>" /opt/dmzbot /var/log /var/lib/docker/containers 2>/dev/null` finds nothing. Search for the token itself, not the whole link.
2. Open the link in a browser: the certificate is valid for the domain, the owner sets a password and signs in.
3. `curl -s https://<domain>/api/health` answers `{"ok":true}`. `curl -sI https://<domain>/api/health` answers `401`: only `GET` is public.
4. `curl -s https://<domain>/.well-known/dmzbot/environment` shows `shellApi` and no version. <!-- PENDENTE 12-09 (Tarefa 6): shellApi no descritor. -->
5. `curl -s -o /dev/null -w '%{http_code}' https://<domain>/api/bots` answers `401` or `403` with no session.

### 2. The edge

<!-- PENDENTE 12-09 (Tarefa 3): o modelo do Caddyfile; os limites e a lista vêm do install.env. -->

1. **HSTS:** `curl -sI https://<domain>/` shows `Strict-Transport-Security: max-age=31536000`.
2. **List of addresses:** from an address outside the list, any page answers `403`; from one inside, it loads.
3. **Limit:** many sign-in attempts in a row from one address reach `429` before the application's own lock.
4. **WAF:**
   - A Core Rule Set test payload on the sign-in route, `/api/identity/sign-in`, is blocked.
   - The same payload on the signed-in API is let through and recorded in Caddy's log.
   - The event stream keeps flowing for a signed-in person.
5. **Real address:** the server's audit (`Settings → Audit`) shows the client's real address for a sign-in, over IPv4 and over IPv6. A forged `X-Forwarded-For` sent from the client does not change it.

### 3. No image without the right signature runs

<!-- PENDENTE 12-09 (Tarefas 5 e 8): a recusa no install.sh e no update.sh; o e2e prova a recusa, aqui só se confere a release real. -->

1. `cosign verify` of the running images' digests passes with `--certificate-identity https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/docker.yml@refs/tags/v<version>` and `--certificate-oidc-issuer https://token.actions.githubusercontent.com`.
2. The installer's output shows the check for both images (`dmz` and `caddy`).
3. `ps -ef` during the install never shows the token.

### 4. The daily backup is encrypted, rotated and restorable, and the restore ends the sessions

<!-- PENDENTE 12-09 (Tarefa 7, ligação no install.sh): a unidade e o timer diário. -->

1. `systemctl list-timers` shows the backup's daily timer.
2. Run `sudo /opt/dmzbot/backup.sh`. A file appears in `/var/backups/dmzbot/daily/` (folder `700`, file `600`), and `head -c 30` of the file shows the `age` header, not a tar.
3. With `--backup-copy-command`, the copy arrives where the command puts it.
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
2. **Operator access.** A `docker exec` into the `dmz` container appears in `ausearch -k <key>`. <!-- PENDENTE 12-09 (Tarefa 7, trilha B): a chave da regra do auditd e a retenção do log do sshd. -->

## Report

Record the following:

- the release's version;
- the VM's size;
- the token's expiry date;
- each check's result, with its evidence: commands and their output with secrets removed, and screenshots of the browser steps;
- what could not be run, and why.
