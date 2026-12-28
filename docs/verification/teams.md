# Groups on the Studio, team computers and the General instructions

A group is who answers for a set of bots: its people, its coordinator and its context. A bot in a group reads that
context, and any other bot reads the server's General instructions. Who may reach whom across groups is set on the
Groups page. The Studio, the first page, draws the organisation as a tree: its groups, the bots in each, and beside
them the bots in no group. Group chats are conversations, and Templates is the catalog that creates new teams and bots.

Run the isolated checks:

```sh
pnpm exec vitest run server/general-context.test.ts server/store.test.ts src/lib/team-map.test.ts --maxWorkers=2
DMZ_UI_E2E=1 pnpm exec vitest run scripts/testing/team-lifecycle-ui.e2e.test.ts scripts/testing/team-template-ui.e2e.test.ts --maxWorkers=1
DMZ_UI_E2E=1 pnpm exec vitest run scripts/testing/team-canvas-ui.e2e.test.ts --maxWorkers=1
DMZ_UI_E2E=1 pnpm exec vitest run scripts/testing/team-computers-ui.e2e.test.ts --maxWorkers=1
pnpm exec vitest run scripts/testing/team-computers-fixture.test.ts
pnpm exec vitest run server/index-3.test.ts -t "creates team computers|shares one team computer" --maxWorkers=1
```

The lifecycle renderer check confirms that the sidebar lists the bots together,
with no team headings, and that the room deletion and confirmation dialogs focus
Cancel and return it. The template check covers the new group an import makes.

The Studio check (`team-canvas-ui`) uses `control-dmz ui launch` as an isolated full app. It
makes groups with the owner as responsible, puts bots in them with different model
defaults, names coordinators, and holds a real conversation with the fake engine.
A bot's settings and model open from its menu, over the map. Letting a bot go on
another group shows what the move changes before it is applied: cancelling writes
nothing, **Undo** puts it back, and the bot's identity, conversation and model default
stay. The same move is made from the menu, without the mouse. Let go on the company,
a bot leaves its group. The General instructions stay as they were.
**Move down** changes only the order drawn, never membership, and survives reload.
Panning, zooming and **See everything** are checked against the rendered layout.
The computer controls explain provider charges and cannot create a machine while
this credential-free fixture is disconnected. Opening and cancelling them leaves
the server's computer inventory unchanged.

The focused `server/index-3.test.ts` cases run the real server against a local
HTTP Boat stand-in, with a disposable fake token and no paid account or container
engine. They verify explicit cost acknowledgement, invalid/foreign-origin
request denial, read-only inventory, durable failed-create records, same-id
retry without a second machine, concurrent provisioning rejection, and busy-team
assignment rejection. Assignment consent and the resulting registry file are
checked; this is not a full server-restart assertion. Opening a shared desktop
requires taking human control first.

A second case confirms that Auto bots' direct and room turns receive the same
Boat ID, while an explicit Off bot receives no computer. The real shared-resource
lock rejects overlapping work and lifecycle changes; human control is shared
across the group's bots, while a bot's control capability cannot impersonate
another bot and is revoked after its turn. Removing the simulated provider
machine causes a clear failure, never an automatic paid replacement. These
checks prove server routing and ownership, not actual Boat provisioning or
remote desktop operation.

The separate `team-computers-ui` test uses a real DMZ server and renderer with
an owned loopback HTTP Boat provider. It creates a named machine through **Desktops →
New cloud desktop**, in the look of activity, verifies opening the shelf never provisions a machine, cancels
and confirms a pointer drop on the company, explicitly unassigns before moving to another team,
and preserves bot settings and the computer registry across a browser reload.
It also checks an Auto bot's **Computer** panel names the shared team machine
without offering a second private computer, then takes/releases human control,
sleeps the machine, and retries a simulated rate-limit error using the same
durable resource ID. No provider deletion is made. Evidence and a screenshot
are retained beside the fixture log as `*.team-computers.json` and
`*.team-computers.png`. Accessible clicks and confirmation keys are real browser
input; pointer events and native-select change events are injected in this test.

For a separately driven computer-use preview, run:

```sh
node --experimental-strip-types scripts/testing/team-computers-preview.ts
```

The printed `previewUrl` is disposable. `boatFixtureApi` exposes a fixture-only
`GET /__fixture` receipt of provider calls; `POST /__fixture` with
`{"refuseCreate":true}` enables the simulated 429 response, and false clears it.
The launch hook accepts only a literal `http://127.0.0.1:PORT` and installs a
fixed fake token. It cannot inherit a real Boat token or use a remote provider.
Ctrl-C stops the owned renderer/server and local provider. Guest bootstrap
commands are acknowledged by the stand-in but never execute.

On 2026-09-13, a separate native computer-use pass against this preview created
a named computer, used its desktop hold/release controls, and dragged its shelf
handle onto General. The real pointer drag opened the correct assignment
confirmation with **Cancel** focused; this verified the shelf's native pointer
capture after replacing HTML drag-and-drop. The confirmation clearly explains
shared files/accounts and that only one bot can use the desktop at a time.
This native pass does not prove physical touch input, a paid provider's
provisioning behavior, or a live remote desktop stream.

The test retains its before/after receipts and dark/light screenshots beside
the fixture log as `*.team-canvas.json` and `*.team-canvas-*.png`. Its injected
pointer events exercise renderer gesture handlers against the isolated API;
they do not prove native pointer capture or physical mouse/touch behavior.
Native input and narrow-window appearance need separate fixture browser
verification. Never use a running production server for those checks.

Both fixtures own their fake engine, temporary home and data directory. Cleanup
stops only their own child processes. Never run these requests against the live
app or copy live data into a fixture.
