# Pausing a bot, a group or every bot

**Pause bot** (a bot's menu in the sidebar, under More) and **Pause** on a group (the Groups page) stop
everything that bot or group is doing and keep it from starting anything new, until you choose **Resume**.
It is the one switch for "stop all effort for now", for example to save what is left of a plan's usage.

**Pause every bot** (any bot's menu, under More) does the same for all bots at once, the ones made later included,
until **Resume every bot**.

## What pausing does

Right away, for every bot it pauses:

- every conversation that is working stops, as Stop does, including the work it handed to other bots and its turn in a room;
- a routine run in progress is cancelled.

Until it is resumed, a paused bot takes no new work:

- a message to it is refused with a line saying it is paused and how to resume it;
- its routines don't run: each run that comes due is let go quietly, with the same line in its run log,
  so nothing lands under To review; the routine's card says its bot is paused. A run started by hand fails with the line;
- an event that reaches one of its webhooks is refused with `409` and code `bot_held`, and nothing is kept: the sender
  has to send it again after the resume. A webhook that only posts the text to the chat, which starts no turn, still
  takes it, and the person's own **Run now** test still runs;
- what an event channel has for it waits, sealed, and goes out once it is resumed, as it does for a group. After the
  wait the channel allows, its author is told;
- another bot that tries to hand it work is told it is paused, and not to route around it;
- in a room it is skipped, and the room goes on with its other members;
- the bot API and the headless CLI get `409` with code `bot_held`.

Its conversations, memory, settings and routines are all kept: **Resume** picks up where it left off. A paused bot
shows **Paused** under its name in the sidebar.

A bot is paused by itself, or with its group or a group above it. One paused with its group is resumed on the Groups
page; a bot moved into a paused group is paused with it. While every bot is paused, each one says so; resuming every
bot leaves a bot or group that was paused by itself paused.

## Who can pause

The owner of the server, or an admin on a Team Cloud; a group, also whoever manages it. Each pause and resume is recorded in the admin activity log
(`bot.pause`, `bot.resume`, `unit.pause`, `unit.resume`, `all.pause`, `all.resume`).

This is separate from the Starter plan keeping only some bots awake: a bot can be paused for either reason, and is
resumed for each in its own place.

## API

- `GET /api/paused`: `{ bots, units, heldBots }`, what is paused and every bot that is held because of it;
  `all: true` is there while every bot is paused.
- `POST /api/paused` with `{ "kind": "bot", "id": "<bot id>", "paused": true | false }`:
  answers with the new state and `stopped`, how many conversations it stopped.
- `POST /api/paused` with `{ "kind": "all", "paused": true | false }` pauses or resumes every bot, with the same answer.
- `POST /api/turns/stop` with `{ "all": true }` or `{ "botIds": [...] }` stops the work those bots are doing now and
  pauses nothing; it answers `{ botIds, stopped }`.

- `GET` and `PUT /api/org/units/<id>/pause` (`{ "paused": true | false }`), for whoever manages the group.

All of the `/api/paused` and `/api/turns/stop` requests are admin requests. From a terminal inside the server container: `dmzbot bots pause | resume (BOT… | --team NAME | --all) --as EMAIL` and
`dmzbot stop --all --as EMAIL` ([the command line](headless-cli.md)); the person must hold `server.manage`.
