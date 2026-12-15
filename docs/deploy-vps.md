# Install for a company on a VM

<!-- PENDENTE 12-09: rascunho da Tarefa 9. Cada marcador "PENDENTE 12-09" diz a tarefa de que depende; nenhum pode sobrar no fechamento da mudança. -->

Each company gets its own VM, and DmzBot runs there in **server mode**:

- people sign in with their email address and password;
- the owner invites the team;
- everyone uses the web app at the company's `https://` address.

There is no pairing and no other way in, and you never install by piping a script from the internet into `sudo sh`.

> **What protects the install**
>
> - A Caddy edge built for DmzBot: a web application firewall (Coraza with the OWASP Core Rule Set), a limit on attempts per address, HSTS, and an optional list of allowed addresses. <!-- PENDENTE 12-09 (Tarefas 2 e 3): a imagem do Caddy está pronta (Tarefa 2); o Caddyfile que a usa, com WAF, limite, HSTS e lista, é da Tarefa 3. -->
> - Images published by this project and signed, and checked on the VM before they run. <!-- PENDENTE 12-09 (Tarefa 5): a conferência no install.sh e no update.sh; a assinatura no publish é da Tarefa 4. -->
> - The bots, each in its box.
> - An encrypted backup every day. <!-- PENDENTE 12-09 (Tarefa 7, ligação no install.sh): o timer diário que roda o backup.sh. -->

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

<!-- PENDENTE 12-09 (Tarefa 5): a conferência das imagens pelo install.sh e pelo update.sh; o pacote e a assinatura dele já saem do release.yml (Tarefa 4). -->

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

The installer checks each image's signature in the same way before it starts the image. It refuses an image without the right signature, and there is no way around that.

## Install

<!-- PENDENTE 12-09 (Tarefas 3, 5 e 6): as opções --acme-email, --ghcr-token-file, --age-recipient, --owner-email, --allowed-ips, --smtp-url-file, --smtp-from e --backup-copy-command entram nessas tarefas; os nomes abaixo são os da spec. -->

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

Optional flags:

- `--allowed-ips "203.0.113.0/24 198.51.100.7"`
- `--smtp-url-file ./smtp-url --smtp-from "DmzBot <dmz@acme.example>"`
- `--backup-copy-command "…"`, explained in [Back up](#back-up)

Secrets never go on the command line, where any user of the VM can read them:

- The installer reads the token and the SMTP address (which holds its password) from files. You can delete those files afterwards.
- It keeps the token in `/etc/dmzbot/ghcr-token`, readable only by root.

The installer does this, in order:

1. checks the VM;
2. writes the installation's settings to `/opt/dmzbot/install.env`, readable only by root;
3. signs in to the image registry, then checks and pulls the images;
4. prepares the bots' box;
5. starts the server and its edge;
6. waits for the server to answer, and checks the HTTPS address.

To repair an install, run the installer again. To only check the VM, add `--check`.

### The data's own disk space

The data folder is a file system of its own, of a fixed size, so a company that fills it cannot fill the VM. Whoever manages the server gets a warning at 80 %, and new uploads are refused at 95 %.

<!-- PENDENTE 12-09 (Tarefa 3): até a Tarefa 3, DATA_QUOTA_GB e DATA_DISK ficam no .env da instalação; depois, no install.env. -->

| Setting | What it does |
| --- | --- |
| `DATA_QUOTA_GB` | The size of the data's file system, in GB: an ext4 image at `/var/lib/dmzbot/data.img`, mounted by systemd. When it is not set: the smaller of 50 and a third of the free disk after 5 GB, rounded down. Never below 10. |
| `DATA_DISK` | A whole disk for the data instead, such as `/dev/sdb`. The installer formats **only an empty disk**, with no file system and no partitions. It refuses any other disk and says why. With `DATA_DISK`, the data's size is the disk's size, and `DATA_QUOTA_GB` is not used. |

Set them in the installer's environment, for example `sudo DATA_QUOTA_GB=80 ./install.sh …`. The installer keeps the size, and later runs use it.

The installer refuses when the VM cannot hold the data:

- **With `DATA_QUOTA_GB`:** it needs free disk for **three times the data's size, plus 5 GB**. That covers the file system itself, the copy an update makes first, and a backup.
- **With `DATA_DISK`:** it needs twice the disk's size, plus 5 GB, free beside the disk.

## The owner

<!-- PENDENTE 12-09 (Tarefa 6): o install.sh ainda não roda owner create; até lá, rode o comando abaixo à mão. -->

At the end, the installer prints the owner's set-up link. The link appears **only in the terminal**, never in a log, and it works once, for one hour. The owner opens it, chooses a password, and is in.

If the link expires or is lost, make another one on the VM:

```sh
cd /opt/dmzbot && sudo docker compose exec dmz dmzbot owner create --email owner@acme.example
```

After the owner has signed in once, `dmzbot owner recover` gives them a one-hour link to set a new password.

## Email

People get a code by email when they sign in, and invitations go by email too. Either give the installer the company's SMTP address (`--smtp-url-file`), or let the owner set it up on the set-up page. The server sends mail only over TLS, except to a mail server on its own machine.

### A local mailbox for tests

A test install can use a local mailbox instead of a real mail server. A local mailbox is a program, such as [Mailpit](https://mailpit.axllent.org/), that accepts every message, delivers none, and shows them on a page. You read the codes and invitation links there and pass them on by hand.

<!-- PENDENTE 12-09 (Tarefa 8): como o contêiner alcança a caixa local (loopback do host x do contêiner) sai do e2e da Tarefa 8, que a usa; até lá, o exemplo é o da instalação de teste. -->

- Have it listen on loopback only (`127.0.0.1`): port `1025` for mail and `8025` for its page. Point the server at `smtp://127.0.0.1:1025`. The server accepts plain `smtp://`, with no TLS and no account, only for a loopback address.
- Read the page through an SSH tunnel, and never open its port: run `ssh -L 8025:127.0.0.1:8025 <vm>`, then open `http://localhost:8025`.
- Never use it for a company's real install: no one would receive their codes.

## Invite the team

The owner invites people from **Settings → People** and chooses what each person may do with a profile from **Settings → Profiles**. The owner also decides who sees which bots. An invited person sets a password from the emailed link, then signs in with that password and the emailed code whenever DmzBot asks for one.

## The edge

<!-- PENDENTE 12-09 (Tarefa 3): o modelo deploy/caddy/Caddyfile.template, os nomes e os padrões do limite por IP e a lista de IPs no install.env. -->

Caddy holds the HTTPS certificate and runs in its own container. It is the only thing that listens on the internet; the server itself listens only inside its container.

This project builds the Caddy image, with two modules at fixed versions:

- **A web application firewall** (Coraza with the OWASP Core Rule Set). It blocks on sign-in and on the other public routes, only records on the signed-in API, and stays off for the event stream, the static files and the health check.
- **A limit on attempts per address**, on sign-in, on webhooks and on the public pages.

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

<!-- PENDENTE 12-09 (Tarefa 7, ligação no install.sh): a unidade e o timer diário do systemd, a instalação dos scripts e do pacote age. -->

Every day, `backup.sh` copies the company's data to `/var/backups/dmzbot`, readable only by root, encrypted to the `age` public key you gave at install:

- **SQLite databases:** it copies each one with `sqlite3 .backup` from the running server, so the copy is whole even while people use it. It copies the other files as they are.
- **Encryption:** it encrypts the archive with `age` before the archive touches the disk. The VM cannot read its own backups.
- **What it keeps:** **7 daily** copies and, for each of the last **4 weeks**, the last copy of that week.
- **Disk space:** before writing, it checks that the backups' partition has free space for at least what the data uses, plus 5 GB. If not, it writes nothing, keeps the copies it has, and fails with a message in the journal (`journalctl -u <unit>`).
- **A copy off the VM:** with `--backup-copy-command`, it then runs that command with the new file's path as its last argument, for example an `rclone copy` to the company's storage. If the copy fails, the local file stays, and the run fails so you see it.

To run a backup by hand at any time:

```sh
sudo /opt/dmzbot/backup.sh
```

## Restore

<!-- PENDENTE 12-09 (Tarefa 7, ligação no install.sh): onde o install.sh deixa restore.sh e backup.sh; /opt/dmzbot é o esperado. -->

Bring the private key to the VM only for the restore. Pass it through standard input, so it never lands on the disk:

```sh
sudo /opt/dmzbot/restore.sh /var/backups/dmzbot/daily/dmzbot-2026-12-14.tar.age --identity-file - < dmzbot-acme.key
```

The restore does this, in order:

1. Decrypts and checks the backup. A wrong key, or a file that is not a backup, changes nothing.
2. Stops the server and puts the backup's data in place.
3. **Ends every session the backup holds**, so everyone signs in again.
4. Starts the server.

The data it replaced is kept beside it, in `/opt/dmzbot/data.before-restore-<time>`. Remove that folder once all is well.

If you give the key as a file, the restore deletes the file from the VM when it ends, whether it worked or not.

If the sessions could not be ended, the server stays stopped, and the message gives the command that finishes the job.

The workspace export in **Settings** is a different thing: it moves one workspace between servers, not the whole install.

## Update

<!-- PENDENTE 12-09 (Tarefas 3, 5 e 8, e Tarefa 1 da trilha B): o update.sh no modo servidor, a conferência da assinatura antes de parar a versão atual e a leitura do install.env; e a volta que hoje falha com os dados acima de cerca de metade da cota (NC-1 da revisão da Tarefa 1 da trilha B, em correção pelo #9). -->

```sh
sudo /opt/dmzbot/update.sh
```

An update:

- checks the new image's signature before it stops the running version;
- copies the data aside first;
- keeps the installation's settings in `install.env` as they are;
- goes back to the previous version and data when the new version does not answer.

## Operator access

<!-- PENDENTE 12-09 (Tarefa 7, trilha B): a regra do auditd e a retenção do log do sshd, ligadas pelo install.sh. -->

Mega Dmz operates the VM, so it has technical access to the VM and therefore to the company's data. The VM records that access:

- every SSH sign-in, in the SSH server's log, kept for a set period;
- every `docker exec` into DmzBot's containers, by an `auditd` rule.

Use `docker exec` only to run DmzBot's own commands, such as `dmzbot owner create`.

## Troubleshooting

**The page never loads, or shows a certificate error.** Caddy could not get a certificate. Check that the name resolves to the VM, that the record is **DNS only**, and that ports 80 and 443 are open. For the reason, run `cd /opt/dmzbot && sudo docker compose logs caddy`.

<!-- PENDENTE 12-09 (Tarefa 3): a lista de endereços e o install.env que a guarda nascem na Tarefa 3. -->

**Everyone gets `403`.** The list of allowed addresses does not include the addresses people come from. Check the list in `/opt/dmzbot/install.env`.

**The server does not start and says its data "was written by a newer DmzBot".** An older version was started on data that a newer version had already changed. Nothing was changed. Install the version the message names, or restore a backup made before that update.

**Something else.** Run `cd /opt/dmzbot && sudo docker compose logs dmz --tail 100` to see the server's startup lines.

### Ubuntu 24.04 browser sandbox

<!-- PENDENTE 12-09 (E14, Tarefas 6 ou 8): o navegador dos bots dentro da caixa, num 24.04 com kernel.apparmor_restrict_unprivileged_userns=1, e o que deploy/box/prepare-host.sh faz por isso. -->

If Chrome reports `No usable sandbox!` and `sudo journalctl -k --since -10m` shows an AppArmor `DENIED` for `userns`, Ubuntu is blocking the browser's sandbox. [Chromium documents this restriction](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md).

Do not add `--no-sandbox`, and do not turn `kernel.apparmor_restrict_unprivileged_userns` off for the whole VM.

On a server that runs outside Docker, an administrator can allow only a trusted copy of Chrome, owned by root:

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
