# Studio

The organisation as a tree on a map, and the app's first page (change 2026-12-27-86). What the server hands it is in
`server/routes/studio.ts`; groups, moving bots and team computers on it are in [teams.md](teams.md).

## Checks

```sh
pnpm exec vitest run src/lib/studio src/components/studio src/App.studio.dom.test.ts src/state/studio-home.dom.test.ts --maxWorkers=2
DMZ_UI_E2E=1 pnpm exec vitest run scripts/testing/studio-ui.e2e.test.ts --maxWorkers=1
DMZ_UI_E2E=1 pnpm exec vitest run scripts/testing/studio-config-ui.e2e.test.ts --maxWorkers=1
DMZ_UI_E2E=1 pnpm exec vitest run scripts/testing/studio-people-ui.e2e.test.ts --maxWorkers=1
DMZ_UI_E2E=1 pnpm exec vitest run scripts/testing/studio-channels-ui.e2e.test.ts --maxWorkers=1
DMZ_UI_E2E=1 pnpm exec vitest run scripts/testing/team-canvas-ui.e2e.test.ts scripts/testing/team-map-everyone-ui.e2e.test.ts scripts/testing/team-map-computers-ui.e2e.test.ts --maxWorkers=1
```

`studio-ui` runs the real app over the fake engine with the browser's own mouse and keys: the app opens on the map with
no conversation; one click on a bot opens its chat beside the map; one message goes to three selected bots and the
summary fills in as each answers; dragging a bot to another unit writes nothing until **Apply**, and **Undo** puts it
back; at 390px the list by team comes first, the map is one tap away, and the chat goes back to where it was opened. A group being put
together says so at 1440, 1024 and 390px, in both skins and right to left: it is activated after who starts to work was
shown, **Undo** puts it back, and what it lacks leads to where it is chosen.

`studio-config-ui` configures a bot on the map, with two accounts: the bot's name in its chat opens its card and leaves
the conversation where it was; where both do not fit the map comes over the chat, and **Back to chat** returns the
draft; F2 opens the card from the keyboard; a skill is imported by address and turned on after it is read; each origin
of a skill offers its own actions; someone who edits the bot but does not manage connections turns a tool off and can
not turn it back on; and the Tools, Folders and Skills nodes at 390px.

`studio-channels-ui` runs the app over a real server with a simulated messenger: a channel is connected and a bot linked,
a contact writes, someone takes the line, answers through the channel and gives it back, down to the pane at 390px.

`src/components/studio/config-parity.dom.test.ts` holds what the card and the nodes offer of each line of the matrix of a bot's configuration
(`src/testing/bot-config-matrix.ts`), or says why no screen test walks it, and what stays in Settings → Groups.

`DMZ_STUDIO_SHOTS=<folder>` keeps a screenshot of each step.

`studio-people-ui` runs the app over a real server with two simulated messengers and a loopback mail server: from a group's
node, whoever answers for it is created with both channels, and a second person with the keyboard alone; before they accept
they are under **Other people** by their address; after, they are in the group, and in Advanced mode the channels are under
them. The window is checked in Midnight and right to left, and the list at 360px. It then opens a person's node: as who
administers, by pointer and Enter; on a phone, coming back to the same scroll; and as the person, on their own (2026-12-27-90).

`src/components/studio/parity.dom.test.ts` has a case for each thing the old team map did. `src/lib/studio/scale.test.ts`
holds the ceiling of nodes on the page for 30, 300 and 1,200 nodes, in every look.

The real proof, with Telegram and WhatsApp and e-mail that arrives, is run with the user present: the steps are in
[the script of 2026-12-27-90](../contexts/identidade-e-acesso/plans/2026-12-30-prova-real-das-pessoas-e-seus-canais.md).

## By eye

`pnpm dev`, then `/studio-preview.html`, with made-up organisations: `?size=30|300|1200`, `&skin=midnight|daylight`,
`&lang=pt-br`, `&mode=simple|advanced`, `&look=structure|resources|links|activity`, `&dir=rtl`, `&long=1`, `&scale=0.6`,
`&open=b0:routines,b1:card`, `&as=owner|editor|viewer|manager`, `&fails=links` (that node does not draw).
Check both skins, Simple and Advanced, 1440 × 900, 1024 and 390px, the keyboard alone and reduced motion.

Dragging and zooming fast, no line may blink or jump, and one that only crosses the screen, between two nodes far from
it, stays drawn.

## Frames

Targets, on a machine with nothing else running and no graphics card: 50 frames a second with 300 nodes and 45 with
1,200 while moving; a branch opens in 200ms with 300.

```sh
NODE_OPTIONS=--max-old-space-size=6144 DMZ_CDP_CHROME=<chrome> node scripts/testing/studio-frames.measure.ts
```

It builds the preview, opens a bot's card 21 times with 300 nodes (the page reloaded each time, so every one is cold),
then moves the map with none and with ten cards open. It asserts nothing and is no part of the tests; as root, add
`DMZ_BROWSER_SANDBOX=0`. It runs on Linux only. A card opens in 200ms or less with 300 nodes, and ten open move at 50
frames a second or more. Read the load it prints, and the cards it says are on screen: a camera over an empty part of the
map gives frames a second that say nothing. To compare two builds, run them alternately.
A card comes in two stages and the script does not tell them apart: its opening time falls between the first stage and
the whole card (mark the frame where the card is `aria-busy` to separate them), and it measures no reopening.

Measure a production build of the preview, not `pnpm dev`. Move the map along a fixed path, a set number of frames:
one that lasts a set time goes further when it is faster, and compares two different parts of the map. When the machine
is busy, frames a second say little; the CPU of all of Chrome's processes per frame repeats within a few milliseconds.

2026-12-28, on a VM with a load of 38 to 48 over 16 cores, everything open, structure, CPU per frame while moving:
49ms with 30 nodes, 45ms with 300, 48ms with 1,200. **Pending:** the frames a second of the targets, on a free machine.
At that load they were 46 with 300 and 41 with 1,200.

2026-12-30, nodes that open in place, 300 nodes, 16 cores, no graphics card, Chrome 153 headless, load 3 to 7: a card
opened in 498ms at the median and 905ms at worst; ten open in one sector moved at 38 to 41 frames a second at 1440 × 900
and 35 to 41 at 3840 × 2160, none open at 48 to 52. **Below both targets.** Less load did not help. The card draws twice
an opening now instead of five times, which brought the median near 420ms, within the noise. The window the card replaces
opened in 60 to 138ms on the same machine. Not measured: a graphics card, a real screen, touch.

Not covered: touch on a real device, other browsers, a real screen reader.

2026-12-30, the card in two stages, same machine, load 5 to 26: its top showed in 194ms at the median on a cold opening
and the whole card in 410ms (212 to 262ms reopened or a second bot); ten open in one sector moved at 52 to 58 frames a
second at 1440 × 900, and ten spread apart at 48. The top meets the opening target; the whole card does not.

