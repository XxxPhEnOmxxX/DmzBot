# Install for a company on a VM

Each company gets its own VM, and DmzBot runs there in **server mode**:

- people sign in with their email address and password;
- the owner invites the team;
- everyone uses the web app at the company's `https://` address.

There is no pairing and no other way in, and you never install by piping a script from the internet into `sudo sh`.

> **What protects the install**
>
> - A Caddy edge built for DmzBot: a web application firewall (Coraza with the OWASP Core Rule Set), a limit on attempts per address, HSTS, and an optional list of allowed addresses.
> - Images published by this project and signed, and checked on the VM before they run.
> - The bots, each in its box.
> - An encrypted backup every day.

## What you need

- **A VM for the company.**
  - Ubuntu 24.04 on x86-64, with at least 2 CPU cores and 3.5 GB of memory.
  - Free disk for the data: at least 35 GB for the smallest data size (10 GB), or three times the data's size plus 5 GB. See [The data's own disk space](#the-datas-own-disk-space).
  - Ports 80 and 443 free, and root on the VM.
  - The installer checks all of this before it changes anything. When Docker or its Compose plugin is missing, `--install-docker` installs them.
- **A domain name** for the company, such as `dmz.acme.example`, with an `A` record that points at the VM. On Cloudflare, set the record to **DNS only**: the edge gets its own certificate and must see each visitor's real address.
- **An email address for the certificate authority** (`--acme-email`). The certificate authority writes there about certificate problems.
- **A token to pull the images**, one per VM.
  - Make it a classic GitHub token with only `read:packages`, from the account that can read this project's packages, and give it an expiry date.
  - Write down when it expires: the VM stops getting updates on that day.
  - Revoke it when you retire the VM.
- **An `age` key pair for the backups.** The public key goes on the VM. The private key stays off it, with whoever will restore. To make one on your own computer, run `age-keygen -o dmzbot-acme.key`; it prints the public key, `age1…`.
- **The owner's email address**: the first person to sign in.
- **Optional:** the company's list of allowed addresses, and its mail server (SMTP) for sign-in codes and invitations.

## Download and check the package

The installer comes as a package attached to each release, `dmzbot-deploy-<version>.tar.gz`. Its signature comes with it, `dmzbot-deploy-<version>.tar.gz.sigstore.json`, and the release's `SHA256SUMS.txt` lists both.

1. Install cosign 3.1.6, checked against its published checksum:

   ```sh
   curl -fsSLO https://github.com/sigstore/cosign/releases/download/v3.1.6/cosign-linux-amd64
   echo "318a99ade4156a0c4113aa983b46c0a0830fa7896a096c63121ee47b610a94c6  cosign-linux-amd64" | sha256sum --check
   sudo install -m 755 cosign-linux-amd64 /usr/local/bin/cosign
   ```

2. On the VM, download the package, its signature and `SHA256SUMS.txt` from the release.
3. Check them before you run anything:

   ```sh
   sha256sum --check --ignore-missing SHA256SUMS.txt
   cosign verify-blob \
     --bundle dmzbot-deploy-<version>.tar.gz.sigstore.json \
     --certificate-identity https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/release.yml@refs/heads/main \
     --certificate-oidc-issuer https://token.actions.githubusercontent.com \
     dmzbot-deploy-<version>.tar.gz
   ```

   cosign must answer `Verified OK`: DmzBot's own release workflow, run from its `main` branch, signed this package. If either check fails, do not run the package.

The installer installs cosign 3.1.6 itself, after checking its checksum, and uses it on each image, `dmz` and `caddy`, before it starts them. The image is used only by the digest cosign checked, and only when this project's `docker.yml` workflow, at the release's tag, signed it (`https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/docker.yml@refs/tags/v<version>`, issued by `https://token.actions.githubusercontent.com`). It refuses any other image, and no setting turns the check off.

## Install

Unpack the package and run the installer as root:

```sh
tar -xzf dmzbot-deploy-<version>.tar.gz && cd dmzbot-deploy-<version>
sudo ./install.sh \
  --domain dmz.acme.example \
  --acme-email ops@example.com \
  --ghcr-token-file ./ghcr-token \
  --age-recipient age1… \
  --owner-email owner@acme.example
```

The first install needs all five, plus `--domain`. A later run reads them from `install.env`, so it needs only what you want to change. Optional flags:

- `--allowed-ips "203.0.113.0/24 198.51.100.7"`: only these addresses reach DmzBot. `--allowed-ips ""` lets everyone in again.
- `--smtp-url-file ./smtp-url --smtp-from "DmzBot <dmz@acme.example>"`: they go together. The file holds one line, like `smtps://user:PASSWORD@smtp.example.com:465`. Write a `'` in the password as `%27` and a `\` as `%5C`.
- `--backup-copy-command-file ./copy-command`, explained in [Back up](#back-up). `--backup-copy-command-file ""` stops copying.
- `--install-docker` installs Docker when it is missing, without asking.
- `--dir /opt/dmzbot` is where the install lives, and `/opt/dmzbot` is what this guide uses.

Secrets never go on the command line, where any user of the VM can read them:

- The installer reads the token from a file (`--ghcr-token-file -` reads it from standard input), and the SMTP address and the copy command from files. It refuses a file that others on the VM can read: run `chmod 600` on it first. You can delete those files afterwards.
- It keeps the token in `/etc/dmzbot/ghcr-token`, readable only by root, and signs in to `ghcr.io` with it through standard input.
- It refuses an `age` private key (`AGE-SECRET-KEY-…`) without repeating it: only the public key, `age1…`, goes on the VM.

The installer does this, in order:

1. checks the VM, and changes nothing when a check fails;
2. writes the installation's settings. `/opt/dmzbot/install.env` holds the domain, the certificate email, the list of allowed addresses, the edge's limits, the `age` public key and the name of the copy script. `/opt/dmzbot/.env` holds the images, the server's memory and CPU limits, the data's size and the SMTP address. Both are readable only by root;
3. signs in to the image registry, then checks and pulls the images;
4. prepares the host for the bots' box and writes the edge's `Caddyfile`;
5. gives the data folder its own file system;
6. sets up the record of the operator's access and the daily backup;
7. starts the server and its edge;
8. waits for the server to answer `{"ok":true}`, waits for the HTTPS address, and prints the owner's link.

To repair an install, run the installer again with `--domain`. To only check the VM, add `--check`. To stop the server and keep the data, the settings and the backups, run `sudo ./install.sh --uninstall`.

The installer also turns on `dmzbot-health.timer`: every minute the VM checks the server's healthcheck and restarts a server that is running and `unhealthy`, which Docker alone does not do. It leaves alone a server that started less than 5 minutes ago, one that is stopped, and one an update is working on. Each restart is written in the journal: `journalctl -u dmzbot-health`.

### The data's own disk space

The data folder is a file system of its own, of a fixed size, so a company that fills it cannot fill the VM. Whoever manages the server gets a warning at 80 %, and new uploads are refused at 95 %.

| Setting | What it does |
| --- | --- |
| `DATA_QUOTA_GB` | The size of the data's file system, in GB: an ext4 image at `/var/lib/dmzbot/data.img`, mounted by systemd. When it is not set: the smaller of 50 and a third of the free disk after 5 GB, rounded down. Never below 10. |
| `DATA_DISK` | A whole disk for the data instead, such as `/dev/sdb`. The installer formats **only an empty disk**, with no file system and no partitions. It refuses any other disk and says why. With `DATA_DISK`, the data's size is the disk's size, and `DATA_QUOTA_GB` is not used. |

Set them in the installer's environment, for example `sudo DATA_QUOTA_GB=80 ./install.sh …`. The installer writes the one it used to `/opt/dmzbot/.env`, and later runs use it.

The installer refuses when the VM cannot hold the data:

- **With `DATA_QUOTA_GB`:** it needs free disk for **three times the data's size, plus 5 GB**. That covers the file system itself, the copy an update makes first, and a backup.
- **With `DATA_DISK`:** it needs twice the disk's size, plus 5 GB, free beside the disk.

## The owner

At the end, the installer runs `dmzbot owner create --email` with the address you gave in `--owner-email`, and prints the owner's set-up link. The link appears **only in the terminal**, never in a log, and it works once, for one hour. The owner opens it, chooses a password, and is in.

When the installer's output goes to a file or a pipe, it does not make the link, because a log must not hold a link that signs in as the owner. It prints the command below and says why.

If the link expires or is lost before the owner signs in, make another one on the VM:

```sh
cd /opt/dmzbot && sudo docker compose exec dmz dmzbot owner create --email owner@acme.example
```

After the owner has signed in once, `owner create` refuses. Use `owner recover` instead, which gives the owner a one-hour link to set a new password:

```sh
cd /opt/dmzbot && sudo docker compose exec dmz dmzbot owner recover
```

## Email

People get a code by email when they sign in, and invitations go by email too. Either give the installer the company's SMTP address (`--smtp-url-file` with `--smtp-from`), or let the owner set it up at `https://<domain>/configurar`. The installer keeps the address in `/opt/dmzbot/.env` and nowhere else, because it holds a password. The server sends mail only over TLS, except to a mail server on its own machine.

### A local mailbox for tests

A test install can use a local mailbox instead of a real mail server. A local mailbox is a program, such as [Mailpit](https://mailpit.axllent.org/), that accepts every message, delivers none, and shows them on a page. You read the codes and invitation links there and pass them on by hand.

- The server accepts plain `smtp://`, with no TLS and no account, only for a loopback address.
- The server runs in a container, where `127.0.0.1` is the container's own loopback and not the VM's. A mailbox listening on the VM's `127.0.0.1` is therefore not at `smtp://127.0.0.1:1025` for the server, and this guide gives no recipe that reaches it until the check on a real VM proves one. The [check by hand](verification/company-install.md#not-proven-outside-the-real-vm) lists it.
- If you run a mailbox, read its page through an SSH tunnel, such as `ssh -L 8025:127.0.0.1:8025 <vm>`, and never open its port.
- Never use it for a company's real install: no one would receive their codes.

## Invite the team

The owner invites people from **Settings → People** and chooses what each person may do with a profile from **Settings → Profiles**. The owner also decides who sees which bots. An invited person sets a password from the emailed link, then signs in with that password and the emailed code whenever DmzBot asks for one.

## The edge

Caddy holds the HTTPS certificate and runs in its own container. It is the only thing that listens on the internet; the server itself listens only inside its container, and Caddy reaches it over two sockets that the two containers share.

The installer writes `/opt/dmzbot/Caddyfile` from this project's one template, `/opt/dmzbot/Caddyfile.template`, and `install.env`. `update.sh` writes it the same way, so the domain and the list of addresses survive an update.

This project builds the Caddy image, with two modules at fixed versions:

- **A web application firewall** (Coraza with the OWASP Core Rule Set). It blocks on sign-in, on webhooks (`/hooks/*`), on the public routes and on the pages, only records on the signed-in API and in the body of a webhook's message, and stays off for the event stream, the app's files and the health check. On a route whose address holds a secret (a webhook, a public page, and a request with `code`, `state` or `ticket` in its query), the firewall blocks the same way but writes no message of its rules, which would quote the secret: what it only detects there is recorded nowhere.
- **A limit on requests per address**, with two levels. Sign-in, its code, recovery, unlock, accepting an invitation and the set-up links get the tight one. Everything else, except the app's files, gets a wide one against floods.

Caddy runs in the host's network, so it sees each client's real address, IPv6 included, which the list of addresses and the limits need. Nothing is published by Docker: ports 80 and 443 obey the host's firewall (`ufw`, for example), which Docker no longer goes around. Allow both ports there, and 80 as well as 443, because the certificate is issued over 80.

The limits are lines of `/opt/dmzbot/install.env`. Change a line and run the installer again with `--domain`: it writes the `Caddyfile` again and restarts Caddy.

| Line in `install.env` | Default | What it limits |
| --- | --- | --- |
| `EDGE_AUTH_RATE_EVENTS` and `EDGE_AUTH_RATE_WINDOW` | `30` per `1m` | The tight level, per address. |
| `EDGE_PAGE_RATE_EVENTS` and `EDGE_PAGE_RATE_WINDOW` | `1200` per `1m` | The wide level, per address. |
| `ALLOWED_IPS` | none | The list of allowed addresses, in quotes and separated by spaces. Set it with `--allowed-ips`. |

A company behind one shared address is one address to the edge, so size the limits for the whole company.

The edge also:

- sends HSTS;
- ignores an `X-Forwarded-For` header sent from outside;
- keeps Caddy's admin endpoint off;
- when you give a list of allowed addresses, answers `403` to any address outside it.

## Engines

Install and update engines from **Settings → AI → Providers**, with **Install … here**. The engines go to the data folder, where the bots' box keeps them read-only, and they survive updates.

Never install an engine under the service's home, for example with `npm install --prefix ~/.local`. While the bots' box is on, the server does not run programs from its home folder, because a bot can write there.

On a server that runs outside Docker, install an engine as root under `/usr` instead, and put that `bin` folder on the service's `PATH`. For example:

```sh
sudo npm install --global --prefix /usr/local/lib/dmzbot-engines @anthropic-ai/claude-code
```

## Back up

The installer puts `backup.sh` and `restore.sh` in `/opt/dmzbot`, installs `age` when it is missing, and turns on `dmzbot-backup.timer`. The timer runs `dmzbot-backup.service` as root once a day, at a random time within an hour, and a day the VM was off is made up at boot. See it with `systemctl list-timers dmzbot-backup.timer`.

Every day, `backup.sh` copies the company's data to `/var/backups/dmzbot`, readable only by root, encrypted to the `age` public key you gave at install:

- **SQLite databases:** it copies each one with `sqlite3 .backup` from the running server, so the copy is whole even while people use it. It copies the other files as they are.
- **The bots' data tables (`data.duckdb`):** the running server makes each copy (`dmzbot data snapshot`): it closes that database for the moment of the copy, so the copy is whole. A request for that table waits and goes on after it. A query still running after 10 seconds is cancelled, and a conversation's temporary tables are dropped.
- **Encryption:** it encrypts the archive with `age` before the archive touches the disk. The VM cannot read its own backups.
- **What it keeps:** **7 daily** copies and, for each of the last **4 weeks**, the last copy of that week.
- **Disk space:** before writing, it checks that the backups' partition has free space for at least what the data uses, plus 5 GB. If not, it writes nothing, keeps the copies it has, and fails with a message in the journal (`journalctl -u dmzbot-backup.service`).
- **A copy off the VM:** with `--backup-copy-command-file FILE`, the installer keeps what the file says, byte for byte, as a script of root's alone, `/opt/dmzbot/backup-copy.sh`. After each backup, `backup.sh` runs it with the new file's path as `$1`, for example an `rclone copy "$1"` to the company's storage. A credential goes in a file the commands name, such as rclone's `--config`, never on their command line, where `ps` would show it. If the copy fails, the local file stays, and the run fails so you see it.
- **A failed backup:** whoever manages bots is told in the app, in their notifications, once for each failed run, the copy off the VM included. `backup.sh` records how each run ended in `/var/lib/dmzbot-backup/status`, which the server reads; `dmzbot-backup-failed.service` records a run that was cut off. An install made before this needs the installer run once more.

To run a backup by hand at any time:

```sh
sudo /opt/dmzbot/backup.sh
```

## Restore

Bring the private key to the VM only for the restore. Pass it through standard input, so it never lands on the disk:

```sh
sudo /opt/dmzbot/restore.sh /var/backups/dmzbot/daily/dmzbot-2026-12-14.tar.age --identity-file - < dmzbot-acme.key
```

`--identity-file KEY` takes the key as a file instead. With `-`, the key is read from standard input and held only in memory.

The restore does this, in order:

1. Decrypts and checks the backup. A wrong key, or a file that is not a backup, changes nothing.
2. Stops the server and puts the backup's data in place.
3. **Ends every session the backup holds**, so everyone signs in again.
4. Starts the server and waits up to two minutes for it to answer its health check. If it does not, the restore fails and says where to look.

The data it replaced is kept beside it, in `/opt/dmzbot/data.before-restore-<time>`. Remove that folder once all is well.

If you give the key as a file, the restore deletes the file from the VM when it ends, whether it worked or not.

If the sessions could not be ended, the server stays stopped, and the message gives the command that finishes the job.

The workspace export in **Settings** is a different thing: it moves one workspace between servers, not the whole install.

## Update

```sh
sudo /opt/dmzbot/update.sh
```

The installer puts `update.sh` there. It takes the stable version, or one you name:

- `--version X.Y.Z` updates to that released version;
- `--check` says what would change and changes nothing;
- `--rollback` puts back the version and the data from before the last update. It asks first; `--yes` answers for you. What people wrote after that update is lost.

An update:

- checks the new image's signature, as the installer does, before it stops the running version;
- changes only the server's image. The edge's image (`caddy`) changes when you run the installer again with `--version X.Y.Z`, which checks its signature too;
- copies the data aside first, and checks the copy file by file;
- reads `install.env` and writes the `Caddyfile` again from it, and never changes `install.env`;
- starts the new version and waits until it answers and can still start bots;
- goes back to the previous version and data when the new version does not answer.

An update needs free disk for that copy of the data: see [The data's own disk space](#the-datas-own-disk-space). The **Update server** button under **Updates** in Settings runs this same script.

## Operator access

Mega Dmz operates the VM, so it has technical access to the VM and therefore to the company's data. The installer sets up the record of that access before it starts the server, and `--uninstall` leaves it in place, because it is the VM's record and not DmzBot's:

- **Every SSH sign-in**, in the SSH server's log. The installer keeps the journal on disk (`/etc/systemd/journald.conf.d/dmzbot.conf`: `Storage=persistent`), for 180 days and at most 1 GB. Read it with `journalctl -u ssh`.
- **Every `docker exec`**, and every `docker compose exec`, by an `auditd` rule under the key `dmzbot-docker` (`/etc/audit/rules.d/dmzbot.rules`, which the installer loads and which watches each run of the `docker` client). Read it with `sudo ausearch -if /var/log/audit/audit.log -k dmzbot-docker -i`.

Use `docker exec` only to run DmzBot's own commands, such as `dmzbot owner create`.

## Troubleshooting

**The page never loads, or shows a certificate error.** Caddy could not get a certificate. Check that the name resolves to the VM, that the record is **DNS only**, and that ports 80 and 443 are open. For the reason, run `cd /opt/dmzbot && sudo docker compose logs caddy`.

**Everyone gets `403`.** The list of allowed addresses does not include the addresses people come from. Check the list in `/opt/dmzbot/install.env`.

**The server does not start and says its data "was written by a newer DmzBot".** An older version was started on data that a newer version had already changed. Nothing was changed. Install the version the message names, or restore a backup made before that update.

**Something else.** Run `cd /opt/dmzbot && sudo docker compose logs dmz --tail 100` to see the server's startup lines.

### Ubuntu 24.04 browser sandbox

In the installation this guide describes, the bots and their browser run inside the server's container, in the bots' box. The installer prepares the host for it with `deploy/box/prepare-host.sh`: it installs two profiles, a seccomp one (`/etc/dmzbot/seccomp-dmz-home.json`) and an AppArmor one (`dmz-home-narrow`, in `/etc/apparmor.d`), which let the container build the box's sandbox and nothing more. It changes no kernel setting and no Docker setting.

If Chrome reports `No usable sandbox!` and `sudo journalctl -k --since -10m` shows an AppArmor `DENIED` for `userns`, Ubuntu is blocking the browser's sandbox. [Chromium documents this restriction](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md). Run `sudo sh /opt/dmzbot/box/prepare-host.sh` again and keep the `DENIED` line: the browser inside the box on Ubuntu 24.04 with `kernel.apparmor_restrict_unprivileged_userns=1` is [not yet proven on a real VM](verification/company-install.md#not-proven-outside-the-real-vm).

Do not add `--no-sandbox`, and do not turn `kernel.apparmor_restrict_unprivileged_userns` off for the whole VM.

On a server that runs outside Docker, an administrator can allow only a trusted copy of Chrome, owned by root. With the bots' box on, as it is unless `DMZ_BOT_BOX=0`, Ubuntu may also need [a second profile, for bubblewrap](#with-the-bots-box-on-also-allow-a-copy-of-bubblewrap). The Chrome profile:

1. Find the service user's downloaded executable:

   ```sh
   find /home/dmzbot/.agent-browser/browsers -type f -name chrome -executable
   ```

   Use its actual `chrome-VERSION` folder in every path below.

2. Copy the whole folder, with its libraries, to a place the service user cannot change:

   ```sh
   sudo install -d -o root -g root -m 0755 /opt/dmzbot-browser
   sudo cp -R /home/dmzbot/.agent-browser/browsers/chrome-VERSION /opt/dmzbot-browser/
   sudo chown -R root:root /opt/dmzbot-browser/chrome-VERSION
   sudo chmod -R go-w /opt/dmzbot-browser/chrome-VERSION
   ```

3. Save this as `/etc/apparmor.d/dmzbot-chrome`, owned by root, with the same `VERSION`. Keep the exact path: a wildcard under the service's home would also allow a replaced executable.

   ```text
   abi <abi/4.0>,
   include <tunables/global>

   profile dmzbot-chrome /opt/dmzbot-browser/chrome-VERSION/chrome flags=(unconfined) {
     userns,
   }
   ```

4. Load the profile:

   ```sh
   sudo apparmor_parser -r /etc/apparmor.d/dmzbot-chrome
   ```

5. Add this line under `[Service]` in the server's systemd unit:

   ```ini
   Environment=AGENT_BROWSER_EXECUTABLE_PATH=/opt/dmzbot-browser/chrome-VERSION/chrome
   ```

6. Run `sudo systemctl daemon-reload` and `sudo systemctl restart dmzbot`.

After a Chrome update, copy the new version, then update both the profile and the unit.

#### With the bots' box on, also allow a copy of bubblewrap

The Chrome profile alone is not enough when the browser starts inside the box. Ubuntu's `bwrap-userns-restrict` profile covers `/usr/bin/bwrap` and puts everything bubblewrap runs under `unpriv_bwrap`, which denies every capability. That profile stays stacked on Chrome's, and a denial wins over a permission, so a `local/` override does not help either.

You have this case when the browser still answers `This host blocks the sandbox the browser runs in` with the steps above in place, and `sudo journalctl -k --since -10m` shows a line like this one:

```text
apparmor="DENIED" operation="capable" profile="unpriv_bwrap" comm="chrome" capability=21 capname="sys_admin"
```

Keep the Chrome profile, and give the service its own copy of bubblewrap with its own profile:

1. Copy bubblewrap to a place the service user cannot change, and that only its group can reach. `dmzbot` is the service's user and group, as in the paths above; use your own if the service runs under another one:

   ```sh
   sudo install -d -o root -g dmzbot -m 750 /opt/dmzbot-box /opt/dmzbot-box/bin
   sudo install -o root -g dmzbot -m 750 /usr/bin/bwrap /opt/dmzbot-box/bin/bwrap
   ```

2. Save this as `/etc/apparmor.d/dmzbot-bwrap`, owned by root:

   ```text
   abi <abi/4.0>,
   include <tunables/global>

   profile dmzbot-bwrap /opt/dmzbot-box/bin/bwrap flags=(unconfined) {
     userns,
   }
   ```

3. Load the profile:

   ```sh
   sudo apparmor_parser -r /etc/apparmor.d/dmzbot-bwrap
   ```

4. Put `/opt/dmzbot-box/bin` first on the service's `PATH`, because the server finds `bwrap` there. If the unit already has an `Environment=PATH=` line, add the folder to the front of that line and keep the others. If it has none, add this under `[Service]`:

   ```ini
   Environment=PATH=/opt/dmzbot-box/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
   ```

5. Run `sudo systemctl daemon-reload` and `sudo systemctl restart dmzbot`. Open a page in a bot's browser: it must start, with no new `DENIED` line in the kernel log.

What this costs in security:

- The processes in the box no longer get the capability denial of Ubuntu's profile. What isolates them is still bubblewrap, the seccomp filter and the credential broker, the same as on a distribution that has no such profile.
- The profile goes with the path, not with the service, so the permissions of step 1 are what limit it: the folders and the file are open to root and to the group `dmzbot` only, and another user of the machine who tries `/opt/dmzbot-box/bin/bwrap` cannot run it. Anyone you add to that group gets the same permission as the service.

The copy does not follow the system's package. Each time the `bubblewrap` package is updated, run the second `install` command of step 1 again, or the server keeps running the old program, without its fixes.

This was measured once, on 2026-12-26, on Ubuntu 26.04 with `kernel.apparmor_restrict_unprivileged_userns=1` and the server outside Docker, as a systemd service. Other Ubuntu versions, 24.04 included, were not measured. A server in Docker uses the installer's profiles and not these steps.

The limit to the service's group was measured the same day on the same machine, with a service user of its own, by changing the group and mode of a copy already in place (`chgrp` and `chmod 750` on both folders and the file): that user ran `bwrap --version`, and another user got `command not found`. Later that day, with the copy restricted that way, the service started with the box on, its self-check at 33 of 34 with the same warning as before, and the browser opened inside the box with no new denial in the kernel log. Not measured: the two `install` commands of step 1 exactly as written here, on a new installation.
