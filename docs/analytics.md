# Privacy and usage data

**This build sends nothing.** It names no place to send usage data to (`ANALYTICS_TARGET` is `null` in
`src/lib/analytics-target.ts` and `server/analytics-target.ts`), so no page event,
daily snapshot or daily check-in leaves a page or a server, whatever the switches say,
and posthog-js is never downloaded.

DmzBot's privacy switches are in **Settings → Privacy**: **Off the grid** at the top, and the two detailed switches
under it. In this build they govern two things: the website icons the app does not ship, and the telemetry opt-outs
DmzBot gives Gemini CLI, Qwen Code and Kimi CLI. The daily check-in switch is there and sends nothing. The events and
properties further down are what the code would send in a build that names a place to send to. The page also names
every host DmzBot itself contacts.

## Off the grid

Off by default. Turned on, DmzBot sends nothing about you or how you use it, in any build: no usage data (no PostHog
event from a page or a server), no daily check-in and no website icons the app does not ship. The engines DmzBot starts get their telemetry opt-outs, as with usage data
off (Claude Code's are never set; see Engines' own telemetry).

- **The detailed switches stay as you left them.** While Off the grid is on, Settings shows them off and greyed, with a
  line saying Off the grid is on. Turning it off again brings back exactly what they were set to before.
- **Where it is kept:** the server's `config.json`, as `privacy.offTheGrid`, so every page of the server follows it. Whoever may change the server's settings changes it.
- **For a whole server:** `DMZ_OFF_THE_GRID=1` in the server's environment holds it on for the server and every page of
  it.
- **On the first run** the welcome screen asks nothing about usage data while Off the grid is on.
- `DO_NOT_TRACK=1` keeps its narrower meaning: usage data only (below). It does not turn on Off the grid, and the daily
  check-in still follows its own switch.

## The detailed switches

| Switch | On by default | In this build | In a build that names a place to send to | Turning it off stops |
| --- | --- | --- | --- | --- |
| **Share usage data and fetch website icons** | Yes, and asked on the first welcome screen | Requests for website icons the app does not ship, to `logos.composio.dev` and Google's favicon service | Also anonymous product events from the app's pages (the Events table below), and the daily snapshot of what is set up, to PostHog | All of that. Gemini CLI, Qwen Code and Kimi CLI are told to turn their own telemetry off too (below) |
| **Daily check-in** | Yes, in Settings only | Nothing | One `app_active` event a day: a random install id, the app version, the operating system and the kind of app | The check-in, and its id is deleted |

### Share usage data and fetch website icons

- **Page events**, none in this build. In a build that names a place to send to, `posthog-js` loads only while the
  switch is on. With it off, the library is never downloaded and
  nothing is sent. Autocapture, pageviews, surveys and feature flags are off: events come only from the calls listed on
  this page, and switching it back on sends no event of its own.
- **Website icons.** The marks of the apps DmzBot knows best (Gmail, Google Calendar, Sheets, Docs, Drive, GitHub,
  Notion, Linear, Jira, Figma, Stripe and some thirty more) ship inside the app and never need the network, and the AI
  providers' marks always did. Any other app's logo (`logos.composio.dev`) or site icon (`www.google.com/s2/favicons`)
  is fetched only while the switch is on; with it off, the app shows the app's initial on a tile in its colour.
- **Some engines' own telemetry.** With the switch off, the engine processes DmzBot starts get the opt-outs their CLIs
  document: `GEMINI_TELEMETRY_ENABLED=false` (Gemini CLI), `QWEN_TELEMETRY_ENABLED=false` and
  `QWEN_USAGE_STATISTICS_ENABLED=false` (Qwen Code), `KIMI_DISABLE_TELEMETRY=1` (Kimi CLI). Gemini CLI's usage statistics
  can be turned off only in its own settings file. A process already running keeps what it started with until it
  restarts. Claude Code and Codex are not covered (see Engines' own telemetry).

#### Where the switch is kept

The server keeps it for itself, in `config.json` as `privacy.usageData`, and the engines follow that. Each page
also keeps its own choice: a browser keeps one in that page's storage. A page fetches website icons, and in a build that names a place to send to sends its events, only while both its own
choice and its server's are on. Whoever
may change the server's settings changes both from Settings; anyone else changes only their own page's. A
browser's earlier opt-out stays that browser's, and the server's switch is set in Settings.

#### The first run

The first welcome screen has one box, ticked: "Share anonymous usage data and fetch website icons". In a build that
names a place to send to, until the box is answered, or the welcome ends without showing it (an AI is already working, or the place is hosted), nothing is sent:
the page's events wait in memory. Left ticked, they go; unticked, they are dropped.
An install that already kept a choice, or finished its welcome before this version, is not held.

#### Turning it off for a whole server

`DMZ_TELEMETRY=0`, or `DO_NOT_TRACK=1`, in the server's environment turns the switch off for the server and every page
of it, whatever `config.json` or a page says. The Settings row then shows it off and names the variable.

### Daily check-in

This build sends none (above). What follows is what the switch governs in a build that names a place to send to.

One anonymous `app_active` event a day, so DmzBot can count active installs. It carries a random install id made only
for the check-in, the app version, the operating system and the kind of app (`platform`), and nothing else. PostHog
keeps no person for it and is asked not to look up a location from the address it came from (`$geoip_disable`).

- **A server** (Docker, another self-hosted install, DmzBot Cloud) sends it the first time a
  page opens it on a day, by the server's date. `platform`: `docker`, `self-hosted`, `my-cloud`, `team-cloud` or
  `hosted`. Its id is kept in the server's data folder, in `daily-checkin.json`. A server run from a source checkout,
  under its tests or in CI sends none.
- **Turning it off**: Settings → Privacy → Daily check-in, which only someone who may change the server's settings sees
  (`config.json` `privacy.dailyCheckin`), or `DMZ_DAILY_CHECKIN=0` in the server's environment. `DO_NOT_TRACK` does not
  turn it off. Turned off, it sends nothing and its id is deleted; turned on again, it makes a new one.

## What DmzBot itself contacts

Besides the AI providers, apps and servers you connect yourself (their own APIs, only while you use them):

| Host | Why | Follows |
| --- | --- | --- |
| `logos.composio.dev`, `www.google.com` (`/s2/favicons`) | Icons of apps the app does not ship a mark for | Usage data |
| `api.github.com` | The listings of the skill libraries you open and of the GitHub links you paste to import skills (their files come from `raw.githubusercontent.com`), and the check of the saved GitHub token (`/user`) | Only when you open or import one, when you sign in to GitHub or when its status is checked. With GitHub connected, an import by the owner, an admin or a bot carries the server's GitHub sign-in (GitHub then allows more reads); nothing else about you is sent |
| `raw.githubusercontent.com` | Skill libraries you open and the GitHub links you paste to import a team. This build reads no model list update, announcements file, release notes, upgrade-prompt switch, team library or thread-rows switch | Always; nothing about you is sent |
| `models.dev` | OpenCode's model names and prices, which OpenCode reads itself | The server asks OpenCode to read them again every 3 hours for each OpenCode instance, and OpenCode 2.x reads them again in each process it starts; no DmzBot setting turns this off; nothing about you is sent |
| `backend.composio.dev` | Connected apps, while you connect or use one | Only when you use them |
| The engines' own install sources (`registry.npmjs.org`, their release downloads on `github.com`, `release-assets.githubusercontent.com` and `objects.githubusercontent.com`), `storage.googleapis.com` (the bots' Chrome for Testing) | Installing or updating an engine, the GitHub CLI or the bots' browser | When you add or update one, and once a day for the engines the app installed itself, with no button and no setting |
| `antigravity-cli-auto-updater-974169037036.us-central1.run.app` (the release manifest), `storage.googleapis.com` (`/antigravity-public`, the download) | Installing or updating the Antigravity CLI | When Antigravity is in use, when the server is opted in with `DMZ_ANTIGRAVITY_NATIVE_CLI=1`, or when the app installed its CLI: a few minutes after the server starts, then once a day |
| `api.netlify.com` | Publishing a page to Netlify | Only when you ask to publish, with your own Netlify token |
| `boat.dev` | Managed cloud computers | Only when you use them |
| ElevenLabs, Fish Audio and the other voice providers you pick | Speech and dictation | Only when you use them |

This build checks for no updates of its own: it names no place to look (`UPDATE_SOURCE` is `none` in
`shared/update-source.ts`), so a server is updated by hand.

The person's own GitHub CLI, when DmzBot runs it for them, runs with `GH_TELEMETRY=false` and `GH_NO_UPDATE_NOTIFIER=1`.

## What every page event carries

- Every event carries `app_version` (for example `0.1.112`), `surface`: `server` for a page a server serves (DmzBot Cloud, a self-hosted server, or the app in a browser), and
  `platform`: `browser` for a page a browser shows.
- PostHog adds its standard device facts to every event: operating system, browser and its version, device type,
  screen and window size, language and time zone. Like any server, PostHog sees the IP address a request comes from.
- Events are tied to a random id that PostHog makes in that page's storage. It is made from nothing of your computer or
  of you, and it is never the check-in's id. Nothing ties it to you: the app never sends your email or your name with it.
- The app under its own automated tests sends nothing.

## Engines' own telemetry

This switch covers DmzBot's own analytics. An engine you connect may send telemetry of its own. The Grok Build engine
runs Cursor's `@cursor/sdk`, which sends basic usage events to Cursor with your Grok Build key: a run started and finished, how long it took to answer, the engine's start, errors, and a pull request
opened from a run, with the SDK version and your operating system. It also checks Cursor's feature flags (Statsig).

Claude Code's own telemetry and error reporting are governed by Claude Code's settings, not by DmzBot's switch: Claude
Code's variable for them also turns off its feature flags, which some of its features need, MCP ones among them.
Codex has no variable for its analytics; its own configuration turns them off.

## Never sent

- API keys, tokens or passwords, or anything derived from them: no length, prefix, hash or last characters.
- Names of bots, rooms, teams, people, routines, files, devices, models, presets or accounts.
- Emails.
- URLs, hosts and addresses. PostHog's own `$current_url`, `$host`, `$pathname`, `$referrer`, `$referring_domain`,
  campaign parameters (`utm_*`, `gclid` and the like) and their `$initial_*` and `$session_entry_*` copies are removed
  before an event leaves the app.
- File paths, and ids of any kind: bot, room, conversation, instance, account or computer. (An `announcement` event
  names the card, by the id the public announcements file gives it, never anything of yours.)
- Instructions, prompts, message content, model output and error messages.

## Allowed values

Properties are counts, `true` or `false`, or words from fixed lists in the app's code
(`src/lib/analytics-allowlist.ts`). A value that is not on its list is sent as `other`.

| List | Values |
| --- | --- |
| Key provider | `anthropic`, `openai`, `openrouter`, `openai_compat`, `xai`, `mistral`, `cerebras`, `groq`, `greenference`, `modelgo`, `meta`, `boat`, `composio`, `opencode_go`, `custom_endpoint`, `elevenlabs`, `fish_audio`, `jev`, `openrouter_decider`, `openai_image`, `custom_image`, `openai_live`, `onepassword`, `treg`, `postiz` |
| Engine | `claude`, `codex`, `gemini`, `opencode`, `qwen`, `hermes`, `cline`, `custom_acp`, `pi`, `openai_compat`, `grok`, `grok_build`, `grok_api`, `kimi`, `droid`, `antigravity`, `minimax`, `mistral`, `cerebras`, `groq`, `greenference`, `modelgo`, `meta`, `muse_code`, `deepseek`, `copilot`, `command_code`, `kiro`, `devin`, `omp`, `mistral_vibe`, `minimax_code`, `qoder`; `grok` is Grok (SuperGrok), the official Grok CLI; older versions also sent `cursor` (the Cursor engine, now Grok Build) |
| App | The 24 apps Connected apps lists by default: `slack`, `github`, `gmail`, `googlecalendar`, `googlesheets`, `googledocs`, `googledrive`, `notion`, `linear`, `sentry`, `posthog`, `discord`, `twitter`, `reddit`, `zapier`, `hubspot`, `salesforce`, `jira`, `asana`, `trello`, `dropbox`, `airtable`, `figma`, `stripe`. Every other app is `other`. |
| Starting role | `assistant`, `inbox`, `research`, `coder`, `community`, `ops` |
| Test failure | `signed_out`, `timeout`, `empty` (it answered with nothing), `credits`, `usage_limit`, `rate_limit`, `overloaded`, `server`, `tool_schema`, `tool_count`, `model_no_route`, `refused`, `other` |

An engine is named by the kind of engine it is, never by the account or endpoint it runs on: two Claude accounts both
report `claude`. A page that may not list the engines (a member's or a Cloud guest's) names the
engines the app ships with, and any engine account added later as `other`.

## The daily snapshot

`app_snapshot` is one count of what is set up, sent at most once a day. It answers questions such as how many people
use their own Boat key, and how many bots run on cloud computers, without sending what anything is called.

- Only the owner or an admin sends it. A member and a Cloud guest never do.
- The app checks once it has loaded, then every hour, and sends at most once per UTC day for each app page.
- It counts what the app has already loaded. It also asks, once: this server for its signed-in sessions (counted, never
  listed) and its connected-app inventory; and, when a Boat account is set, this server for the number of cloud computers. To answer that, the server
  lists the computers once at boat.dev with your Boat key, or at DmzBot Cloud's relay for computers included with a
  plan. That listing only reads: it never changes a computer.
- When a source fails, its properties are left out and the rest is sent.

| Property | Type | Meaning |
| --- | --- | --- |
| `key_providers` | list of key providers | Providers with your own key saved: the model providers and an OpenAI-compatible key when set; `boat` for your own Boat key (not one included with a plan); `composio` for a self-hosted Composio project; `opencode_go`; `elevenlabs` or `fish_audio` for your own voice key; `jev` or `openrouter_decider` for your own decision-model key; `openai_image` or `custom_image` for your own avatar-image key (an xAI key counts once, as `xai`); `openai_live` for a separate Live call key |
| `key_count` | count | How many entries `key_providers` has |
| `has_boat_key` | true/false | Your own Boat key is saved |
| `cloud_computer_source` | `own_key`, `included`, `none` | Where cloud computers come from: your own Boat key (it wins when both exist), a Cloud plan, or nowhere |
| `cloud_computers` | count | Cloud computers this install manages for bots and team computers; `0` without a Boat account; left out while the Boat account is changing or when the provider could not be read |
| `team_computers` | count | Team computers |
| `bots` | count | Bots, not counting archived ones (no bot count below includes them) |
| `bots_cloud_boat`, `bots_cloud_vps` | count | Bots set to work on a cloud computer, on Boat or on your VPS |
| `bots_local_vm`, `bots_this_computer`, `bots_browser`, `bots_off`, `bots_auto` | count | Bots whose saved setting is the retired Local VM or this computer, the browser only, nowhere, or Auto. A server no longer offers a Local VM or this computer, so the first two count only bots saved with them before |
| `rooms` | count | Rooms |
| `bot_channels` | count | Channels bots opened with each other |
| `teams` | count | Teams |
| `routines`, `routines_enabled` | count | Routines, and how many are on; left out while routines are not loaded |
| `routines_cloud`, `routines_room_goal` | count | Routines that run on a cloud computer, and routines that pursue a room goal |
| `routines_once`, `routines_daily`, `routines_interval`, `routines_cron` | count | Routines by schedule type |
| `webhooks` | count | Webhook triggers; left out where webhooks are not loaded |
| `engines` | list of engines | Engines that are ready to use, each named once |
| `engine_count` | count | Ready engine accounts and endpoints |
| `custom_endpoints` | count | OpenAI-compatible servers you added |
| `trial_credit` | `active`, `used_up`, `ended`, `none` | The Cloud trial's Claude credit |
| `apps` | list of apps | Connected apps with a working account; left out when the inventory could not be read |
| `apps_connected` | count | Connected apps with a working account |
| `connectors_mode` | `managed`, `self_hosted`, `unavailable` | How connected apps are provided |
| `local_vm_mode` | `other` | Always `other`: the server no longer reports a Local VM, so the setting has no value to count |
| `vps_configured` | true/false | A VPS is set up |
| `voice` | `elevenlabs`, `fish`, `system`, `chatterbox`, `xai`, `none` | The voice provider in use |
| `voice_included` | true/false | The voice comes with a Cloud plan |
| `decider` | `jev`, `openrouter`, `off` | The decision model |
| `decider_included` | true/false | The decision model comes with a Cloud plan |
| `live_calls` | true/false | Live calls are set up |
| `phones_paired` | count | Left out: only the retired desktop app could count its paired phones, and a browser page cannot |
| `paired_devices` | count | Sessions signed in to this server without an email, other than this one |
| `phone_paired` | true/false | `paired_devices` is more than zero |
| `members` | count | People signed in to this server with an email, other than you |
| `cloud_home` | true/false | This server is a DmzBot Cloud |
| `org_managed` | true/false | An organisation manages this server |
| `onboarded` | true/false | The first-run tour was finished |
| `first_turn` | true/false | A bot has answered at least once |
| `platform` | `browser` | A browser |
| `remote_client` | true/false | Always `false` in a browser; it was true only for the retired desktop client connected to another server |

## Events

| Event | When it is sent | Properties |
| --- | --- | --- |
| `app_first_open` | The first time this app page starts with analytics on | `platform`: `browser` |
| `app_opened` | Each time this app page starts with analytics on | `platform`: `browser` |
| `onboarding_step` | The first run's one screen is shown, where no AI works yet | `step`: `meet`; `replay`: false |
| `connect_ai` | Connecting an AI takes a step in a first-run flow: the first screen, its Connect an AI dialog, the one DmzBot's chat opens, or the one on the clean workspace's line. Never from Settings | `step`: `opened` (the flow asked for an AI, or found one already working), `dialog_opened` (the Connect an AI dialog opened), `chosen` (you picked an AI: its button, its setup or its row), `sign_in_started` (a sign-in to it began), `test_started`, `test_ok`, `test_failed` (the tiny test message through it), `later` (Set up later on the first screen, Skip on a Cloud's welcome); `place`: `meet`, `chat`, `home_line`, `cloud_welcome`; `engine`: engine, when one is named; `ai_ready`: true/false, with `opened`; `reason`: why the test failed, a test failure word, with `test_failed`, and with `opened` when the AI found had failed its last test; `seconds`: how long the test took, with `test_ok` and `test_failed` |
| `app_load` | This app page has its server, its data and its settings, or still waits for one of them half a minute after it started, or shows its error screen. Once per page start | `stage`: `ready`, `slow`, `error`; `seconds`: since the page started, with `ready`; `onboarded`: true/false, the first-run tour was finished, with `ready`; `waiting`: `server`, `data`, `settings`, with `slow` |
| `sign_in_gate` | Never sent from a browser: only the retired desktop app's own page could send it, when its sign-in page opened instead of the app | `reason`: `signed_out`, `session_ended`, `team_left`, `service_trust` |
| `onboarding_completed` | The first run ends in the chat | `reason`: `completed`, or `skipped` (Set up later, or Escape); `at`: `chat` (no screen was shown) or `meet` (it ended on the screen); `replay`: false |
| `setup_import_applied` | You bring in the skills and MCP servers found from other AI tools on the server, in Settings → Import & export | `skills`, `tools`: how many were added. Never their names or where they came from |
| `message_sent` | You send a message | To a bot: `driver`: engine; `queued`: true/false. To a room: `room`: true; `mode`: `chat`, `goal`; `queued`: true/false |
| `call_started` | You start a call with a bot | `driver`: engine; `mode`: `turns`, `live` |
| `group_call_started` | You start a call with a room | `memberCount`: count |
| `room_created` | You create a room | `members`: count; `context`: true/false (it was put in a team) |
| `room_members_changed` | You change who is in a room | `members`, `added`, `removed`: counts |
| `team_imported` | You import a team | `members`: count; `source`: `library`, `file`, `github`, `organization`, `scout`; `mode`: `add`, `project`; `format`: `team`, `package`, `backup` |
| `bot_created` | You create a bot with New bot, or from a ready-made bot in Templates | `source`: `blank` (New bot), `template` (a starting role), `preset`; `template`: starting role, only when `source` is `template` |
| `api_key_saved` | You save a key in Settings → AI → Other services, in the Screen panel, in the model picker, on the X card in Apps, from a bot's request in a chat, or by adding an OpenAI-compatible server | `provider`: key provider; `via`: `settings`, `computer_panel`, `model_picker`, `apps`, `chat_request`; `result`: `ok` (the provider accepted it), `rejected` (the provider refused it), `unverified` (saved, not checked), `error` (not saved) |
| `api_key_removed` | You clear a key of your own in Settings → AI → Other services, the Screen panel, the model picker or the X card in Apps | `provider`: key provider; `via`: `settings`, `computer_panel`, `model_picker`, `apps` |
| `engine_signed_in` | You finish signing in to an engine inside the app | `engine`: `claude`, `codex`, `grok`, `grok_build`, `kimi` (older versions also sent `cursor`); `method`: `code`, `device_code`, `browser` |
| `connector_connect` | A Connect you started in Connected apps ends | `app`: app; `result`: `connected` (the account it added works), `failed` or `expired` (that account failed or expired), `timed_out` (neither within two minutes) |
| `app_snapshot` | Once a day, as described above | The properties in the snapshot table |
| `modelgo_offer` | ModelGo, a provider: its first-run option is shown, or you act on the first-run option or the ModelGo row in Settings → AI → Other services | `action`: `shown` (the first-run option), `get_key` (ModelGo's site opened), `add_key` (Settings: a key was saved there; first run: you opened the ModelGo row to add one), `not_now`, `close`; `place`: `onboarding`, `settings` |
| `announcement` | A card from the project's public announcements file (sponsor offers, product news, tips; [Announcements](https://github.com/XxxPhEnOmxxX/DmzBot/blob/main/docs/announcements.md)) is shown, or you act on it | `id`: the card's own id from that file, the same for everyone who sees the card; `kind`: `sponsor`, `product`, `tip`; `action`: `shown`, `primary` (its main button), `secondary` (its second button), `close` (Not now, the X or Escape) |
| `simple_mode_prompt` | The Simple mode popup, shown once in each browser after an update when nothing else is on screen, is shown, its Simple mode switch is flipped, or it is closed (Done, the X, Escape or a click outside) | `action`: `shown`, `toggled`, `closed`; `mode`: `simple`, `advanced`, the mode it was shown or closed in, or the one a flip turned on |
| `new_look_notice` | The notice that Simple is now the only look, shown once in each browser that was on Advanced mode, when nothing else is on screen, is shown or closed (Done, the X, Escape or a click outside) | `action`: `shown`, `closed` |
| `advanced_back_notice` | The notice that Advanced mode is back, shown once in each browser that was on Advanced mode before Simple became the only look and is put back on it, when nothing else is on screen, is shown or closed (Done, the X, Escape or a click outside) | `action`: `shown`, `closed` |

`api_key_saved` reports `ok` for a key the server checks with its provider before saving it (Boat, Composio,
ElevenLabs, Fish Audio), and for a model provider key whose test passed right after saving. A key nothing checks before
it is used (OpenCode, OpenAI images, an added OpenAI-compatible server, an xAI key from a chat request) reports
`unverified`.
