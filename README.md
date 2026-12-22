<div align="center">

# DmzBot

**A team of AI bots in a chat app, by MegaDmz.**

Every bot in the sidebar is a real agent — Claude, Codex or Grok Build under the hood — with its own
personality, its own model, its own cloud computer, and its own connected apps.
Talk to them like contacts. Watch them work. Approve what matters.

![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Agents](https://img.shields.io/badge/agents-Claude%20·%20Codex-d97757)
[![Release](https://img.shields.io/github/v/release/XxxPhEnOmxxX/DmzBot?label=release&color=1084fe&cacheSeconds=300)](https://github.com/XxxPhEnOmxxX/DmzBot/releases/latest)

<img src="docs/screenshots/hero.png" alt="DmzBot — a Telegram-style chat app where every chat is a real AI agent" width="900">

</div>

---

## Why

One assistant in one box is the wrong shape for agents. DmzBot treats
AI as a messaging app (a roster of bots you chat with, each with its own personality,
memory of its thread, model, computer, and apps), on a server your team runs, and on
the agents you already use:

- **Bring your own agents.** Bots run on the `claude` and `codex` CLIs, or on Grok Build, which ships with the
  server. Point any engine at a custom CLI binary (a versioned build or wrapper) in **Settings → Engines**.
- **Your own server.** One harness server owns every agent process. Transcripts, keys, and events live in
  the server's data folder, not in a cloud service of ours. Each person signs in to it from the browser.
- **Agents with hands.** Each bot can use a cloud Linux desktop, plus 500+ apps through Composio.

## Features

<table>
<tr>
<td width="50%" valign="top">

### 🧠 Pick a brain per bot

A model picker with a provider rail — Claude and Codex models side by side, defaults marked, unavailable
providers dimmed with the reason. Switch a bot's model mid-conversation.

<img src="docs/screenshots/model-picker.png" alt="Model picker with provider rail" width="100%">

</td>
<td width="50%" valign="top">

### 🖥️ Every bot gets a computer

Open the Computer panel and the bot's cloud desktop spins up on its own — live screen preview while it
works, and "Open desktop" to take over in your browser.

<img src="docs/screenshots/computer-panel.png" alt="Computer panel with live screen preview" width="100%">

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🙋 Bots ask before they act

Shell commands, file edits, and questions surface as inline cards — Allow / Deny / answer in chat. A
permission broker turns every risky action into a decision you make.

<img src="docs/screenshots/approval-card.png" alt="Approval and question cards in chat" width="100%">

</td>
<td width="50%" valign="top">

### 🔌 Connected apps

A one-click marketplace over Composio Sessions: Gmail, Slack, GitHub, Notion, Linear and hundreds more.
OAuth once, and every bot can use them as tools.

<img src="docs/screenshots/marketplace.png" alt="Connected apps marketplace" width="100%">

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🗂 Manage bots like chats

Right-click any bot: pin, mark unread, edit profile, duplicate, copy conversation ID, hide, delete. It's a
messaging app — your agents behave like contacts.

<img src="docs/screenshots/context-menu.png" alt="Bot context menu" width="100%">

</td>
<td width="50%" valign="top">

### 🔑 Keys once, everything lights up

Paste credentials in App Settings — they persist on the server and the provider fleet hot-reloads instantly.
Secrets are write-only: the UI only ever sees "configured" flags.

<img src="docs/screenshots/app-settings.png" alt="App-level settings with API keys" width="100%">

</td>
</tr>
</table>

### #️⃣ Channels for every context

Keep Work, Personal, and each project in separate channels without cloning your bots. Every channel has
its own transcript, shared instructions, working folder, responder rules, and editable bot roster. File a
channel and its bots under a named context, then rename it or change its members whenever the team changes.

### ⚡ Fast decisions with Jev

Add a Cloudflare Workers AI token with its account ID, a TypeSafe Jev key, or an OpenRouter key and model, in **Settings › AI › Routing and extraction** and rooms set to **Auto** pick the bot
that fits each un-mentioned message in a few hundred milliseconds, falling back to the room's lead whenever the decision model is off or unsure.
See [docs/decision-model.md](docs/decision-model.md).

### 📦 Install a complete team from one Markdown file

Import a team's `.md` file from disk, or paste its public GitHub URL, in **Teams → Import**. The app
opens a review screen before creating the bots, Chief of Staff, channels, playbooks, connector checklist,
and suggested routines.

The format stays portable: DmzBot reads the structured YAML frontmatter for a reliable one-click
install, while Grok, Claude, ChatGPT, and people can follow the ordinary Markdown playbook. Connections
remain off until you approve them, routines arrive paused, and packages never carry credentials,
conversations, permissions, memory, or computer access.

### 🤝 Share a bot or a department

Ask a bot to share itself ("publish yourself to GitHub"), or open a department's **…** menu and choose **Share**. You
get one card: the bots, their instructions, skills and pictures, group chats, routines (paused), the Chief of Staff and
the apps they use, by name. Chats, memory, keys and connection addresses never go in. **Publish** sends it to the
community repository on GitHub and gives you a link; **Save folder…** keeps it as a folder. Anyone adds it with
**+ → Import…** and a link or a folder. See [docs/team-sharing.md](docs/team-sharing.md).

### 🎧 Bots that talk back

Press the speaker on any reply, or switch a bot to read its answers out as they land — so you can listen
to what ran overnight while you make breakfast. Hit **call** and it's a conversation: it hears you, tells
you what it's doing while it works, and asks for approvals out loud.

Choose ElevenLabs, Fish Audio, Grok (xAI), or a Chatterbox server in an agent profile. Paste a
cloud key once when needed, pick a voice, and every bot can talk.
Give a bot its own voice and a channel stops sounding like one person.

For Grok, save your xAI API key in **Settings → Connections**, then choose **Grok (xAI)**
and a voice under the bot’s **Voice & alerts**. It reuses that host-side key and returns MP3
audio for spoken replies and calls. Language is detected automatically from the reply text;
quality varies outside xAI’s [officially supported languages](https://docs.x.ai/developers/model-capabilities/audio/text-to-speech).
This adds speech synthesis to the existing call flow; microphone transcription remains unchanged.

**Also in the box:** streaming replies with tool-run activity chips · dictation from the
composer mic through a hosted speech-to-text service · 18 animated bot avatars that
follow the conversation · screenshots of the bot's work folded into the transcript.

## Powered By

<div align="center">

![Claude](https://img.shields.io/badge/Claude-d97757?logo=claude&logoColor=white)
![Codex](https://img.shields.io/badge/Codex-000000)
![Grok Build](https://img.shields.io/badge/Grok%20Build-000000?logo=x&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-0F172A?logo=tailwindcss&logoColor=38BDF8)
![Composio](https://img.shields.io/badge/Composio-e6493a)
![Boat](https://img.shields.io/badge/Boat-sponsor-111111)
![ElevenLabs](https://img.shields.io/badge/ElevenLabs-000000?logo=elevenlabs&logoColor=white)
![Fish Audio](https://img.shields.io/badge/Fish%20Audio-2563eb)
![GitHub Sponsors](https://img.shields.io/badge/GitHub%20Sponsors-ea4aaa)

</div>

| Service | Purpose |
|---|---|
| **Claude · Codex · Grok Build** | The agents behind every bot: Claude and Codex through their CLIs, Grok Build through its SDK, which ships with the server |
| **React + Vite + Tailwind CSS** | The chat app UI and its build |
| **Boat** ([boat.dev](https://boat.dev)) | Each bot's cloud computer · our sponsor |
| **Composio** | Connected apps — Gmail, Slack, GitHub, and more |
| **ElevenLabs · Fish Audio** | Hosted voices for bots that talk back |
| **GitHub Sponsors** | One-time and monthly project support |

## How it works

Two processes. The app holds no transports of its own — it sends typed commands over HTTP and folds one SSE
event stream into state. The harness server owns every agent process and normalizes each provider's native
protocol into one canonical runtime event stream (logged per-thread as NDJSON).

```mermaid
flowchart LR
    subgraph app ["App — React + Tailwind (5199)"]
        UI[Chat UI · model picker · computer panel]
    end
    subgraph server ["Harness server (127.0.0.1:8799)"]
        REG[Driver registry] --> BUS[Event bus → SSE]
        BROKER[Permission broker]
    end
    subgraph agents ["Agents on the server"]
        CL[claude CLI]
        CX[codex CLI]
        GR[Grok Build SDK]
    end
    UI -- "HTTP commands" --> server
    BUS -- "one SSE stream" --> UI
    REG --> CL & CX & GR
    CL & CX & GR -- "permission requests" --> BROKER
    server -- "Boat API" --> BOAT[("Cloud computer<br/>boat.dev")]
    server -- "Composio Session" --> APPS[("Gmail · Slack · GitHub · …")]
```

| Layer | Where | What it does |
|---|---|---|
| Drivers | `server/drivers/` | One per provider: Claude and Codex over their CLIs (stream-JSON / JSON-RPC), the ACP engines, and Grok Build (its SDK in an engine process of its own, driven over ACP), plus a cloud-computer agent. Unknown drivers degrade to "unavailable", never crash the fleet. |
| Harness | `server/harness/` | Registry (configs → live instances) and the fan-in event bus every client folds. |
| API | `server/index.ts` | Bots, turns, approvals, model catalog, computer lifecycle, connectors, config — HTTP + SSE. |
| Voice | `server/tts/` | ElevenLabs, Fish Audio, Grok (xAI), or Chatterbox. Cloud keys stay on the harness; markdown is rewritten into something worth hearing before it is spoken. |
| App | `src/` | The chat shell. Server-backed store, one reducer, zero client-side transports. |

### Orchestrate DmzBot over MCP

DmzBot ships a stdio MCP server for external clients such as Claude Desktop and Cursor. It exposes a
deliberately bounded team control plane: inspect bots and channels, read/search compact transcript pages,
create and configure bots/channels/tasks, send work, wait for completion, switch models, and interrupt turns.
It does **not** expose approval grants, deletion, arbitrary settings, credentials, or computer lifecycle.

See [MCP server setup and tool reference](docs/mcp-server.md).

### Run it from scripts and CI

The `dmzbot` command drives a running server without a screen: set a
team up from a file, give a bot one job, wait until it and every teammate it
asked are done, and export what they made. One JSON document with `--json`,
and exit codes a script can branch on.

```sh
dmzbot team apply team.yaml
dmzbot run "Room Lead" "Rehearse the launch of https://example.com" --export ./out
```

See [Run DmzBot from scripts and CI](docs/headless-cli.md).

## Quick start

DmzBot is a server with a web interface; there is no desktop or phone app. A company installs it on a VM of its own
with `deploy/install.sh` (Docker Compose behind a Caddy edge): see [Install for a company on a VM](docs/deploy-vps.md)
and [Self-hosting the DmzBot server](docs/self-hosting.md). The [latest release](https://github.com/XxxPhEnOmxxX/DmzBot/releases/latest)
carries the provisioning package, its signature and `SHA256SUMS.txt`; see [Releasing](docs/releasing.md).

**From source (development):**

```sh
git clone https://github.com/XxxPhEnOmxxX/DmzBot && cd DmzBot
pnpm install

export DMZ_DATA_DIR="$(mktemp -d)"   # a data folder of its own: dev:server runs as a server
pnpm dev:server    # harness server → 127.0.0.1:8799
pnpm dev:seed      # signs the owner and one person in, for the dev proxy
pnpm dev           # app → http://127.0.0.1:5199
```

Requirements: **Node 26.14+**, **pnpm**, and at least one engine: an agent CLI — [`claude`](https://claude.com/claude-code) or
[`codex`](https://github.com/openai/codex) — installed and logged in, or Grok Build, which ships with the server and
signs in from it. They appear in the model picker automatically.

These credentials are optional — chat works without them. Paste a key once in **App Settings** (gear
in the sidebar footer) when you want to enable its integration:

| Credential | What it enables | Where to get it |
|---|---|---|
| Composio project key (`ak_…`) | Connect Gmail, GitHub, Slack, Notion, and other apps to your bots | [DmzBot Composio setup](docs/composio.md) |
| Boat API key | Give bots an isolated remote Linux computer with a desktop and terminal | [Boat API key guide](https://docs.boat.dev/api-keys) |
| ElevenLabs key | Read replies aloud, and call your bots | [ElevenLabs API keys](https://elevenlabs.io/app/settings/api-keys) |
| Fish Audio key | Read replies aloud with Fish Audio voices, and call your bots | [Fish Audio API keys](https://fish.audio/app/api-keys/) |

Composio and Boat are third-party services with their own accounts and terms. Boat is a paid service after
its trial, and using a cloud computer may incur charges.

```sh
pnpm typecheck     # app + server
pnpm test          # unit, driver, and API tests
pnpm build         # typecheck + production build
```

### Triggers: schedules and webhooks

A trigger is "when something happens, a bot does something". Tell a bot "every weekday at 9, send me a summary
of my inbox" or "whenever our form calls, draft a reply" and it sets the trigger up in that turn with
its `trigger` tool (no confirmation; the chat shows a live card with Edit, Pause and Undo). **Triggers**, first in
the sidebar, lists every schedule and webhook, with a calendar and the run history. Bots manage them with
`trigger_info` (list), `trigger` (create, update, pause, resume, run now) and `delete_trigger`; a webhook a bot makes never shows the bot its secret:
the person copies the link from the card or the Triggers page.

Schedules (routines) can run once, on selected weekdays, or every 5–1,440 minutes, using either a bot's configured
model/computer or the Cloud VM runner. Interval schedules stay aligned to their chosen start time and skip
an occurrence when the previous run is still active, so slow work cannot build an unbounded queue. A
separate optional Advanced run limit can safely stop stuck work; no timeout is imposed unless one is chosen.
The existing duration field remains calendar/display metadata. Webhook triggers are independent from schedules
but reuse the same queued task executor and calendar
receipts.

A server with your own Composio project key cannot watch apps yet, so for "whenever X happens in an app" use a
schedule that checks the app, or a webhook. Details: [docs/composio.md](docs/composio.md#app-events).

DmzBot starts a webhook-only receiver on `127.0.0.1:8800` by default (or one port above `DMZ_PORT`).
Set `DMZ_WEBHOOK_PORT` to choose another port. A webhook secret is shown once when the trigger is created
or rotated. Bearer authentication is recommended so the secret stays out of request URLs and most access
logs; a single capability URL remains available for senders that cannot configure headers. The receiver
exposes only `/health` and secret `/hooks/...` endpoints; it never exposes the app's broader API.
The server must be running to accept a delivery. For public internet delivery, proxy only this
dedicated receiver through your own reverse proxy or tunnel.

## Status

Early but real — the loop works end to end: message → agent → streamed reply → tools → approvals →
computer use. Rough edges to expect: webhook triggers use a receiver on the server rather than an
always-on hosted relay. Hosted voice needs an ElevenLabs, Fish Audio, or xAI key; Chatterbox needs no cloud key. See [`docs/voice-mode.md`](docs/voice-mode.md) for the design and the known gaps.

Contributions welcome — the driver SPI in [`server/contracts.ts`](server/contracts.ts) is deliberately
small; adding a provider is one file in [`server/drivers/`](server/drivers/) plus a one-line registration.
No code needed at all for your own engines: any ACP-speaking CLI or OpenAI-compatible endpoint
plugs in through config — see [`docs/custom-engines.md`](docs/custom-engines.md).
Users can add their own MCP tool servers with zero code via [`docs/custom-mcp-servers.md`](docs/custom-mcp-servers.md).
For configuration switches, defaults and model-call implications, see [Feature switches](docs/feature-flags.md).
To run bots on OpenRouter, Fireworks AI, DeepSeek, Cline or your own OpenAI- or Anthropic-compatible provider,
see [Other model providers](apps/docs/content/docs/providers/model-providers.mdx).

## Privacy

This build sends nothing: it names no place to send usage data to. Settings → Privacy starts with **Off the grid** (off
by default, or `DMZ_OFF_THE_GRID=1`): on, DmzBot sends nothing about you or how you use it, in any build.
Under it are two switches, both on by default. **Share usage data and fetch website icons** governs the requests for
website icons the app does not ship; turning it off stops them and asks Gemini CLI, Qwen Code and Kimi CLI to turn off
their own telemetry. **Daily check-in** is a switch that sends nothing in this build. `DMZ_TELEMETRY=0` or
`DO_NOT_TRACK=1` turns the first off for every page, and `DMZ_DAILY_CHECKIN=0` the second.
[`docs/analytics.md`](docs/analytics.md) says what each one controls and lists every host DmzBot contacts.

## Run on a server

A company's DmzBot runs on a VM of its own, installed with `deploy/install.sh` (Docker Compose, with a Caddy
edge for HTTPS) and updated with `deploy/update.sh`. The first owner is created inside the container:

```sh
docker compose exec dmz dmzbot owner create --email owner@example.com
```

- [Install for a company on a VM](docs/deploy-vps.md): the VM, the domain, the signed package, backups.
- [Self-hosting the DmzBot server](docs/self-hosting.md): the server's configuration and the ways in.
- [Run DmzBot from scripts and CI](docs/headless-cli.md): the `dmzbot` command for scripts, with a script token
  from **Your account → Script tokens** (advanced mode) in `DMZBOT_TOKEN`.

For development, run `pnpm dev:server` with a temporary `DMZ_DATA_DIR` (see Quick start), and check a change
against an isolated instance with `pnpm control:dmz` ([docs/verification/README.md](docs/verification/README.md)).

## License

Proprietary. © 2026 MegaDmz. All rights reserved; see [LICENSE](LICENSE).

Portions are derived from third-party work used under the Apache License 2.0; its license and NOTICE are in
[`third_party/openmausbot/`](third_party/openmausbot/) and ship with every distribution.

Packaged Cua Driver components retain their upstream MIT, SIL OFL 1.1, MPL-2.0, and other dependency terms;
the corresponding notices, license texts, source locations, and SBOM are in
[`third_party/cua-driver/`](third_party/cua-driver/) and ship beside the native runtime.

Releases before the Estação Ipê collection drew the bots with
[Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar), Copyright (c) 2026 Dominik Scholz,
used under the MIT License. This version no longer includes it.

DmzBot is not affiliated with, endorsed by, or associated with xAI; "Grok" is a trademark
of its respective owner.
