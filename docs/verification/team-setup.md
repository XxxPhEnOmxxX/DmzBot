# Team setup and bot deletion by DmzBot or a group coordinator

Use an isolated fixture, never the live app or workspace. The deterministic
integration recipe starts its own temporary server and installs only the
repository's fake Claude and fake Codex engines:

```sh
pnpm exec vitest run server/team-setup.e2e.test.ts
pnpm exec vitest run server/bot-deletion-write-failure.e2e.test.ts
pnpm exec vitest run server/team-setup-requests.test.ts server/store.test.ts
pnpm exec vitest run server/thread-model.test.ts
pnpm typecheck
pnpm lint
```

The integration test retains a `.team-setup.json` evidence file beside its
printed server log, then removes its fixture data. It uses a real active-turn
capability to call the internal tools, not the owner bot-settings API. Model
planning is simulated in this deterministic test; provider authentication and
real-world task quality are not proven by fake engines.

## Sample requests

With Clive as the person's DmzBot or a group's coordinator, ask:

> Set up Mira for research, Patch for engineering, and Quill for growth.
> Give each a concise specialist role and standing instructions. Use suitable
> models from the connected engines, including different providers where
> available.

Clive discovers exact engines/models and the bots it may change with
`list_team_setup`, then calls `propose_team_setup` once, with one operation per
bot. The plan creates and changes bots only: making groups and moving bots
between them is `group_setup` or the Groups page.

The plan applies at once at every approval level, Ask included: the
conversation gets a settled notice with the result and an Undo, and nothing
asks Clive to continue. Undo restores the changed fields (not a working folder
chosen at creation) and deletes the bots the setup created; it is refused once a
bot it touched changed or a new one was used.

A review card (**Apply setup** / **Cancel**) waits for the person instead when
the conversation read outside content, or when the plan changes a bot that
someone who sees Clive cannot see. A coordinator also gets the card for a bot
of its branch that is shown to other people than itself. A person's DmzBot
manages every bot it reaches. A coordinator manages the bots of its group and
the groups below it, and creates only in its own group.

Then try:

> Change Patch's default model to a suitable model from
> the other connected provider. Keep existing conversations and permissions.

The bot default changes. A thread that chose its own model keeps it; one that
never chose follows the new default. Threads keep their approval level and
allowlists, except that a thread following the default goes back to Ask when its
level does not carry over to the new engine. A provider incompatible with the
bot's own permission level cancels the entire proposal.

A new specialist gets the group's approval level, else the one in the saved New
bot defaults or the workspace default. It gets the same connected apps as Clive
when both have the same owner and audience, and none otherwise.

A plan cannot make a bot lead others: a group's coordinator is chosen with
`set_coordinator` in `group_setup` or on the Groups page, and the plan is refused
saying so.

For deletion, ask separately:

> Delete Patch.

`propose_bot_deletion` follows the same rule: the deletion applies at once, with
a settled notice and no Undo, unless one of the conditions above holds, and then
a separate destructive card names the exact bot. An unattended turn cannot
delete a bot. Lifecycle guards reject active work. Before removing the bot, the
server discovers and deletes its exact managed Boat, VPS container, and per-bot
Local VM (including that VM's private workspace). Shared team computers are left
alone. A provider outage, unresolved ownership, unmanaged name collision, or
unconfirmed provider deletion keeps the bot so deletion can be retried. Bot
conversations, memory, instructions and skills are then removed; generated
project files remain. A bot cannot delete itself, and DmzBot is never deleted.

## Assertions and failure boundaries

The integration scenario checks, at Ask, unknown models, a spoofed caller,
coalescing of two operations on one bot, immediate apply with no continuation,
a changed default model that the bot's untouched thread follows, Undo refused
after a later change, immediate deletion, a specialist Clive picks on its own
(added at once, removed by Undo), and the same from a group conversation.

Domain and Store tests cover the cards: denial, approval, duplicate decisions,
a card closed by Stop (it neither applies nor resurrects), injected permission
fields, hidden and unauthorized targets, busy, deleted or stale targets and
source conversations, model incompatibility, failed writes, receipt replay, and
reload preservation of legacy task settings. Only a person allowed to manage
bots and change bots' trust can approve a card; approval is refused while a
target bot is working.

All bot changes and the result receipt use one atomic `bots.json` write before
publishing bot mutations: if it fails, no bot or model change is applied.
Bot-record removal similarly saves its receipt before deleting bot data, but
external computers cannot join that file transaction. With several independent
providers, one owned computer can be removed before a later provider fails; the
bot stays, the completed cleanup is not rolled back, and a retry safely
rediscovers and removes what remains. The deletion write-failure fixture has no
owned external computer: it obstructs the exact temporary `bots.json`
destination, exercises the real DELETE lifecycle, and checks that the complete
bot, conversations, routines, webhooks and solo/shared calendar calls are
unchanged in memory and on disk. It restores that fixture file and retries
successfully; unrelated call guests remain. No production fault hook is used.
Later cleanup failure is reported distinctly from a failed/unapplied setup.

## Recorded app and real-model checks — 2026-09-13

A dated record: at that time every setup waited for a review card, which today
appears only in the cases above.

The real renderer was driven through `control:dmz ui` in an isolated fixture:
Clive's pending card displayed the exact Research/Mira setup and scope grant;
Cancel received initial focus, Apply setup was the sole positive action, and
no Always allow option appeared. Clicking Apply setup created Mira, cleared
the pending composer, showed Team setup applied, and rendered one automatic
continuation. Screenshot and retained log were saved by the verification run.
This checks the shared React review UI, not native desktop packaging.

A separate isolated run with each of **real Codex gpt-5.6-luna** and
**gpt-5.6-sol** received an ordinary-language request (no tool instructions).
Each called `list_team_setup` and
`propose_team_setup` once, proposed exactly Mira/Research, Patch/Engineering and
Quill/Growth using a connected model, then reported success after one approval
without asking again. These are two dated model-following samples, not a guarantee
of every provider or task. The temporary authentication copy and fixture data
were removed after the run; only bounded result evidence was retained.

The combined main-based integration was repeated with real Luna after the
registry/import fixes: exactly one review created all three requested bots with
the selected model and Chief grants, then the Chief continued. Evidence:
`/tmp/dmz-live-team-0913.MwRY2k/setup-gpt-5.6-luna-1789255036346/result.json`.
