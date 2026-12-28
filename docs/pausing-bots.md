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

## Pausing one line of work

With `features.singleLine` on (it is off by default), an operator of a bot can hold a single line of its work, such as one
order or one person, while the bot goes on with everything else. A person can pause, resume and cancel their own line, and
only an operator can take one over:

- **Pause**: no new turn starts in that line, and a turn already running ends by itself. What arrives waits, and goes on
  after **Resume**.
- **Take over**: the running turn stops and the operator answers in place of the bot. What the bot had handed to a teammate or
  a room goes on; the answer waits, and the bot picks the request up with it once the line is given back.
- **Cancel**: stops the running turn and what was handed on, and closes the sessions of a line of a process. It is never part of taking over.

A pause and a take-over last through a restart. A line goes back to the bot by itself when whoever took it stops being an
operator. In a room, the bot is paused as a member of it, and a room's line cannot be taken over. Pausing the bot still
holds all of its lines.

A session of a line that comes from outside (a contact, a group or an item of a process) ends by itself, as done, after
168 hours with nothing happening in it. A channel's link to a bot may set another time, from 1 to 8,760 hours, or never.
A paused or taken-over line keeps its session open for as long as it is held, and the time starts again when it is
resumed or given back. What arrives after a session ended opens another one of the same line. A person's own conversation
and a room's never end this way.

## Who can pause

Whoever has `server.manage` pauses a bot or every bot; a group, whoever manages it. Each pause and resume is recorded in the admin activity log
(`bot.pause`, `bot.resume`, `unit.pause`, `unit.resume`, `all.pause`, `all.resume`).

What an operator does to a line that is not theirs is in the audit log, with who did it.

## API

- `GET /api/paused`: `{ bots, units, heldBots }`, what is paused and every bot that is held because of it;
  `all: true` is there while every bot is paused.
- `POST /api/paused` with `{ "kind": "bot", "id": "<bot id>", "paused": true | false }`:
  answers with the new state and `stopped`, how many conversations it stopped.
- `POST /api/paused` with `{ "kind": "all", "paused": true | false }` pauses or resumes every bot, with the same answer.
- `POST /api/turns/stop` with `{ "all": true }` or `{ "botIds": [...] }` stops the work those bots are doing now and
  pauses nothing; it answers `{ botIds, stopped }`.

- `POST /api/bots/<id>/lines/<line>/actions` with `{ "action": "pause" | "resume" | "take" | "return" | "cancel" }`, for an
  operator of the bot, or for the person whose line it is (not `take` or `return`); `404` for anyone else, and for everyone while `features.singleLine` is off.
- `GET` and `PUT /api/org/units/<id>/pause` (`{ "paused": true | false }`), for whoever manages the group.

All of the `/api/paused` and `/api/turns/stop` requests need `server.manage`. From a terminal inside the server container: `dmzbot bots pause | resume (BOT… | --team NAME | --all) --as EMAIL` and
`dmzbot stop --all --as EMAIL` ([the command line](headless-cli.md)); the person must hold `server.manage`.
