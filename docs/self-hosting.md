# Self-hosting the DmzBot server

DmzBot runs on a server in one way: a VM of the company's own, in server mode,
installed with `deploy/install.sh` (Docker Compose and a Caddy edge). People sign
in with their email address and password and use the web app at the company's
`https://` address. The steps are under [For a company, on a VM](#for-a-company-on-a-vm)
and in [Install for a company on a VM](deploy-vps.md). The rest of this page
explains how that server behaves: what runs on it, how engines and provider keys
are set up, who can see what, and what it costs.

To use a VPS only as a bot's remote desktop, see [Bring Your Own VPS](byo-vps.md)
and the [published setup guide](https://github.com/XxxPhEnOmxxX/DmzBot/blob/main/apps/docs/content/docs/computers/byo-vps.mdx).
To run the server for development, see [Verifying DmzBot](verification/README.md).

> **Security first:** inside the install the server listens on its own loopback
> port, and nothing is trusted for coming from the same machine: every request
> needs a person's session or a script token. Never publish that port yourself:
> people reach the server through the install's HTTPS edge. See
> [Using it from a browser or a script](#using-it-from-a-browser-or-a-script).

For server feature switches, defaults and configuration-file instructions, see
[Feature switches](feature-flags.md).

## For a company, on a VM

A company's DmzBot runs in server mode on a VM of its own, installed from the
release's signed package (`deploy/install.sh`), behind its own HTTPS edge, with a
daily encrypted backup: see [Install for a company on a VM](deploy-vps.md). That
is the only way to run DmzBot on a server. Updates use `deploy/update.sh` and
backups `deploy/backup.sh` and `deploy/restore.sh`; the first owner is made with
`docker compose exec dmz dmzbot owner create --email …`.

**Container logs.** Docker keeps each container's log in up to five files of
10 MB (`logging` in `deploy/docker-compose.yml`). Older lines are dropped.

**What Caddy's log leaves out.** Caddy logs a request when it fails. The line
goes without the request's headers, and with `redacted` in place of a public
page's address, of everything after a webhook's or an event channel's id, and of
the `code`, `state` and `ticket` of the query
(`deploy/caddy/Caddyfile.template`). This covers the fields of a log line, not
its message: the web application firewall writes the address and the matched
text of a request that matches one of its rules into the message.

**An unhealthy server.** Compose checks the server's health and shows it in
`docker compose ps`, and `restart: unless-stopped` starts a container again only
when its process ends. On a server installed with the
[installer](deploy-vps.md), the host restarts a server that is running and
`unhealthy`: `dmzbot-health.timer` runs `health.sh` every minute, which leaves
alone a server that started less than 5 minutes ago, one that is stopped, and
one an update is working on; no container is given Docker's socket. An install
from before this needs the installer run again. With a Compose file of your own,
run `docker compose restart dmz` in its folder.

## What works headless (and what doesn't)

Runs fully on a server:

- every engine CLI (Claude, Codex, custom ACP engines — install and
  log them in **on the server**), and Grok Build, which needs no install and
  signs in through its link
- chats, rooms, bot-to-bot coordination, routines (they keep running with
  every laptop on the planet closed — this is the point)
- connected apps / custom MCP servers, webhooks, Company Brain
- computer use on **cloud or container computers** (the bot's computer runs
  server-side anyway)
- text-to-speech (with a key), the web UI (the server serves it itself)

- a browser for bots, once the engine is installed on the server
  (`dmzbot browser install`, or nothing to do in the Docker image,
  which ships it): each bot gets its own isolated, persistent session.
  Watching it live is the next step (docs/plans/browser-engine.md).
  It reaches the public internet, not this server's network or other services
  unless an administrator releases an exact address ([what a bot's browser can reach](browser-packaging.md#what-a-bots-browser-can-reach)).

## Connect ChatGPT from the browser

Someone signed in as an administrator can connect an installed Codex CLI without opening a
terminal: **Settings → AI → Providers → Codex → Connect ChatGPT**. DMZ starts
`codex login --device-auth` on the server and shows a one-time code. Choose
**Open ChatGPT sign-in**, enter the code on OpenAI's page, and complete sign-in
with your own account. DMZ checks for completion and refreshes the model list.
You can cancel or request a fresh code after it expires.

The server still needs Codex installed and runs it as the same operating-system
user as DMZ. Your password never goes through DMZ; Codex stores its credentials
on the server. Treat server access and backups as sensitive. Device-code login
may need enabling in ChatGPT security settings or by your workspace admin; see
[OpenAI's headless authentication guide](https://learn.chatgpt.com/docs/auth#login-on-headless-devices).
Subscription limits still apply. This browser flow is currently for Codex;
other providers retain their existing sign-in methods.

Once connected, Settings shows the account email when Codex can report it.
To switch accounts, open **Manage account and sign-in** under that line
and choose **Sign out of ChatGPT**: DMZ runs `codex logout` on the server as
the same user and confirms with `codex login status`. New ChatGPT tasks need
a connected account. Stop running Codex tasks before switching: sign-out does
not cancel work already in progress. API-key logins are not removed by this
ChatGPT-specific action. A sign-in another browser is still completing is never
pulled away; finish or cancel it first.

## Connect a custom domain in Settings

For a self-hosted server, open **Settings → Remote access → Connect your
domain** as an administrator. This is an address-setting and verification
flow, not a DNS or hosting service. Enter the domain to see a compact DNS record
with copy buttons for **Type**, **Name / Host**, and **Value / IP**. The full
hostname is shown; providers that already append the DNS zone need only the
relative name (or `@` at the zone root). Server/proxy instructions are under
**Advanced server setup**.

The IP comes from this server's network interfaces, never the browser, tunnel
hostname or an IP-echo service. Only a single unambiguous public IPv4 is shown.
For containers/NAT or hosts with multiple public addresses, an administrator can
set `DMZ_PUBLIC_IPV4` to the public IPv4 of the HTTPS proxy and restart DMZ.
This is a display hint, not proof of reachability; verification still checks
HTTPS and the workspace identity. If the IP is missing or invalid, the UI asks
for administrator help instead of inventing a DNS value.

To configure the connection:

1. Point your chosen name's DNS **A** record at the server's public IPv4 address.
   Add **AAAA** only when IPv6 routes to the same server.
2. Configure HTTPS with a reverse proxy such as Caddy. The Settings example uses
   your actual app and webhook ports; the [supplied Caddyfile](../deploy/caddy/Caddyfile.template)
   is the reference. Keep DMZ listening on loopback, forward the original Host
   and proxy headers, and keep event streams unbuffered. Caddy needs incoming
   ports 80/443 for its usual certificate setup. The company install's Caddy edge
   already does all of this.
3. Enter `bots.yourcompany.com` (or its bare `https://` origin) and choose
   **Connect domain**. DMZ checks HTTPS and the workspace identity at that
   domain before saving it. An incorrect domain leaves the existing address
   unchanged.

The saved custom address takes precedence over the server's configured public
address (`DMZ_PUBLIC_URL`) wherever the server builds a link to itself. Removing
it restores that fallback address, if any; neither action changes DNS, the proxy,
bots, conversations, or existing sessions. A different address is a separate
sign-in for the browser, so keep your original tab open until the new one works.
The setting does not change `DMZ_WEBHOOK_PUBLIC_URL` or existing webhook URLs.

## Loading data from a source on your own network

`data_load` reaches public addresses only. To let bots load from a database or a
file server inside your network, someone who manages the agents' internet access
(`agents.network`) releases the **exact address** (scheme, host and port) in
**Settings → Security → Released internal addresses**, under **Data**. When that
person is the one asking a bot in their own private conversation, the bot can
put the same control in the chat.

- Every bot with data tools loads from what is listed there. Give the database a
  user that can only read.
- The address takes no user, password, path or database name. `http`, `https`,
  `postgres` and `mysql` are accepted.
- The server records the IP addresses the name has when you save it. If they
  change, save the entry again.
- An internal MySQL address is connected to by IP, so `ssl-mode=verify_identity`
  is refused there.
- Loads follow **Agents' internet access** and the bot's own list. Object
  storage (`s3`, `gs`, `r2`, `az`, `hf`) is refused while access is restricted:
  use the file's `https://` address.
- Conversations that answer another agent over a link never reach an internal
  address.

## Running on a container platform (Railway, Render, Kubernetes, Cloud Run)

The server image (`ghcr.io/xxxphenomxxx/dmzbot`) is built to run with the
image's own command, no `--init`, and often a 64 MB `/dev/shm` and a limit on
how many processes the container may hold, as in the company install:

- **It brings its own init.** tini is the image's entrypoint and collects
  the processes that bots' engines, browsers and shell commands leave behind.
  Without one they stay in the process table as zombies until the container's
  limit is reached, and then nothing new can start: bots fail with
  `spawn EAGAIN`. Keep the image's entrypoint when you set a start command.
  If something replaces it, the server says so in one line at start and
  starts itself again under the image's tini, which then stays process 1; an
  init of your own on top (`docker run --init`, Compose's
  `init: true`) does no harm. A command you give the container runs as
  written, so start it with `dmzbot …` or `node …`
  (`docker run --rm ghcr.io/xxxphenomxxx/dmzbot dmzbot --version`):
  a bare `--version` or `dist-server/dmzbot.js`, which older images
  passed on to Node, no longer starts.
- **Chrome does not need a larger `/dev/shm`.** Where `/dev/shm` is under
  512 MB the bots' browser keeps its shared memory in `/tmp`, so there is
  nothing to set. `/tmp` is slower, and where it is itself in memory it counts
  against the container's memory limit; a 512 MB `/dev/shm` avoids both.
- **All state lives in the data volume** (`/data` in the image): engine
  sign-ins and everything else DmzBot keeps.

**How many processes and how much memory.** A container's process limit
(`pids.max`; Docker's `--pids-limit`, Kubernetes' `podPidsLimit`) counts
threads, not only processes, and every bot that is working holds an engine
and the small helper programs that give it its tools:

| What | Processes | Counted against the limit | Memory |
| --- | --- | --- | --- |
| The server itself | 3 | about 20 | about 1 GB |
| Each bot that is working | 6 or more | about 45, more while it runs commands | about 700 MB |
| Each open browser | about 13 | about 165 | about 400 MB |

An engine stays loaded for ten minutes after its bot's last turn, so count
the bots that work within the same ten minutes, not only in the same second.
Leave room for the commands bots run: budget about 80 per working bot.

| Bots working at once | Process limit to ask for | Memory |
| --- | --- | --- |
| 5 | 1,024 | 6 GB |
| 10 | 2,048 | 10 GB |
| 20 | 4,096 | 18 GB |
| 34 | 4,096 | 28 GB |

The limit column includes two open browsers. A server opens more when its
limits leave room for them (at most 40% of the process limit and of the memory
go to browsers; `DMZ_BROWSER_MAX_RUNNING` sets the number instead), and each
new browser also waits for room for its processes, as a turn does. If
your platform's limit is fixed and lower than the row you need, the server
still works: fewer bots run at the same moment and the others wait.

**Turns wait for room instead of failing.** In a container that was given a
memory limit or a process limit, the server holds a turn back while its
engine would not fit, and starts it by itself when there is room:

- It reads the container's own limits (cgroup `memory.max` and `pids.max`,
  v1 or v2) and what is used now, never the host machine's totals.
- Before it makes a turn wait it closes an engine no turn is using. An idle
  engine otherwise stays loaded for ten minutes for the conversation in
  front of you and thirty seconds for work nobody is watching (a teammate's
  task, a routine), and no more stay idle than fit beside the ones working.
- A waiting turn says so in its chat ("Waiting for room on this server…"),
  and again every ten minutes. A routine's run waits the same way; a routine
  is never switched off for it.
- A bot's browser opens only where its processes fit under the process
  limit. Each open browser is counted at its full size for as long as it
  runs, so one that a bot opens halfway through its turn is never missed.
  With no room, the browser call waits up to 20 seconds, then tells the bot
  that the server is close to its limit and to try again later.
- If the system refuses to start a bot's engine anyway (`spawn EAGAIN`,
  `EMFILE`, `ENOMEM`), or the kernel stops an engine for memory, that is the
  server's shortage, not the AI's failure: nothing is sent to a backup AI
  and no lead bot is asked about it. The chat shows one line, the turn starts
  again by itself once, half a minute later, behind the same wait, and only
  if that fails too are you told. A failure that names its own cause (a usage
  limit, a sign-in) is always shown as it is.
- A new engine that says nothing for 90 seconds is stopped the same way only
  while the server is short of room (its process limit nearly full, a start
  refused since the engine began, or memory short) and only once the
  engine and everything it started have stopped using the CPU. A slow first
  start, such as an engine that `npx` is still installing, is left to finish
  or to time out on its own.

`DMZ_TURNS_MAX_RUNNING` sets how many turns run at once on the whole server:

| Value | What it does |
| --- | --- |
| unset | In a container with a memory or process limit: a number worked out from those limits (below). Anywhere else: no limit, as before. |
| `auto` | The worked-out number on any self-hosted server, with or without a container limit. |
| a number | That many turns at once. The live checks on memory and processes still apply. |
| `off` or `0` | No waiting at all. |

The worked-out number is the smaller of two: the memory limit less a tenth
(at least 320 MB), divided by 700 MB for an engine; and the process limit
less a tenth (at least 32) and 40 for the server, divided by 60. A 4 GB
container runs 5 turns at once, an 8 GB one 10; a process limit of 512 allows
7, 1,024 allows 14, 4,096 allows 60.

**Reading how close the server is.** At start the server logs one line with
what it found, for example `processes: process 1 is an init; limits:
processes and threads 512, memory 4096 MB, ulimit -u unlimited, /dev/shm 64
MB`. It logs one more line the first time it passes 80% of its process limit,
one the first time it passes 80% of its memory limit, and one the first time
more than 20 exited processes are waiting to be collected (which means the
container has no init). `GET
/api/diagnostics/performance` and the performance part of a problem report
carry a "Process room" block: what process 1 is, the limits, how many
processes, threads, zombies and open files there are now and at their most
since start (engines by kind, browser, tool servers, commands, other; sampled
each minute, and the kernel's own exact high-water marks where cgroup v2
keeps them), how
many turns run and wait and the longest wait, and counts since start of
turns that waited, starts the system refused by error code, engines that
never came up, and processes that had to be force-stopped or outlived their
turn. It holds numbers and fixed words only: no command line, path, bot name
or message.

**Per bot.** The same report carries each bot's share, taken from the same
process list (no extra work per bot): its processes, threads, resident memory
(now and at its most since start) and CPU time, counting its engine, what the
engine started (including what outlived its turn in the engine's process group
or session) and its own browser. An engine or browser several bots share (a
shared engine process, a browser profile used by more than one bot) is counted
once as "shared", never against any one bot. The report shows the ten bots
using the most memory; `GET /api/diagnostics/bots` (admin only) lists every
bot. Bot ids and numbers only.

**Idle engines close sooner when room runs short.** A conversation's engine
stays loaded after its turn (10 minutes by default, `DMZ_SESSION_IDLE_MS`;
30 seconds for work nobody is watching), a bot's browser stays open for its
idle time, and a process several bots share is recycled a minute after its
last session (`DMZ_ACP_SHARED_RECYCLE_MS`; this one stays fixed). Where turns
wait for room, a conversation's engine time and a browser's idle time shrink
as memory or the process limit fills, down to a tenth (never below their
floor), and engines already kept are looked at again every few seconds.
Before a new turn or browser waits for room, the engine idle longest is
closed.

**One bot's memory.** Where turns wait for room, the server watches how
much memory each bot uses against twice its fair share (the memory over
the turns that may run at once), at least 1,900 MB and at most 80% of it,
for each engine the bot runs (a bot with several conversations open may use
that much for each). By default it only writes down a bot that stays over
(for 30 seconds, or sooner while memory is short): the bot's id, the memory
it used and how it was measured, the limit, its engines and the room left
go to the server log and the health report. Nothing is stopped. To have the
server act, set `DMZ_BOT_MEMORY_MAX_MB` to a number of MB (any Linux host); `auto` is the default (watch only) and `off` turns
the watching off. Even then it acts only while the server is short of
memory, only on the bot using the most, and in steps: first what the bot
left running and its idle engines; then, measured again and still over, its
largest busy engine. The browser of a stopped engine's conversation is
closed once that turn lets it go. A turn whose engine is stopped ends with a
line saying the bot used more memory than this computer allows for one bot.
Engines and browsers several bots share, and a process other conversations
may join, are never stopped this way. The
server watches by reading its process list; it logs at start whether the
host also offers a systemd scope or a delegated cgroup, which are not used
yet.

**Bots' cloud computers do not count.** A bot's cloud computer runs at the
provider that hosts it, not in this container, so its desktop and browser
use none of the container's processes or memory. Only the built-in browser
described above runs here.

## Installing the engines without a terminal

Engines whose installer is an npm package (Claude Code, Codex, OpenCode,
MiniMax, pi) can be installed and updated from **Settings → AI → Providers** when
npm is on the server's PATH. DMZ runs `npm install -g` as its own user into
`<data dir>/tools/npm`, so nothing needs sudo and nothing touches a global
prefix; that folder goes ahead of everything else on the engines' PATH, so
the copy DMZ installed is the one bots run. The package name comes from the
engine's own install descriptor, never from the browser. Engines installed
by a `curl | bash` script still need the command on the server.

## Provider keys, billed per token

**Settings → AI → Other services** takes the keys a whole workspace
runs on, for people who would rather pay per token than have every user sign
in. Keys are write-only: the page shows connected-or-not and a **Test** button
that makes one read-only request to the provider from the server.

- **Anthropic API key**: while one is saved, every Claude bot runs on it and
  Claude Code reports the real cost per turn to the usage ledger. Nobody has
  to sign in, and Settings → AI → Providers shows "workspace API key" instead of a
  person. Remove the key to go back to personal logins. The server's own
  `ANTHROPIC_API_KEY` environment variable is deliberately ignored; use the
  page, `config.json`, or `DMZ_ANTHROPIC_API_KEY`.
- **OpenAI-compatible API key and base URL**: OpenRouter by default, or Groq,
  Together, a gateway, or `https://api.openai.com/v1` for OpenAI itself. This
  powers the OpenAI-compatible engine. Codex has no key path by design and
  always uses a personal ChatGPT login.
- **xAI API key**: the Grok API engine and xAI image generation.

A saved key goes only to its own engine and only to the workspace's endpoint:
an engine instance in `config.json` with its own base URL or its own key (a
router or proxy) never receives it.

**OpenCode is the exception to "the server's own environment is ignored".**
Like `opencode` in a terminal, it reads provider keys from its environment
(`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`,
`KIMI_API_KEY`, `MOONSHOT_API_KEY`, `MINIMAX_API_KEY`) and offers those
providers' models, billed to that key. It does so only where the server's
environment is one person's own: never where other people sign in to the same
server.
Providers added with `opencode auth login` work everywhere.

## Signing the engines in without a terminal

On a hosted server, the engine CLIs sign in from Settings → AI → Providers:

- **Codex**: "Connect ChatGPT" shows a one-time code to enter on OpenAI's
  device page. Once connected, Settings names the account and offers
  **Sign out of ChatGPT** so a different person can connect their own.
- **Claude Code**: "Sign in to Claude" opens Anthropic's own sign-in page in
  your browser; after you sign in it shows a code, which you paste back into
  Settings. The server hands that code to the unmodified `claude` CLI once and
  never stores it; the login lands where Claude Code keeps it for the account
  that runs your bots. This is the sign-in Anthropic permits for a hosted,
  unmodified Claude Code with your own subscription; the bots then share that
  subscription's usage limits. Once signed in, **Manage account and sign-in →
  Sign out of Claude** runs `claude auth logout` for that account's
  configuration directory, confirmed with `claude auth status`, so a different
  person can sign in with their own subscription. Stop running Claude tasks
  before switching accounts: signing out does not cancel them.

## Using it from a browser or a script

People use the server in a browser, at the https address it was installed
with (`DMZ_PUBLIC_URL`), signed in with their own account (see "Sign in with
your email"). There is no pairing code and no program or browser is trusted
because it runs on the server's own machine: a request from `127.0.0.1` needs
a session or a token like any other. That includes a bot's shell, which runs on
the server as well, so a bot cannot change settings, keys or people by calling
the local API. The server refuses to start with `DMZ_LOOPBACK_TRUST` set.

Scripts, CI and other agents use a script token. Make one in the web app under
Settings, **Your account** (Minha conta), **Script tokens** (Tokens de script),
with Advanced mode on. Pass it as `DMZBOT_TOKEN` or `--token-file FILE`, and
name the server with `DMZBOT_URL` or `--url`
([Run DmzBot from scripts and CI](headless-cli.md#sign-in-with-a-script-token)).
A client that speaks to the API itself sends the token as
`Authorization: Bearer …`, and takes a 5-minute ticket from
`POST /api/auth/stream-ticket` for the event stream, because `EventSource`
cannot set headers: `GET /api/events?ticket=…`.

`GET /.well-known/dmzbot/environment` is public and tells a client what it is
talking to: a stable `environmentId`, the label, the version and capabilities.
A client that saved a connection checks the id, so a reused address that now
points at a different server is refused loudly.

For development, `pnpm dev:server` runs a server on a `DMZ_DATA_DIR` of its own
(a temporary folder), and `pnpm dev:seed` signs a person in for Vite's proxy
(`pnpm dev`): see [verification](verification/README.md#server-mode).

## Sign in with your email

People sign in with their own account: the email address, a password, and a
code the server emails whenever it asks for one. There is no allow-list of
addresses and no pairing code; the owner invites each person (next section).
The first owner is made on the server with `dmzbot owner create --email` (and
`owner recover` if the password is lost): see
[the owner](deploy-vps.md#the-owner).

The codes go through the company's own mail server, and the sign-in is off
without one: DmzBot runs no account service for it. Give the installer the
SMTP address, or let the owner set it up at `https://<domain>/configurar`
([Email](deploy-vps.md#email)). On a server that is not set up by the
installer, put it in the server's environment:

```sh
DMZ_SIGNIN_SMTP_URL="smtps://signin%40yourcompany.com:PASSWORD@smtp.yourcompany.com:465"
DMZ_SIGNIN_SMTP_FROM="DmzBot <signin@yourcompany.com>"   # else the user name, if it is an address
```

`smtps://` uses TLS from the start (port 465); `smtp://` upgrades with
STARTTLS (port 587) and refuses a server that cannot, unless the mail server
is on this machine. Write the user name and password URL-encoded (`@` is
`%40`). While the variable names a mail server it decides, and Settings shows
the fields read-only. Keep the URL in the server's environment file, never on a
command line. Your server makes each code itself and then issues its own
session cookie: the browser only ever talks to your server.

### Inviting people

**Settings → People** lists who may sign in, their role, when they were last
seen, and what each person spent this month. **Invite** adds a person by email
and sends an invitation: the person sets a password from the emailed link. What
each person may do comes from their profile (**Settings → Profiles**). Roles
change with one click; removing someone stops new sign-ins.
See [Invite the team](deploy-vps.md#invite-the-team).

### Who may answer a card

Approval cards are the provider's own (see the approval modes); DmzBot
adds none. On a workspace several people share it narrows only whose answer
counts, and only when the card can be traced to a person:

- a card for a request a user sent, or in a thread a user opened, is
  theirs to answer (admins and the owner may answer any card);
- a thread a bot opened while working on someone's request (a job it handed
  a teammate with `coordinate_bots`) is traced back to that person, so the cards of work done
  for them are theirs too;
- a card that names nobody — sent by a routine or webhook, or in a thread
  from before this existed — may be answered by any user, as before.

On a workspace with one person, anyone who can chat may answer, as before.
Each answered card records who answered it (`card.answeredBy`), and so does
its row in the decision log. Who a thread was opened for is kept in a
server-private file (`<data dir>/thread-starters.json`), never sent to clients.

### Who can see a bot

On a workspace several people share, an admin can limit who sees a bot:
**Bot settings → Who can see it** (for admins), or when
creating it — **New bot** offers the same choice, and `POST /api/bots` and
`POST /api/teams/import?visibility=…` take it — so a bot for a sensitive job
is never shown to everyone first. Over the API it is `visibility`:

- `"everyone"` — every signed-in person, the default and today's behaviour;
- `"admins"` — admin sessions only;
- `{ "people": ["ada@company.com", "@hr.company.com"] }` — the listed
  addresses and `@domain` entries, plus admins.

It is access control, not an approval step, and it applies at once. For a
user who may not see a bot, the server answers the bot, its threads and
their messages, images, exports, reactions, cards, sends, routines, runs and
attachments exactly as it answers an id that does not exist (404), and leaves
the bot out of the bot list, search results, routines, webhooks, the Studio
and the live event stream. Every bot a user is sent, by any route, comes
without its audience list or the ids of teammates they cannot see. When an
admin changes a bot's audience, every user's open app reconnects and
reloads exactly what that person may now see (a user who was away and
resumes from an older point gets the same fresh load); admins' apps are left
alone.

- **Rooms.** A room is one shared transcript, so its bots must be visible
  to the same people: creating a room, adding a bot to one, or scheduling a
  call between bots that other people see differently is refused with a
  plain sentence (for admins too). If an admin later restricts a bot that
  is already in a room, the change is allowed and the room narrows to the
  people who can see all its bots. A room also keeps the narrowest audience
  it has ever had (its floor): taking the restricted bot out, deleting it,
  or widening it again never shows the transcript to more people. A user
  sees a room only if they can see every bot in it and the floor admits
  them. Such a room stays out of the recall, recent-work brief and daily
  memory log of any bot more people can see, and that bot cannot write
  notes from it into its memory — so a bot everyone sees cannot repeat, in
  a chat with anyone, what a restricted bot said there. To widen a room, an
  admin says so explicitly: **Bot settings → Who can see it** lists the
  rooms visible to fewer people than the bot, each with **Show … to everyone
  its bots allow** (`PATCH /api/groups/:id` with `{"resetAudience": true}`),
  which resets the floor to what the room's current bots allow and is
  recorded in the admin activity log.
- **Bots working together.** A bot reaches any teammate, in any group
  (`coordinate_bots`, its roster and `list_bots`, @mentions, a lead bot's team),
  but only when exactly the same people can see both: otherwise one bot's
  thread could carry the other's answers to people who cannot see it. Bots nobody restricted all
  share "everyone", so nothing changes until an admin restricts one. A bot a
  lead bot creates (directly, or in a reviewed team setup) gets exactly the
  creator's audience, and a copy of its connected apps.
- **Who sees everything.** Admin sessions see every bot. Users never receive
  a bot's audience list.
- **Files.** An attachment is refused only when everything that uses it —
  a message in a thread, a bot's picture — is hidden from that user. A
  file nothing uses yet (someone's own upload) is served; its name is random.
- **Not covered.** Words already quoted into a conversation a user can
  see (an earlier hand-off, a message copied by hand, or something a bot
  wrote into its own memory files with its file tools while it shared a room
  with a restricted bot) stay there. A bot's
  shell can still read files on the server, as it always could. Slack is
  decided in your organization's Admin: whoever may message a bot's Slack
  app reaches that bot there.

## Announcements from the project

This build names no place to download them from (`shared/announcements-source.ts`), so none of what this section
describes is downloaded or shown, as with `DMZ_DISABLE_ANNOUNCEMENTS=1`.

When someone opens the app, the server downloads the project's public announcements file from GitHub
(`raw.githubusercontent.com`, at most once an hour, a plain GET with nothing of yours in it) and its pages may show one of
its cards in the corner: product news, a tip, or a sponsor's offer, each once per person
([docs/announcements.md](announcements.md)). Set `DMZ_DISABLE_ANNOUNCEMENTS=1` in the server's environment to never
download it and never show those cards. The same ask reads `announcements/prompts.json`, the project's switch for
DmzBot Cloud's upgrade prompts; those are only ever shown on DmzBot Cloud, never on a server of
your own, and `DMZ_UPGRADE_PROMPTS=off` turns them off outright.

## Attachment storage

Files people attach, and pictures a bot shows inline, live in the
`attachments` folder of the data directory. Nothing there is deleted, since
old messages still point at it, so the server stops taking new files once the
folder holds 512 MB. A team fills that sooner: set
`DMZ_ATTACHMENTS_MAX_BYTES` in the server's environment and restart, for
example `DMZ_ATTACHMENTS_MAX_BYTES=4294967296` for 4 GB.

One file can be up to 100 MB, whether a person sends it or a bot attaches it;
that setting does not change it. It matches Cloudflare's upload ceiling, so a
tunnel carries it too. A video or audio file over 25 MB does not play inside
the chat, but it still downloads, and so does a file a bot links to, up to
500 MB.

## Putting a proxy in front

A server installed with the [installer](deploy-vps.md#the-edge) already has
one: Caddy, from [`deploy/caddy/Caddyfile.template`](../deploy/caddy/Caddyfile.template),
is the reference implementation. The server only starts with the https address
people use (`--public-url https://your.domain` or `DMZ_PUBLIC_URL`), so it
always sits behind a proxy or a tunnel. Any reverse proxy works, given three
things:

1. **Forward the real `Host`** and set `X-Forwarded-Proto`. Any request that
   carries forwarded headers is treated as remote and needs a session, so a
   proxy that rewrites `Host` to `127.0.0.1`, or forwards a stranger's
   `Host: localhost`, gains nothing. The proxy's scheme decides whether the
   session cookie is `Secure` and is part of the same-origin check.
2. **Set `X-Forwarded-For` yourself** (Caddy and nginx do by default) and
   **reach the server through its proxy socket**: set `DMZ_TUNNEL_SOCKET` to a
   Unix socket's path and point the proxy at it, as the installer does. The
   socket is open to every user of the machine, so keep it in a folder only the
   server and the proxy can reach. Failed sign-ins are counted per source
   address, and only on that socket is the header believed: the **last** address
   in it, the one your proxy added. A proxy that connects over TCP on loopback
   is not believed, so everyone behind it counts as one address: 30 failed
   sign-ins in 15 minutes, from anyone, block sign-in for all of them for 15
   minutes.
3. **Do not buffer** the event stream (`flush_interval -1` in Caddy,
   `proxy_buffering off` in nginx); the UI streams events over SSE.

Set `DMZ_WEBHOOK_PUBLIC_URL=https://your.domain` too, so hook URLs are shown
with the public address.

### A messaging channel that calls this server

WhatsApp through Meta's official API is not offered yet: it is waiting for a
proof with a real number. Once it is, it needs `DMZ_WEBHOOK_PUBLIC_URL` with a
public HTTPS address; without one the kind shows as unavailable. Meta calls
`/hooks/mg_<channel>` on that address, with bodies of up to 3 MB, which anything
in front of the server has to let through. To check the address, Meta sends the
verification code in the query string of a `GET`, so a proxy that logs full URLs
keeps it: mask it or keep those logs private. The code alone proves no call,
since every `POST` must carry Meta's signature.

## Opening a desktop from another device

In the browser, **Take control** turns the Computer panel's picture into the
live desktop of your own VPS ([Bring Your Own VPS](byo-vps.md)), through the
same address as DmzBot; **Full screen** fills the window with the same session.
VPS desktops connect through an SSH tunnel opened by the server, so no
additional public port or viewer origin setting is needed. Keep VPS VNC ports
private.

Your reverse proxy must support WebSocket upgrades, preserve `Host`, and set
`X-Forwarded-Proto` to the browser-facing scheme. Viewer requests require an
admin session. Logging out or revoking that session closes open viewers.

Managed VPS desktops stop after 480 idle minutes by default. Set
`vpsIdle.timeoutMinutes` in `config.json` to a whole number from 5 to 1440.
Remote VPS viewers share a tunnel; it closes 30 seconds after the last viewer
leaves, allowing reconnects during that interval. **Hand control back**,
closing the panel or leaving the page gives the computer back to the bot.

Use **Keyboard** to send text from a phone's browser and **Clipboard** to
exchange text with the desktop; clipboard edits sync automatically. The desktop
fits the window, with fullscreen available when the browser supports it. For the
proxy boundary and offline regression checks, see the
[viewer verification recipe](verification/desktop-viewer.md).

## Usage and costs

Every settled turn is appended to `<data dir>/usage/YYYY-MM.jsonl`: which
bot, which model and engine, tokens in and out, the cost the engine reported
(real on a metered key, an equivalent on a subscription, absent when the
engine reports none), and who asked: the email a person signed in with, a
routine, or another bot. No message
text is stored. **Settings → Usage → History** shows a period grouped by bot,
model, person, day or engine, and **Export CSV** downloads one line per turn.
Owners can read the same over the API:

```sh
curl -H "Authorization: Bearer $TOKEN" \
  "https://bots.example.com/api/usage?from=2026-09-01&to=2026-09-30&groupBy=user"
curl -H "Authorization: Bearer $TOKEN" -o usage.csv \
  "https://bots.example.com/api/usage.csv?from=2026-09-01&to=2026-09-30"
```

Dates are inclusive, UTC, at most a year apart; without them you get the
current month to date.

### Usage caps

By default nothing limits what the bots use. The owner can cap a day's and a
month's usage, for the whole server and for each bot, in estimated dollars
and in tokens, under **Settings → Usage → Usage caps**, in `config.json`, or
for the server's own caps in the environment
(`DMZ_USAGE_CAP_DAILY_USD`, `DMZ_USAGE_CAP_MONTHLY_USD`,
`DMZ_USAGE_CAP_DAILY_TOKENS`, `DMZ_USAGE_CAP_MONTHLY_TOKENS`,
`DMZ_USAGE_CAP_STOPS`). A reached cap stops new unattended work (routines,
webhooks, app events, Bot API calls, hand-offs nobody is waiting on) until
the day or month rolls over, and cuts nothing off mid-turn.
[Usage caps](usage-caps.md) has every setting and what a person sees.

### When an engine runs out

When a turn ends on a usage limit (a subscription's 5-hour or weekly limit,
one model's own weekly window, a model's extra usage credits), the bot carries
on by itself with a backup the person chose until that limit resets, and the
person hears it once for that stretch of the limit, as a notification: "Codex
reached its limit until 14:00, so Kai is using Claude meanwhile." With no
chosen backup that can carry on, the bot waits for the reset and the
notification says so ("…no backup you chose can take over"); no other AI is
picked for it. Nobody is asked.

- **Which AI.** The backups chosen for the bot or in Automatic recovery, in
  that order; for one model's own limit or its credits, the same AI's default
  model after them.
  Only an AI that can run a turn now (installed, signed in,
  allowed by your organisation, not limited itself) with the tools and the
  working folder the current one has, and one the conversation's approval level
  can move to without asking (Auto-accept edits stays on an AI that has it).
  Never another sign-in to the same subscription, which would rotate accounts
  around the provider's limit; a pay-per-use API key on the same AI is fine,
  either as the backup or as the AI that hit its limit (a key's spend limit
  can then fall back to a subscription sign-in).
- **What moves.** The person's message that met the limit is sent again on that
  AI, in that conversation alone; the bot's own model and its other
  conversations stay where they are. While the limit lasts, every new turn and
  conversation of every bot that uses the limited AI (a person's, a routine's,
  a webhook's) goes straight to that AI without asking the limited one first,
  and a routine run the limit stopped starts again on it.
- **How long.** The limited AI is held until the reset it named, or for an hour
  when it named none or named one already past; the next turn after that hour
  checks it again. One model's own limit holds that model alone, and for at
  most six hours before it is tried again. The holds are saved
  (`limit-holds.json`, `limit-takeover-holds.json`), so a restart, an update or
  a sleep the Cloud was stopped for keeps them. A conversation that moved goes
  back once its AI's limit has reset, with one line saying so.

An engine that posts the provider's raw error as its whole reply instead of
failing the turn (omp's ACP mode sends `429 {"type":"error",…} retry-after-ms=…`
that way) has that turn count as failed, not as a reply, and the person reads
it in plain words. It is a usage limit when its words say so, or when it is a
429 whose wait runs past two minutes, and is then held until that wait ends;
a shorter wait is a rate limit to try again after. A reply that only quotes
such an error among other words stays a reply.

This is on by default. Start the server with `DMZ_QUOTA_SWITCH=0` to switch it
off: then only the backups Automatic recovery names take over, and the
notification says the bot waits. Any other value, or none, leaves it on. It
has no setting in `config.json` yet.

### When an engine is signed out

When a turn stops because its AI is signed out (its sign-in expired or was
revoked), the person hears it once, in that conversation and as a
notification: "Claude is signed out on the Cloud. Sign in again in Settings →
AI to keep using it.", with a Sign in button that opens those settings. Each
later refused turn still shows that it failed, with no second notice; its
lead bot gets one incident, not one a turn. An account out of credit, which some
engines stop the same way, is no sign-out.

The backups a turn its AI never started would get carry on meanwhile (the
bot's own backup AIs, or else the app-wide backup while Automatic recovery is
on), by the same rules as a usage limit (another sign-in to the same AI is fine
here, since nothing is rotated around a limit): the person's message is sent
again there, every new turn and conversation starts there, and a conversation
that moved goes back once the AI is signed in again in the app, or a turn on it
works. No AI is picked for a sign-out by itself, so with no such backup nothing
moves. A new turn tries the signed-out AI again an hour after its last refusal,
unless its status still says signed out.

### Which engine a new bot uses

A saved default model (Settings, `dmzbot setup`, or the New Bot
defaults) always wins. Without one, new bots get the first engine that can
run, in this order: a Claude account, a ChatGPT plan, Gemini, Grok (Grok Build or an xAI key), then the
rest in the order of `instances`; OpenCode running only Zen's free no-login
models comes last.

The server picks at once at start, then sends the person's own engines one
tiny test message each in the background ("Reply with the single word OK",
90 seconds at most), best first, stopping at the first that answers. One
miss alone doesn't move the default: that engine is tried again two minutes
later. Two misses in a row move the default to the best engine that
answered; the engine is tried again ten minutes later, then once an hour.
An engine that already answered (for example one the welcome checked) can
take the default after a single miss. An organization's models and the
trial credit are never tested this way. Results are kept for a day per
engine and sign-in in `<data dir>/providers/ai-checks.json`, so a restart
doesn't send them again. On a later start, where the engines are read one at
a time, nothing is tested or moved until that read ends: never on the status
the last run recorded.

The first bot the app made follows the default until someone writes to it
or picks a model for it or one of its conversations: it moves only after a
test result, only to an engine that answered, and only away from one whose
latest test missed or that is signed out or turned off, or up to a better
one. A status read that timed out moves nothing. No other bot ever moves. To stop the
background test messages, start the server with `DMZ_AI_CHECKS=0`.

### The decision log

Every approval decision — a rule that let a tool call through, a card that
was shown, and a person's answer, with who gave it (the session's email) — is appended to `<data dir>/decisions/YYYY-MM.ndjson` (0600,
credentials redacted). Month files are kept for at least 180 days; set
`decisions.retentionDays` in `config.json` (or through `PUT /api/config`),
or `DMZ_DECISION_RETENTION_DAYS`, to keep them longer or shorter (1–3650
days; the environment wins). A month is deleted only once all of it is older
than the window. An older server's `decisions.ndjson` and `.1` are still read
and age out the same way. Admins can read it back:

```sh
curl -H "Authorization: Bearer $TOKEN" "https://bots.example.com/api/decisions?limit=200"
curl -H "Authorization: Bearer $TOKEN" -o decisions.csv \
  "https://bots.example.com/api/decisions.csv?from=2026-09-01&to=2026-09-30"
```

The CSV has one line per decision (time, decision, source, bot, tool,
summary, rule, unattended, answered by, thread, request); cells that would
start a spreadsheet formula are prefixed with `'`.

### The safety floor

Full access answers every permission request for a bot, and a saved command
answers one. The safety floor is a short never-list that neither can answer:
a recursive delete of the filesystem root, of the home directory or of a
top-level system directory (`rm -rf /`, `rm -rf ~`, `rm -rf /etc`);
formatting or overwriting a disk (`mkfs` on a device, `diskutil eraseDisk`,
`dd of=/dev/sda`, a redirection into a disk device); and a fork bomb. Making
a filesystem in an image file or on a loop device is not on it.

It is off unless you switch it on: set `safetyFloor.enabled` to `true` in
`config.json` (or through `PUT /api/config`), or start the server with
`DMZ_SAFETY_FLOOR=1`, which turns it on whatever the file says.
`GET /api/config` reports whether it is in force as `safetyFloor.enabled`.

With it on, a command on the list that a grant was about
to allow is denied instead. The bot is told why, the conversation shows
`Blocked by the safety floor: …`, and the decision log gets an `auto-denied`
row with source `safety-floor`. A card you answer yourself is not overridden:
at "Ask for approval" the request still reaches you, and your Allow stands.

A command the floor cannot read is not approved automatically either: one
with a quote or heredoc that never closes, or longer than 32 KB. The request
comes to you as a card instead, and the server log says so once, without the
command. An API-key bot at Full access has no card to show, so there the call
is refused.

It reads a command as a POSIX shell line. cmd commands (`rd /s /q`,
`format C:`) are not evaluated: a Mac or Linux machine does not run them, so
a server there that drives a Windows machine gets no protection for what
runs on it. PowerShell is the exception, because PowerShell 7 runs on macOS
and Linux: what follows `pwsh -c` or `powershell -Command` is read too, both
as a POSIX line and as PowerShell, so `pwsh -c 'rm -rf /'` and
`pwsh -c 'Remove-Item -Recurse -Force $HOME'` are blocked.

It holds wherever the engine asks the server, and only there. API-key models
(the chat runtime) are covered in full, at Full access and under "Always
allow this session". So is any shell request Claude Code, Codex, Muse Code or
an ACP agent sends, whether a saved command, a kept session allow or Full
access would have answered it: the engine's command line travels with the
request, so it is read even when its working directory is not known. An
engine running its own no-ask mode never sends a request, so the floor does
not see the command: at Full access that is Claude Code
(`bypassPermissions`), Codex (approvals off) and the ACP agents started in
their own yolo mode. Treat it as a net under saved commands and API-key bots,
not as a sandbox.

### Admin activity

On a workspace several people share, every admin change is recorded beside the decision
log, in `<data dir>/admin-activity/YYYY-MM.ndjson` (0600), and kept for the
same window (`decisions.retentionDays` / `DMZ_DECISION_RETENTION_DAYS`; a
quiet server prunes on a timer, and pending rows are written out at
shutdown): settings
(which keys changed), people, revoked
sessions, webhooks, MCP servers, engines and keys, bots created, deleted or
given different permissions, spend limits and prices, who can see a bot,
secrets and saved logins added, changed or deleted and password managers
connected or disconnected (also when saved or lent from a card in a shared
conversation), changes to a bot's memory, instructions and skills and to a
room's memory, the server's skill library and the team's memory. A person's
own secret or login is theirs and leaves no row, and neither does anything done
to their own DmzBot. A row names the item and the fields that changed, and a
setup row the bot and the file or skill: never a value or a file's text.
What a bot changes by itself in its memory, skills and Skill Burgers is recorded
too, with the bot as the author and whom it acted for: one line for each tool of
a turn, with how many changes, and of the memory only its kind (shared, a
group's, a person's or a subject's).
Each row names who acted — the session's email, or `Command line` for a
`dmzbot` command run in the container — and the values before and after. Values are
redacted: anything under a key that names a credential, every value in a
headers or environment map, the value after a flag such as `--api-key` or
`-k`, URL parameters such as `?key=`, a token before a URL's host
(`https://TOKEN@host`), and key-like URL path parts (`/s/<key>/sse`) are
written as `[hidden]`, so a key change
shows that the key changed and never the key. Each row covers only what that
request named or saved, so two admins changing things at the same moment are
each credited with their own change. A server one person uses keeps no such
log.

**Settings → Activity** (admins, in the browser) shows these rows together
with the cards people answered, filtered by who, what and when, and exports
them as CSV. The same over the API:

```sh
curl -H "Authorization: Bearer $TOKEN" \
  "https://bots.example.com/api/admin-activity?from=2026-09-01&to=2026-09-30&what=visibility"
curl -H "Authorization: Bearer $TOKEN" -o activity.csv \
  "https://bots.example.com/api/admin-activity.csv?who=ada@company.com"
```

`what` is `all` (admin changes and answered cards, the default), `approvals`,
`decisions` (every decision, automatic ones too), or one of `config`,
`people`, `session`, `webhook`, `mcp`, `engine`, `bot`, `budget`,
`visibility`; `who` matches part of a name or email; without `from` the list
starts 30 days ago. Nothing here is sent to your organization's cloud Admin,
which keeps its own activity log.

## Spend limits and sell prices

**Settings → Usage → Monthly spend limit**
caps the workspace: once the month's cost reaches it, no bot starts a turn,
whether a person wrote, a routine fired, a peer asked or a webhook arrived,
until someone with the **Usage and limits** permission raises it. A warning
shows at a configurable percentage, and people with that permission get one
in-app notification the first time each month crosses the warning and one when it reaches the limit (a new month or a new limit starts
over).

The figure is every cost in the usage ledger. Claude reports its own cost
(real on your keys, an equivalent on personal subscriptions). Codex, the
OpenAI-compatible/OpenRouter engine, Grok, MiniMax and the ACP engines report
tokens but no price, so the server books an **estimate** from a built-in list
of vendor list prices (`server/model-prices.ts`, each entry with its source
and the date it was read) and marks the row `costSource: "estimated"`. A model
that is not in the list is unpriced and not counted; Usage says how many
turns that was. Estimates use each vendor's standard short-context rate, so
long prompts, cache writes and priority tiers cost more than estimated.
DeepSeek estimates use the standard peak rate, and DeepSeek charges half that
rate off-peak. The DeepSeek Harness (`dsh`) ACP prompt result carries no usage.
DmzBot reads the tokens for each model call, including subagent calls, from
dsh's session logs. To estimate the turn's cost, it looks up the model name
after the provider, with any trailing tag removed. Only the names DeepSeek's
own price page lists are priced; the same model through another provider
(Ollama Cloud, CommandCode) is billed by that provider and stays unpriced.

**Sell prices** takes your own price per
million tokens by model id, `driver/model`, or `default`, and History and the
CSV export gain a **billable** column next to the provider's cost. For an
engine that reports no cost, a price you set for that exact model also
replaces the list price in its estimate; `default` is used only for models
the list does not know. Both are plain settings in `config.json` (`budgets`,
`billing`) and through `PUT /api/config`.

## A bot that also runs outside the server

Some engines have their own long-running front door — a Hermes Agent Telegram
gateway, a Slack bot, an OpenClaw session. That process is the same bot with
the same workspace and memory, but the server did not spawn it, so it holds
none of the turn-scoped capabilities the peer-comms tools need and cannot hand
work to its teammates.

On a server with sign-in, whoever holds `server.manage` can register such a
process in **Settings → Security → Agents from outside**: the bot, a name, the
key (typed or generated there; only its fingerprint is kept, and it is never
shown again) and the **responsible**, an active person who can chat with the
bot. The server opens a new conversation of the responsible for it, so the
administrator who registers it does not read what it hands on, and a change of
responsible opens another one. The process runs the bridge below with the
`threadId` that `GET /api/external-agents` gives.

What it hands on is work of its responsible that no person asked for in the
moment (the [automation mandate](architecture/decisions/0021-mandato-das-automacoes.md) decides what needs a grant). A teammate its
responsible can't chat with works for nobody: no authority of theirs and no
mandate there. It stops while the
responsible is inactive or can't reach the bot, and they are told once. The
administrator can also list them, change the responsible and revoke one by
asking a bot; a new key is only typed on the screen.

This lets a program reach the bots of this server. It does not connect one
installation to another.

The operator's own file keeps working: `external-runtimes.json` in the data directory,
mapping the bot's id to a secret of at least 32 characters and one existing
thread owned by that bot. Use the bot and task `threadId` from the
`GET /api/bots` response; selecting a different thread in the sidebar will
not change this binding. This connects peer communications, not the external
engine's filesystem or login configuration.

For a **new** file (add entries to the existing JSON instead if already set up):

```sh
umask 077
BOT_ID=your-bot-id
THREAD_ID=your-existing-thread-id
TOKEN=$(openssl rand -hex 32)
printf '{ "%s": {"token":"%s","threadId":"%s"} }\n' "$BOT_ID" "$TOKEN" "$THREAD_ID" > "$DMZ_DATA_DIR/external-runtimes.json"
chmod 600 "$DMZ_DATA_DIR/external-runtimes.json"
```

An agent of the file shows on that screen with no responsible until the
administrator gives it one; without one it behaves as before.

Keep the file private (`600`). A file other users can access is ignored with a warning. It is read on
demand, so adding, removing or rotating a token needs no restart, including
requests waiting on a body, approval or status poll. Use a different secret
for each bot. Deleting or archiving the bound thread disables its token; it
never silently moves to another conversation. A bare token without `threadId`
is rejected, including on bots that currently have just one thread.

The runtime runs the bundled MCP bridge from the source checkout with the same
bot, thread and token (replace the address with the one that runtime reaches the server at):

```sh
DMZ_HARNESS_URL=http://127.0.0.1:8799 DMZ_BOT_ID=$BOT_ID DMZ_THREAD_ID=$THREAD_ID \
  DMZ_COMMS_TOKEN=$TOKEN DMZ_EXTERNAL_RUNTIME=1 \
  node --experimental-strip-types server/drivers/agents-proxy.ts
```

Scope is deliberately narrow: the token is an *agents* capability for that
bot's pinned thread only, and the server accepts just three kinds of route
with it — list peers (`GET /api/internal/agents`), hand work on
(`POST /api/internal/coordinate-bots`) and read how it went
(`GET /api/internal/assignment-status`). Opening threads, creating bots or
rooms, skills, memory and every other internal route answer 403. The bridge
offers the one tool surface every turn gets (docs/runtime-contract.md §9):
`coordinate_bots` (work; a question with `consult: true`; a one-way notice
with `reply: "none"`) and the read-only `assignment_status`. Every call from
the standing capability is its own root on the job
runtime with `reply: poll`: it completes without a turn once the teammates'
work settles, and the runtime reads the results with `assignment_status`,
long-polling `wait_ms` (at most 240 s) on the root's `rootId` or a receipt's
`requestId` from the same long-running process, without inventing a turn end.
A settled hand-off never wakes the bot's own engine on that thread. The
server still enforces peer access and approval settings. A free teammate
starts at once; a busy one is queued on the runtime until a slot frees
(docs/runtime-contract.md §2). Regular in-app turns keep their existing
dispatch timing.

The credentials stay on this server and are excluded from workspace backups;
restoring a backup preserves destination registrations. Never put this token
in chat or source control. Everything else the server offers still needs the
owner's session or a per-turn capability.

Verification: [external runtime fixture](verification/external-runtime.md).

## A bot stuck on a failing command

Every server shows a chat notice when a bot repeats the same tool call 5, 10
and 20 times in one turn. That notice only tells you. The loop guard, which is
off by default, also tells the bot:

- Set `loopGuard.enabled` to `true` in `config.json` (or through
  `PUT /api/config`), or start the server with `DMZ_LOOP_GUARD=1`. When the
  same whole shell command fails the same way five times in a row
  (`loopGuard.steerAt`, 2-1000), the server puts one short note into the
  running turn saying so. A command that succeeds, or that fails differently,
  ends the count, so a turn that re-runs its tests after each edit or polls a
  build is left alone.
- Stopping the turn is a separate choice. Set `loopGuard.stopAt` (2-1000), or
  `DMZ_LOOP_GUARD_STOP_AT`, and the turn is stopped at that many identical
  failures in a row, with a line in the chat that names the command and offers
  Retry. Leave it unset and the guard never stops a turn. A wait that fails
  until something is ready (`curl -f` against a server that is still starting)
  counts as a failing command, which is why the stop is not on by default.

A turn nobody is watching (a routine's, a webhook's) has the guard on and is
stopped at 20 identical failures in a row, whatever is set here: see "Keeping
unattended bots from spending on failures".

The note needs an engine that accepts a message in the middle of a turn
(Claude Code, Codex, Pi, Muse Code). ACP agents cannot take one, so they get
only the stop, and only if you set it. The note and the stop do not cover bots
on API models or turns in a room yet.

Bots on API models (xAI, Mistral, Groq, Greenference, ModelGo, Cerebras, Meta, MiniMax or an
OpenAI-compatible endpoint) end a turn as failed when a tool call failed and
the bot then answered. With the loop guard on, set `loopGuard.correctiveRounds`
(0-5, default 0) and such a bot is sent back to re-run the failed call up to
that many times first; the turn counts as done only if the tools it runs after
that succeed. A tool call that was denied is never sent back.

## Tool calls in one turn

A bot on an API model (xAI, Mistral, Groq, Greenference, ModelGo, Cerebras,
Meta, MiniMax or an OpenAI-compatible endpoint) may make at most 200 tool calls
in one turn. A turn that reaches the limit stops with "Stopped after 200 tool
calls without a final answer", and work nobody is watching continues from where
it stopped, as for any spent budget.

Set `maxTurnToolCalls` in `config.json` to change it, from 10 to 1000:

```json
{ "maxTurnToolCalls": 60 }
```

A number outside that range is held to the nearest end, and anything that is
not a number leaves the default of 200; either way the server logs one line
saying so. The setting is read at the start of each turn, so a change applies
from the next turn without a restart. The person can also ask a bot to change
it (the bot's settings tool calls it `bots.maxTurnToolCalls`); there is no row
for it in Settings. Engines that run their own agent (Claude Code, Codex, Pi,
Muse Code and the ACP agents) keep their own limits, which this does not change.

## Lead bots and teammates' skills

A lead bot (the person's DmzBot, or a group's coordinator for the bots of its
group and of those below) can turn its teammates' skills on or off in one
call. Set `teammateSkills` in `config.json` to decide how:

- `"apply"` (the default): the change applies as the lead bot's approval level
  allows, as for its own skills. In a room it always waits on a card.
- `"ask"`: every such change waits on an approval card for the person, in a
  chat or a room, at every approval level, Full access included.
- `"off"`: the lead bot is refused with "Changing other bots' skills is turned
  off on this server", which it passes on, and is not offered the action. The
  person still changes any bot's skills in that bot's settings.

```json
{ "teammateSkills": "ask" }
```

Any other value leaves `"apply"`, with one line in the log. The refusal and
the card apply from the lead bot's next call, without a restart; the lead bot's
list of tools drops the action from its next conversation or engine restart.
In Advanced mode, the owner or an admin also finds it as "Lead bot can change
teammates' skills" under Settings → You and your bots → Limits, and can ask a
bot to change it (`bots.teammateSkills`). On a Team Cloud the same team admin
rules apply as for every other server setting.

## A turn that goes silent

The server stops a turn that has sent it nothing for 20 minutes
(`DMZ_TURN_STALL_MS`) and says why in the chat. Engines report a tool only
when it starts and when it ends, so while one of the turn's tools is still
running the turn may stay silent for up to `DMZ_TOOL_STALL_MS` (default 2
hours). Any event from the turn starts the silence over, and time spent waiting
on a person or a computer never counts. Either way the turn stops with "no
activity for N minutes".

Both take whole milliseconds. `DMZ_TURN_STALL_MS` is never below 60000 (one
minute) and `DMZ_TOOL_STALL_MS` never below `DMZ_TURN_STALL_MS`. A value that
is not a positive finite number (empty, `65m`, `0`, a negative number,
`Infinity`, `1e309`) leaves the default. Set them in the server's environment
and restart it; the restart stops every running turn.

A turn in a room also has a limit of its own, `rooms.turnTimeoutMinutes` in
`config.json` (default 5 minutes, 1-1440, which one conversation can replace).
It stops a member's turn that shows no progress for that long. While one of the
turn's tools runs, the turn may show nothing for up to 60 minutes (the longest
an MCP call can be set to take) or the room's limit if that is longer. These two
settings do not change it.

## Keeping unattended bots from spending on failures

Work that nobody is watching (a routine, an event, work one bot hands to
another) backs off when it keeps failing, and has an upper bound when it keeps
going. Nothing here turns a routine off or asks you anything. Each limit that
stops something leaves one line saying so, on the routine's run row or in the
thread. A failure that is this server's own (it could not start another
process, its disk is full, a tool server is down, an AI is signed out) is told
apart from the AI's errors, because starting the same work again cannot fix it.

### Routines and incidents

A routine stays on however often it fails.

A failed run starts once more by itself only when a second start can plausibly
pass: a rate limit, a provider that is overloaded or answered with a temporary
error, an engine that crashed or was stopped for memory (that start waits for
room). A tool server that is down, an AI that is signed out, a full disk or an
engine that could not be started fail the run at once. The second start sends
one short line saying to finish the run when the engine resumes a session that
holds the routine's instructions, or replays a conversation small enough to
still include them. Otherwise, and always on a backup AI, after a usage-limit
wait or for a routine that calls a /command, it sends the instructions again.

Past these limits, something is held back and says so in one line: on the
routine's run row, or in the lead bot's "Problems to look at" chat.

| Setting | Default | What it bounds |
| --- | --- | --- |
| `DMZ_ROUTINE_FAILURES_BEFORE_SPACING` | `3` | The runs of one routine that may fail in a row before its next scheduled runs are spaced out. A run that completes, a change to the routine, turning it on again, or a run that failed only because the bot's AI is signed out, out of credit or at its usage limit ends the streak and the spacing. The skipped runs share one row: "Skipped 12 scheduled runs because its last runs failed, so its next tries are spaced out". From `1`. |
| `DMZ_ROUTINE_FAILURE_SPACING_MS` | `3600000` (1 hour) | How long after the failure that starts the spacing the next run waits. From `60000`. |
| `DMZ_ROUTINE_FAILURE_SPACING_MAX_MS` | `14400000` (4 hours) | How long after each later failure the next run waits. Never below `DMZ_ROUTINE_FAILURE_SPACING_MS`. |
| `DMZ_INCIDENT_TURNS_PER_HOUR` | `6` | The turns a lead bot is started for problems in an hour, across all the chats it hears about. Past that, it is not started: you are notified of each such problem, and one line in its "Problems to look at" chat counts them, names the first five chats they came from and links the newest. From `1`. |
| `DMZ_STARTUP_ROUTINE_GAP_MS` | `1800000` (30 minutes) | On a server, how soon after the start that last ran them routines set to "Also run when DmzBot starts" may run again. A start within that time leaves one row per routine: "Not run at 4 starts because DmzBot started again soon after the start that last ran it". `0` runs them at every start. |
| `DMZ_ROUTINE_RESTART_STAGGER_MS` | `30000` (30 seconds) | The time between the runs a restart cut off as each starts again, so they do not all start at once. From `0`. |
| `DMZ_BURST_PART_MAX_RESTARTS` | `2` | The times a burst's part, or its merge, starts again after a restart cut it off. Past that the part fails with "Not started again: DmzBot restarted while this part ran 3 times.", and the parts are posted as they came instead of merged. From `0`. |
| `DMZ_ROUTINE_RUN_LIMIT_HOURS` | `3` | The hours of work a routine run may do when its routine sets no limit of its own. From `1` to `24`. |
| `DMZ_ROUTINE_GOAL_RUN_LIMIT_HOURS` | `12` | The same for a room goal's run, which stays running across every member's turn. From `1` to `24`. |

A run stops when it has worked for its limit, and names it: "Stopped: this run
ran longer than the 3-hour limit". A routine that sets a limit of its own keeps
it, whatever the server's environment says.

A routine every minute (`* * * * *`) is still accepted and is spaced out the
same way. Identical failures are told to you and to the lead bot once: two
failures that differ only in ids, paths, long numbers or times count as the
same, while different exit codes, HTTP statuses or models do not.
A lead bot told of a failure that is this server's own is told not to retry it.

Any value that is not a whole number in range leaves the default. Set them in
the server's environment and restart it.

### Hand-offs and unattended turns

A turn with a person waiting in the chat keeps the limits described under
"A turn that goes silent".

A turn nobody is watching is one a routine, a webhook or an app event started,
or work a bot handed on from such a turn. Past any of these it is stopped, and
its thread (and a routine's run row) gets one line saying which:

| Setting | Default | What it bounds |
| --- | --- | --- |
| `DMZ_UNATTENDED_TURN_MAX_MS` | `14400000` (4 hours) | The time one such turn may work. Time it waits on a person or a computer is not counted. From `60000`. |
| `DMZ_UNATTENDED_TURN_MAX_REQUESTS` | `400` | The requests one such turn may make to its AI. A usage report that names its call counts that call once however often it repeats; reports without a name count one call per step between tool calls; the tool calls count instead when that is the larger number. |
| `DMZ_UNATTENDED_TURN_MAX_DENIALS` | `5` | The permission requests of one such turn that may be denied or go unanswered (each unanswered one waits 15 minutes first). One a person denies is not counted. |
| `loopGuard.unattendedStopAt`, or `DMZ_LOOP_GUARD_UNATTENDED_STOP_AT` | `20` | The times in a row one shell command may fail the same way. For such a turn the loop guard (see "A bot stuck on a failing command") is on whatever `loopGuard.enabled` says, with its note at `loopGuard.steerAt` and its stop here, or at `loopGuard.stopAt` if that is lower. `2`-`1000`. |
| `DMZ_HANDOFF_MAX_FAILURES` | `5` | For work nobody is waiting on: work one request handed to other bots that may fail in a row, with none completing between. At that many the request is stopped with a line naming the last failure. |
| `DMZ_HANDOFF_MAX_TURNS` | `300` | For work nobody is waiting on: the turns one request may hand out in all, across every bot it hands work to. Nothing renews it. Past it no more work is handed out, and the bot that asked still gets one turn to wrap up what came back. |

The three `DMZ_UNATTENDED_TURN_*` settings and
`DMZ_LOOP_GUARD_UNATTENDED_STOP_AT` also take `off`; `loopGuard.unattended:
false` in `config.json` does the same for the loop guard. Any other value that
is not a whole number in range leaves the default. Set them in the server's
environment and restart it.

For work nobody is waiting on, work that fails no longer renews a request's
hand-off limits (64 hand-offs, 96 turns and 48 wake-ups since any work last
completed): only work that completes does. A request a person made keeps the
earlier behaviour and none of the limits above end it on failures alone: the
bot that asked is resumed after each failure and decides. When handed-off work
failed for a reason in the server's own failure words (not anything the bot
said), the bot that asked is told: for this server (it could not start a
process, its disk is full), that sending it again anywhere fails the same way;
for one teammate's own setup (a tool server down, its AI signed out), which
teammate, and that another teammate may do it.

### Pausing every bot

A paused bot's routines skip quietly and leave a row saying so.

**Pause every bot** (any bot's menu in the sidebar, under More) pauses all of
them at once, the bots made later included. It is the same pause as
**Pause bot** ([Pausing a bot, a group or every bot](pausing-bots.md)): work in
progress stops as Stop does, and until **Resume every bot** each routine or
webhook run that comes due is let go with one line in its run log, "Every bot
is paused, so <bot> takes no new work. Resume every bot from any bot's menu in
the sidebar." A message to a bot is refused with the same line. Resuming leaves
a bot or group that was paused by itself paused.

From a terminal on the server, to stop spending at once:

```sh
docker compose exec dmz dmzbot bots pause --all --as you@company.com   # `bots resume --all` undoes it
docker compose exec dmz dmzbot stop --all --as you@company.com         # or only stop the work running now, pausing nothing
```

Both run only inside the container, with `--as` naming a person who holds
`server.manage`: a script token never holds that permission
([Run DmzBot from scripts and CI](headless-cli.md#sign-in-with-a-script-token)).

It has no setting: the pause is kept in `paused-bots.json` in the data
directory and lasts across restarts until it is resumed. If the server cannot
read that file when it starts, every bot is paused, the server log names the
file, and a copy is kept beside it (`paused-bots.json.unreadable-…`). Repair the
file and restart, or resume all bots, which leaves no bot or group paused.

## Updating

Self-hosted servers follow the **stable** channel: a released version that our
own Clouds have run for 48 hours, named by the image tag `stable` and by
[`stable.json`](https://raw.githubusercontent.com/XxxPhEnOmxxX/DmzBot/channels/stable.json).
`latest` follows `main` and is not for a server you rely on. The update check
(`GET /api/updates/check`, **Check for updates** in the app) compares the
server with the stable version; `DMZ_UPDATE_CHANNEL=newest` makes it follow
every release instead.

A server installed with the [installer](deploy-vps.md#update)
updates with `sudo /opt/dmzbot/update.sh`, which the installer puts there.
Its admins can also press **Update server** under **Updates** on the server's own page in Settings (the first one, named after the server), which runs
that same script on the server; a Docker checkout gets the button with
`sudo deploy/update-runner.sh --install`. Anything that runs as the server's user
can ask for the same update, so the runner allows only the standard forward
update, once per stable release, and never removes your own copy of the data.

`deploy/update.sh` is the whole routine for a Docker Compose install
(`/opt/dmzbot/update.sh` is that script, installed by the installer): the
stable image by digest, a copy of `/data` first, a health check that includes
"an engine can still start a bot", and the old image and the copy put back
when the check fails. It is safe to interrupt and to run twice, carries on
when the terminal closes, never goes to an older version unless told to
(`--allow-older`; a server on `latest` moves to stable once the stable version
is newer than the one it reports), and asks before it puts back data from an
update an earlier run left unfinished.
[Every step, the rollback and the exit codes](deploy-vps.md#update).

Routines and queued work survive restarts. A teammate turn in flight runs
again once at the next start, told to check what it already did, and the bot
that asked for it is told. A person's own turn and a running routine are not
run again: the conversation says it was interrupted. Update between runs
where you can.

Stop the server before a filesystem backup so SQLite is copied consistently.
Back up the entire app data directory and, separately, the service user's
engine credentials, browser state, and external workspaces. For Docker, the
whole `/data` volume includes the CLI homes. See the
[backup and restore instructions](deploy-vps.md#back-up) for the exact scope
and stop/start commands.

### The doctor: checking and repairing the data

The doctor checks a server's data folder and repairs what can be repaired
without losing anything. It runs by itself on the first start of each new
version, before the server reads its data. It writes one log line for each
thing it found, and adds a short `doctor` summary to `/api/health` (as seen by
the owner): the names of the checks it fixed and of those left for you, never a
path. When the new version fails its health check, `update.sh` runs that
version's doctor with `--fix`. If the doctor repairs something, the update
starts the new version once more; otherwise it rolls back as before.

You can run it yourself, in the server's container:

```sh
docker compose exec dmz dmzbot doctor --data          # check and report; changes nothing
docker compose exec dmz dmzbot doctor --data --json   # the report as JSON
```

`--fix` also applies the safe repairs. It needs the server stopped, and
`update.sh` runs it for you when a new version fails its health check.

`--data-dir DIR` points it at another folder. It exits 0 when everything is
fine (after `--fix`, fine now) and 8 when a problem is left. `--fix` changes
nothing when it runs as a user other than the data folder's owner.

| Check | Looks at | Repaired by `--fix` |
|---|---|---|
| Data format | `data-format.json` | Never. Data from a newer version stops every repair: install that version, or roll back. |
| Data folder lease | `dmzbot-server.lease` | A lease a dead process on this machine left is retired. A live server means nothing is changed. |
| Folders | the data folder, `events`, `native` | Missing folders are made. |
| Bots and rooms | `bots.json`, `groups.json` | A damaged file (not a whole list) is put back from the whole temp file of a save that was cut short. With no such copy, a copy of the damaged file is kept and you are told how to restore it. A file this user cannot read at all is reported as not checked and left alone. |
| Unfinished saves | `<file>.<pid>.<id>.tmp` at the top of the data folder | Moved into the backup. |
| Engine-run records | `engine-runs/` | Records with neither a server nor a process to stop are moved into the backup. |
| Messages database | `messages.db` | SQLite's `quick_check`. A write-ahead log over 64 MB is folded back into the database. A damaged database is reported, never rewritten. One that cannot be opened (permissions, another program's lock) is reported as not checked, not as damaged. |
| Private files | `config.json`, `sessions.json`, `bots.json`, `messages.db`, … | Made owner-only (0600). |
| Settings file | `config.json` | Never: it tells you `dmzbot config restore latest` when dated copies exist. |
| Conversations database | `registry-stop.json` | Never by `--fix`. When a start stopped because the conversations database is missing, damaged or an older copy, the check says why and names the choices that can work; you pick one (below). |

**When a start stops and asks for a choice.** A server whose conversations live in `registry.db` stops, with one
line at the end of its log, rather than start without them. The line either says nothing is wrong with your data and
to start again (the database was in use, the folder could not be written, or the disk was full; exit code 74), or it
names the choices that can work for this folder (exit code 78, which the service unit does not restart). With the
server stopped, run the one you choose:

```sh
dmzbot doctor --data --recover registry-keep-rows
```

It applies that one choice and nothing else, and only against the stop it answers. Whatever it replaces is moved
aside in the data folder as `<name>.aside-<time>`, never deleted, and never tidied away by the server: remove those
files yourself once you are sure. Then start the server. A choice can be undone: when the database is missing and an
earlier choice moved one aside, the line offers `registry-put-back`, which puts it back. An error nobody expected is
tried again twice; if it comes back a third time in a row the server stops with code 78 and a line that says so.

Before changing anything, a repair copies it into
`<data>/doctor-backups/<time>/`, with a `manifest.json` that lists what changed
(for a file mode, the old mode). When a new run copies something, earlier runs
go: any beyond the ten newest, and, oldest first, as many as it takes to bring
the earlier runs together under 2 GB. A run that kept a copy of `bots.json` or
`groups.json` stays for at least 30 days either way. The copies stay on that
computer and are not part of a workspace backup.

As a server starts, the doctor reads `messages.db` through and copies it before
a checkpoint only while it and its write-ahead log come to 256 MB or less, so an update never waits on a large database;
`dmzbot doctor --data` does both at any size.
