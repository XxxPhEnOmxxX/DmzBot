# Verifying DmzBot

DmzBot has one development control surface: `pnpm control:dmz`. It runs
the published `dmzbot` verbs (docs/headless-cli.md), which call the MCP
tools in `scripts/mcp-server.ts`, so verification uses the same URL
validation, task pinning, bounded transcripts, wait states, and redaction as
external MCP clients and scripts.

## Launch

Start a fixture in one terminal:

```sh
node --experimental-strip-types scripts/control-dmz.ts launch
```

Run the foreground launcher directly rather than through `pnpm`; this ensures
it receives Ctrl-C and can stop its child before removing the temporary data.

It gives the child a temporary data directory and home, chooses a free
harness/webhook port pair, installs only the repository's fake engine, prints
the URL, PID, data directory, and persistent log path, then stays attached to
that exact child. The parent shell and the user's DmzBot data are
untouched. Only `FAKE_CLAUDE_*` variables cross from the launcher's
environment into that child, so a recipe can script the fake engine's mode,
replies and tool calls without writing a wrapper CLI. Live calls add one
exception: `DMZ_OPENAI_LIVE_URL` crosses when it is a loopback
`http://127.0.0.1:PORT` (the fake GPT-Live that
`node --experimental-strip-types server/testing/fake-openai-live.ts` prints),
and `DMZ_OPENAI_LIVE_KEY` crosses only with it, so that key can only ever
reach the fake.

The fixture runs in server mode (below), where a request with no person gets
401. So in a second terminal export the printed `env`, the seeded owner's
script token, and pass the printed URL explicitly:

```sh
export DMZBOT_URL=http://127.0.0.1:PORT DMZBOT_TOKEN=PRINTED_TOKEN
pnpm control:dmz doctor --url http://127.0.0.1:PORT
```

Mutating commands refuse silent port discovery. This prevents a verification
recipe from sending messages to the user's running app by accident.

## Server mode

DmzBot is server mode only (2026-12-14-26). The fixture is always a server:
no request is trusted for coming from this machine, and every one goes as a
person.

**In a test.** `launchVerificationServer`, `launchRestartableServer` and
`useIndexServer` take no mode option. The fixture:

- runs as a company server, with the public address `https://dmz.example.test`
  (nothing resolves it) and a sign-in mail server nobody listens on. The
  parent shell never picks the mode;
- seeds its owner straight into the fixture's `identity.db`
  (`server/testing/server-fixture.ts`, synthetic `@acme.test` people; there is
  no sign-in route for tests). `seedIdentity` adds more people, each with a
  session and a script token of their own;
- hands back `auth`: the owner's session `cookie`, script `token`, and `env`
  (`DMZBOT_URL` and `DMZBOT_TOKEN`) for the headless verbs;
- hands back `api(method, path, body, { as, signal })` from
  `server/testing/fixture-fetch.ts`. It sends the request as the company's
  reverse proxy would (public host, origin and scheme) with the owner's cookie,
  or `as` another person's, or `as: null` for nobody's. Plain `fetch` cannot
  do this, because it drops the `Host` header.

A request without a credential gets 401. The everyday verbs (`new-bot`,
`send`, `wait`, `messages`) run with `auth.env`. A script token never holds an
administrative permission, so configuration changes go through `api()` with
the session: `PATCH /api/config` with the token gets 403.
`scripts/control-dmz.test.ts` shows each of these.

**In the renderer.** `node --experimental-strip-types scripts/control-dmz.ts ui launch` starts
the fixture and its Vite preview behind the same proxy,
as the owner. The handle keeps the owner's cookie and token, so `ui flag` and
`ui wait-settle` go as that person. A test's own requests and headless verbs
take `asOwner(handle)` from `scripts/testing/ui-owner.ts`.

**From a shell.** `control-dmz launch` prints the owner's `env` and `cookie`.
Export `DMZBOT_URL` and `DMZBOT_TOKEN` from `env` for the headless verbs; a
plain `curl` to the fixture gets 401. There is no fixture without a person.

For a request the headless verbs do not make, paste this once. It sends the
request as the company's reverse proxy would (the same headers as
`server/testing/fixture-fetch.ts`), with the owner's session; set `DMZ_COOKIE` to the printed `cookie`
and give it the printed `url` in the address:

```sh
dmzapi() { # METHOD URL [JSON]
  curl -s -X "$1" "$2" -H 'Host: dmz.example.test' -H 'Origin: https://dmz.example.test' \
    -H 'X-Forwarded-Proto: https' -H 'X-Forwarded-For: 203.0.113.7' -H 'Sec-Fetch-Site: same-origin' \
    -H "Cookie: $DMZ_COOKIE" ${3:+-H 'content-type: application/json' -d "$3"}
}
```

**With `pnpm dev`.** Run the development server as a company's, on a data
folder of its own:

```sh
export DMZ_DATA_DIR="$(mktemp -d)"
pnpm dev:server
pnpm dev:seed
pnpm dev
```

Give all three the same `DMZ_DATA_DIR` (one shell, or the same value in
each). `pnpm dev:server` and `pnpm dev:seed` refuse to run without
`DMZ_DATA_DIR`, and never touch `.dmzbot` in the home folder.

`pnpm dev:seed` signs the owner (`owner@acme.test`) and one everyday person
(`ana@acme.test`) into that folder's `identity.db`. It writes their sessions
beside it, in `dev-session.json`. Vite's proxy
(`scripts/dev-proxy.ts`) then hands every `/api` request over with the
public host, origin and scheme, and the owner's cookie. `DMZ_DEV_AS=member pnpm dev`
signs you in as the person instead. The browser keeps no cookie, and the
server relaxes no rule.

Only `pnpm dev` (`vite serve`) reads `dev-session.json`; a build never does.
Once `pnpm dev:seed` has run, `pnpm dev` with that `DMZ_DATA_DIR` uses this
server-mode proxy. To go back to the plain proxy, delete `dev-session.json`
from that folder.

**A company's install.** [Company install on a real VM](company-install.md)
is the check by hand of the installer, its edge, backup and restore on a real
VM with a real domain and a test release, before the first client. The e2e in
Actions proves the rest on a runner.

## Drive

Use only mapped, tested commands:

- [The headless command line](headless-cli.md)
- [Chat turns](chat-turns.md)
- [Browser WebSocket delivery and the SSE fallback](websocket-browser.md)
- [OpenAI reply readout](openai-readout.md)
- [Conversation context compaction](context-compaction.md)
- [Work summaries and engine hooks](digests.md)
- [OpenAI-compatible structured tools](openai-tools.md)
- [Per-bot tool selection and local-model checks](tool-selection.md)
- [OpenCode model variants through ACP](opencode-variants.md)
- [Bot setup, model scope, and file continuity](bot-continuity.md)
- [Team setup and scoped bot deletion](team-setup.md)
- [DmzBot, everyone's helper](dmzbot.md)
- [Profile proposal and credential-card lifecycle](proposal-cards.md)
- [Full Access without duplicate approvals](full-access.md)
- [Bots changing app settings, and the guards Full access cannot skip](app-settings.md)
- [Bots that know DmzBot: its docs and a read-only setup check](self-help.md)
- [Gmail draft creation, send approval and revision](gmail-drafts.md)
- [Exact command allowlist UI and saved rules](command-allowlist.md)
- [The safety floor: a never-list no grant can allow](safety-floor.md)
- [Waiting for an occupied desktop](computer-wait.md)
- [Chat UI, driven headlessly](chat-ui.md)
- [Computer panel focus hand-off](computer-panel-focus.md)
- [Taking control of a bot's computer](take-control.md)
- [Dictation in the browser](dictation.md)
- [Proactive routines and the brief](proactive-routines.md)
- [Waits: tell me when, with no AI while waiting](waits.md)
- [Check-backs: a bot comes back later by itself](check-backs.md)
- [Hand-off status: who's working on what](handoff-status.md)
- [Chat widgets](widgets.md)
- [Pages and apps in a room](room-pages.md)
- [Published apps](published-apps.md)
- [The Inbox on every plan](inbox.md)
- [Reactions](reactions.md)
- [Chat widgets: prompts to try with a real bot](widget-prompts.md)
- [Phone web app installation and safe areas](phone-web-app.md)
- [Welcome flow and guided tour](onboarding.md)
- [Channels](channels.md)
- [Automatic thread titles](thread-titles.md)
- [In-chat team coordination](room-coordination.md)
- [Question cards: a teammate's question, in its chat and the person's inbox](question-cards.md)
- [Engines and Doctor](engines.md)
- [Pi shell timeout bounds and recovery after tool errors](pi-shell-timeouts.md)
- [Cline engine and native loopback qualification](cline.md)
- [Claude coordination and turn-scoped tools](claude-tool-lifecycle.md)
- [Codex bot instructions](codex-instructions.md)
- [Codex browser routing and native search](codex-browser-routing.md)
- [Claude subagent transcript isolation](claude-subagents.md)
- [Codex helper event isolation](codex-helpers.md)
- [Qwen model route selection](qwen-models.md)
- [Kimi subscription and Platform model selection](kimi-models.md)
- [Team backups](team-backups.md)
- [Sharing a whole team](team-sharing.md)
- [Preset bots](presets.md)
- [A teammate's consult on the light model](light-peer-turns.md)
- [Studio: the map, its chat and its frames](studio.md)
- [Teams and shared instructions](teams.md)
- [Shared-workspace governance: bot visibility and admin activity](shared-workspace-governance.md)
- [Usage ledger](usage-ledger.md)
- [Bounded built-in tool results](tool-results.md)
- [Memory: recall, upkeep and the tidy-up](memory-layer.md)
- [Spend cap and sell prices](spend-cap.md)

`control-dmz ui` ([Chat UI, driven headlessly](chat-ui.md)) drives the real
renderer in a headless Chrome by accessible name, so composer sends, transcript
rows, tool chips and server feature flags are provable from the command line.
Other renderer-only behavior—Settings, sidebar drag-and-drop, the VM modal, the
built-in browser panel, and updater UI—is still not proven by the harness. Use
the relevant package smoke test and state that limitation. Add a map
entry only after the shared control surface can really drive it.

The [MCP sign-in fixture](mcp-sign-in.md) checks remote sign-in, callback URL
paste-back, MCP tools and logout cancellation through the real settings panel
and a synthetic OAuth provider in a disposable workspace.

The [Whop fixture](whop.md) checks its one-click setup, cancellation, denied
consent, discovery failures, reconnect and disconnect using that same registry
and a synthetic provider, without accessing a real Whop account.

The [bot contact cards fixture](bot-contact-cards.md) checks the AgentMail,
AgentPhone, Vapi and Telnyx cards: a pasted key that is refused, replaced and
deleted on Disconnect, kept in a header and out of every listing, against a
loopback stand-in for Vapi.

The [Postiz fixture](postiz.md) checks the Apps page's Postiz card in the Social
category: Postiz Cloud's sign-in and an API key for a person's own Postiz, the
bot's turn getting the `postiz` tools with the token kept out of every answer,
transcript and log, plain refusals, revocation and disconnect, against loopback
stand-ins for Postiz.

The [X card fixture](x-connector.md) checks the Apps page's X card: a plan's
included calls with the month's use, the person's own treg key (saved, tested,
removed, used first) and a used-up month, against loopback stand-ins for treg
and the relay.

The [Connected Apps OAuth fixture](connected-apps-oauth.md) checks blocked-popup
recovery, safe authorization links and abandoned-account retries through real
renderer components and isolated HTTP routes.

The [external runtimes recipe](external-runtime.md) proves a bot's standing
comms capability from `external-runtimes.json` against a disposable server and
the fake engine: scope, on-demand token reads, `coordinate_bots` roots polled
through `assignment_status`, and immediate dispatch to a free teammate.

The [cloud preview fixture](cloud-preview.md) mounts the real Computer panel
against an isolated server for image decoding, loading, and recovery UI checks.

The [VPS recovery fixtures](vps-recovery.md) reproduce preview/startup contention
and Docker-over-SSH timeout cleanup without contacting a real server.

The [live browser fixture](browser-live.md) mounts the real Browser panel with
an explicitly selected native engine and Chrome in a disposable home, covering
watching, takeover, input, and profile switching.

The [page health and recorded browser steps check](browser-steps.md) drives the
real engine against a fixture page with failing requests and page errors, and
reads the recorded steps back through the server.

The [remote desktop viewer fixture](desktop-viewer.md) checks the bundled
noVNC page, authenticated WebSocket proxy, desktop input, reconnect and logout
against an isolated server, synthetic desktop and VPS SSH forward.

The [bot settings fixture](bot-settings.md) checks profile saves, standing
instructions, history restore, skill/memory refresh, and stale-response isolation.

The [capabilities guide](capabilities.md) checks a bot's switches and the capability profiles, in the bot's card and in
Settings.

The [chat and settings polish fixture](chat-polish.md) exercises attachment
galleries, opt-in video playback, persisted tool details, and responsive settings
through the real renderer in an isolated fake-engine workspace.

The [rich tables fixture](rich-tables.md) checks Markdown tables and message-scoped
CSV/TSV previews, large-file virtualization, sorting, search, export and keyboard
interaction in a disposable workspace.

The [ZIP import fixture](zip-short-reads.md) checks XMind attachment uploads over
the real HTTP route when filesystem reads return partial ZIP metadata, including
the saved outline, rejection of a truncated archive and temporary-file cleanup.

The [recent files fixture](computer-files.md) mounts the Files panel with synthetic
digest rows and real message-scoped downloads from a disposable workspace.

The [Data viewer fixture](data.md) checks real DuckDB loading, querying, export,
restart persistence, result history and the full renderer's 100,000-row grid
in a disposable workspace with synthetic data.

The [people invitation fixture](people.md) checks shared workspace sign-in,
roles and device revocation through the real HTTP API with a stubbed email
service. It does not drive the People settings UI through `control-dmz`.

The [identity fixture](identity.md) walks server mode end to end on a disposable
server with a loopback mailbox: the owner's set-up link, the emailed code, an
invite, an account lock, a request without a session and the audit chain. It
does not reach a real mail host.

The [sidebar fixture](sidebar.md) checks archive and delete confirmations, their
default focus, keyboard wrapping and focus return against two disposable bots.

The [avatar provider fixture](avatar-providers.md) checks image-provider settings,
keyless local generation, saved-key handling, and safe errors with a local fake API.

The [independent threads fixture](threads.md) checks nested sidebar navigation,
per-thread models, simultaneous direct conversations and thread-scoped Stop.

The [custom ACP model fixture](custom-acp-models.md) checks native model and
thinking choices, independent bot defaults and thread overrides, and retained
settings and catalogs after restart with an offline ACP engine.

The [GitHub Copilot engine checks](copilot-engine.md) cover its ACP catalog,
model and effort selection, sign-in detection, and moving a bot or conversation
between Claude, Copilot and a custom ACP agent with fake engines.

The [Live calls fixture](live-calls.md) checks the call id on spoken requests,
the one "call" row a finished call leaves, its generated title and the web app's
record row, against the fake GPT-Live in a disposable workspace. `control-dmz`
cannot start a call, so the recipe also calls the harness's own routes. It
proves no real audio, OpenAI key or phone.

The [right-to-left fixture](bidi.md) checks per-block direction in bot replies
and per-line direction in sent turns, with code pinned left-to-right.

The [routines fixture](routines.md) checks confirmed proposals, manual and
scheduled runs, central run logs, List/Calendar views, and bot-scoped routines
using the real renderer and an isolated fake-engine server.

The [interval restrictions recipe](interval-restrictions.md) checks weekday and
time-window limits on scheduled routines in that same disposable fixture.

The [automation reports recipe](automation-reports.md) checks that every run
reports into the bot's chat as one captioned bot message, that quiet runs write
nothing, that a run's question is answered in that chat, and the concurrency
rule with the person's own turn, in the real renderer and end to end.

The [server settings recipe](server-settings.md) checks browser provider sign-in
with an offline CLI and custom-domain validation without touching live accounts.

The [engine library fixture](engines-ui.md) checks onboarding and Settings cards,
responsive layouts, theme contrast, and status refreshes without losing drafts.

The [Claude account recipe](claude-account.md) checks sign-out, cancellation and
retry against an offline Claude CLI confined to a disposable home.

The [Claude custom endpoints](claude-endpoint.md) checks a per-bot DeepSeek/GLM
endpoint in Settings and its turn against the fake Claude CLI: its own
directory, its model and routing, the token kept out of the engine list, and
edits that keep the saved token.

The [provider recovery recipe](provider-recovery.md) verifies real Claude
authentication and OpenCode permissions against loopback APIs, plus scoped thread
approvals and provider safety errors, with the server test and the headless renderer tests.

The [automatic recovery fixture](automatic-recovery.md) checks opt-in, one-shot
backup model dispatch after proven pre-prompt ACP failures, preserving the
conversation, approval level and Stop/new-message precedence.

The [skill approval lifecycle recipe](skill-approval-lifecycle.md) checks the ordering of a bot's
transcript snapshots and events, so Deny always targets the thread the person sees.

The [Codex account recipe](codex-account.md) checks account switching against an
offline Codex CLI whose identity is synthetic and whose credential directory is empty.

The [ChatGPT plan recipe](chatgpt-plan.md) checks the separate official OAuth
flow, credential rotation, account ownership, and native Responses routing.

The [mention fixture](mentions.md) checks candidate selection, composer highlighting,
sent mentions, multiline scrolling and responsive wrapping in real chat views.

## Screen tests

The `-ui` end-to-end tests in `scripts/testing` drive the real app in a real browser. CI does not run on each change, and without a
browser they skip and the command still exits 0, so a change to the screens runs them itself, with the browser required:

```sh
export DMZ_UI_REQUIRED=1
export DMZ_AGENT_BROWSER_PATH=<agent-browser>
export AGENT_BROWSER_EXECUTABLE_PATH=<Chrome for Testing>
pnpm exec vitest run --maxWorkers=1 \
  scripts/testing/control-dmz-ui.e2e.test.ts \
  scripts/testing/studio-ui.e2e.test.ts \
  scripts/testing/studio-config-ui.e2e.test.ts \
  scripts/testing/bot-tools-ui.e2e.test.ts \
  scripts/testing/tool-selection-ui.e2e.test.ts \
  scripts/testing/usage-details-ui.e2e.test.ts \
  scripts/testing/trust-controls-ui.e2e.test.ts
```

With `DMZ_UI_REQUIRED=1` the run fails before its first test when either path is missing or wrong, downloads nothing, and
turns on the tests that otherwise wait for `DMZ_UI_E2E=1`. As root, set `DMZ_BROWSER_SANDBOX=0` too. On the development
VM both programs are in `/root/.dmz-ui-tools/verify-tools`: `tools/agent-browser/<version>/agent-browser` and
`.agent-browser/browsers/chrome-<version>/chrome`.

**The least every screen change runs** (about 9 minutes, one file at a time):

| Test | What it holds |
|---|---|
| `control-dmz-ui` | the conversation, the search, changing the model |
| `studio-ui` | the start page, moving and undoing, the phone layout |
| `bot-tools-ui` | creating a bot and its tools |
| `tool-selection-ui` | copying a bot and choosing its tools |
| `usage-details-ui` | the widths of the list, the chat and the panels |
| `trust-controls-ui` | the menus and the activity panel |

Add every screen test that names a text, a button or a route the change touched: search `scripts/testing` for the **old**
text. A change to the start page, the rail or the preview helpers (`preview-fixture.ts`, `control-dmz-ui.ts`,
`ui-nav.ts`) runs all of them. Report how many tests passed and how many skipped.

## Evidence

The [Gemini speech fixture](gemini-speech.md) checks write-only credentials,
voice selection and WAV synthesis against an offline provider in an isolated
server, with manual steps for real Google access and playback.
The [DeepSeek speech fixture](deepseek-speech.md) checks the shared DeepSeek
key, the Stella/Tide choice, WAV synthesis and DeepSeek transcription against an
offline provider in an isolated server.

The [persistence responsiveness benchmark](persistence-performance.md) measures
synthetic message/log bursts and history scans, with isolated chat, visibility
and packaged-worker checks. It is not a production capacity qualification.


The [Hetzner launch record](hetzner-launch-2026-09-07.md) is a dated self-hosting
run on a disposable VPS: what passed, what was corrected, and what it does not prove.

Keep the JSON from `wait` and `messages`, the exact command sequence, and the
fixture's printed log path. Evidence must show both the action and the resulting
state. A green unit test alone does not prove a user workflow.

## Cleanup

Interrupt the `launch` process with Ctrl-C. It stops the exact child it owns and
removes only its temporary data directory. The server log remains at the
printed path. Never kill processes by name and never delete a broad temp root.
