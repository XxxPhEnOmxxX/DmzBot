# A teammate's consult or notice on the light model

ADR 0018 (2026-12-21-14). Off everywhere by default. It is turned on from
two screens, both in Advanced mode only (2026-12-21-22), or through the API.
Use the isolated fixture and its fake Claude CLI, never a real install or model.

## Automated checks

```sh
pnpm exec vitest run server/light-peer-turns.e2e.test.ts server/quick-model-fallback.test.ts
pnpm exec vitest run server/host/light-route.test.ts server/host/consult-thread.test.ts server/host/light-peer-turns.test.ts server/host/light-model-refusals.test.ts
pnpm exec vitest run evals/quality/world.test.ts -t "light model"
pnpm exec vitest run src/components/LightModelSetting.dom.test.ts src/components/bot-settings/LightPeerTurnsSetting.dom.test.ts
```

The first file starts `launchVerificationServer` with a scripted room plan and
reads the tasks and transcripts back through the API.

## Turning it on

On the screens:

1. **Settings → AI**, an account's **Manage**: **Light model**, one per signed-in
   account. The page needs `providers.manage`. When the account refused the
   model, the row says so and **Try again** saves it again.
2. The bot's settings, **Model**: **Teammates' questions and notices on the
   light model**, for who may edit the bot. It can't be turned on while the
   bot's account has no light model.

Through the API:

Both requests go with an owner session, as `api()` of the fixture sends them
([README](README.md)):

1. `PATCH /api/instances/claude` with `{"lightModel": "<model id>"}`: needs
   `providers.manage`, and a model of that engine's own list (400 otherwise).
   `null` turns it off. Saving it again also clears a kept refusal.
2. `PATCH /api/bots/<id>` with `{"lightPeerTurns": true}`, on the bot that
   *receives* the consult.

`GET /api/instances` shows `lightModel`, and `lightModelRefused: true` while a
refusal is kept. A person without `providers.manage` gets only `lightModel`.

## What to see

| Do | See |
| --- | --- |
| Another bot calls `coordinate_bots` with `consult: true` | A conversation of the receiver with `openedBy.kind: "consult"` and the light model in `modelSelection`; the receipt says `runs on <model>` |
| It consults again, or sends `reply: "none"` | The same conversation |
| It sends `model_tier: "default"`, or work | The work conversation, on the bot's own model |
| `lightModel` changes | The consult conversation closes; the next consult opens another |
| The light model is refused, or at its own limit | One answer, on the bot's own model, and one line saying so; the conversation closes; the next consult goes to the work conversation |
| That limit comes after the turn already answered or used a tool | The turn is not repeated; the next consult goes to the work conversation |

To play the last two, point `FAKE_CLAUDE_MODEL_PLAYS` in the fixture's Claude
instance at a JSON file, read at each turn: `{"<model id>": "refused"}`, or a
`rate_limit_info` with `"rateLimitType": "seven_day_opus"` (add `"said"` for
text before the limit). The server log has one line per fall back,
`light model <id> refused|held on <instance>: <thread> runs on <model>`.
