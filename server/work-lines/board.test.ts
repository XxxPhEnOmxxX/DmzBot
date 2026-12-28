import { expect, it } from "vitest";

import type { BlockedBy, SessionStatus } from "../../shared/work-lines.ts";
import type { Asker } from "./access.ts";
import { BOARD_BYTES, createBoard, named, shortId, stateNow } from "./board.ts";
import type { LineOrigin } from "./lines.ts";
import { testLines } from "./testing/test-lines.ts";

function world() {
  const registry = testLines().registry()!, waiting = new Set<string>(), held = new Map<string, "paused" | "taken">(), operators = new Set<string>();
  const open = (thread: string, origin: LineOrigin, ref: string | null, stands?: [SessionStatus, BlockedBy | null], label?: string) => {
    const { id } = registry.startSession({ bot: "b", origin, source: "", ref, ...(label ? { label } : {}) }, thread);
    if (stands) registry.stateFacts(thread, { status: stands[0], blocked: stands[1] });
    registry.stateWords(thread, { goal: "SECRET goal", done: ["SECRET done"], pending: ["SECRET open"] });
    return id;
  };
  const own = (who: Asker) => (who.thread ? registry.lineOfThread(who.thread)?.id ?? null : null);
  const { boardFor } = createBoard({
    linesOf: registry.linesOf, sessionsOf: ({ id }) => registry.sessionsOf(id), stateOf: (_line, thread) => stateNow(registry.stateOf(thread), waiting.has(thread)),
    shows: (who, line) => own(who) === line.id || (who.person !== undefined && operators.has(who.person)), heldNow: ({ id }) => held.get(id) ?? null,
    ownLine: (_bot, thread) => registry.lineOfThread(thread)?.id ?? null, mainOf: ({ ref }) => (ref === "p_ana" ? "t-main" : null),
  });
  return { registry, open, waiting, held, operators, board: (who: Asker) => boardFor("b", who), boardWith: (who: Asker, beside: { skip: ReadonlySet<string>; max: number }) => boardFor("b", who, beside) };
}
const ANA: Asker = { person: "p_ana", thread: "t-main" };

it("is empty with nothing under way, and never counts the conversation that asks nor the main one", () => {
  const { open, board, registry } = world();
  open("t-main", "person", "p_ana", ["working", null]);
  open("t-side", "person", "p_ana", ["waiting", null]);
  open("t-new", "person", "p_ana");
  expect(board(ANA)).toBe("");
  expect(board({ ...ANA, thread: "t-side" }), "the main one works, and it is asked from another").toBe("");
  registry.stateFacts("t-side", { status: "working", blocked: null });
  expect(board(ANA)).toMatch(/\n- [\w-]{8} person: working, since \d{4}-\d\d-\d\dT\d\d:\d\dZ\n/);
  registry.endSession("t-side", "done");
  expect(board(ANA)).toBe("");
});

it("tells work that waits its turn, what stops it and who holds it, and nothing of what it is about", () => {
  const { open, board, operators, waiting, held } = world();
  operators.add("p_ana");
  open("t-main", "person", "p_ana");
  waiting.add("t-q");
  open("t-q", "item", null, undefined, 'Or"der\n[x]');
  for (const [thread, blocked] of [["t-1", "question"], ["t-2", "approval"], ["t-3", "limit"], ["t-4", "failure"]] as const) open(thread, "contact", null, ["waiting", blocked]);
  const paused = open("t-p", "group", null, ["waiting", null]), taken = open("t-k", "contact", null, ["waiting", "question"]);
  open("t-idle", "item", null, ["waiting", null], "idle");
  held.set(paused, "paused").set(taken, "taken");
  const said = board(ANA);
  for (const words of [/item "Or'der .*": waits its turn/, /contact: waits for an answer/, /waits for an approval/, /stopped by a limit/, /: failed/, /group: paused,/, /contact: an operator answers in it, waits for an answer/]) expect(said).toMatch(words);
  expect(said).not.toMatch(/SECRET|idle/);
  expect(said.split("\n- ")).toHaveLength(8);
});

it("says work waits its turn beside another session of the line that stopped later", () => {
  const { open, board, waiting, registry } = world();
  open("t-main", "person", "p_ana");
  open("t-first", "person", "p_ana", ["waiting", null]);
  waiting.add("t-first");
  open("t-later", "person", "p_ana", ["waiting", "question"]);
  registry.stateFacts("t-later", { status: "waiting", blocked: "question" });
  expect(board(ANA)).toMatch(/ person: waits its turn, waits for an answer, since/);
});

it("shows who operates the bot every line, and anyone else their own", () => {
  const { open, board, operators } = world();
  open("t-main", "person", "p_ana");
  open("t-side", "person", "p_ana", ["working", null]);
  const other = open("t-item", "item", null, ["working", null]);
  expect(board(ANA)).not.toContain(shortId(other));
  operators.add("p_ana");
  expect(board(ANA)).toContain(shortId(other));
});

it("keeps to twenty lines and its bytes, and says how many it left out", () => {
  const { open, board, operators } = world();
  operators.add("p_ana");
  open("t-main", "person", "p_ana");
  for (let i = 0; i < 25; i++) open(`t-${i}`, "item", null, ["working", null]);
  const short = board(ANA), shown = short.split("\n- ").length - 1;
  expect(shown).toBeLessThanOrEqual(20);
  expect(short).toContain(`\n${25 - shown} more: lines lists them.`);
  for (let i = 0; i < 25; i++) open(`t-long-${i}`, "item", null, ["waiting", "approval"], "é".repeat(60));
  expect(Buffer.byteLength(board(ANA))).toBeLessThanOrEqual(BOARD_BYTES);
});

it("finds a line by its id or its short form, and none when several fit", () => {
  const all = ["aaaaaaaa-1", "aaaaaaaa-2", "bbbbbbbb-1"], of = (asked: string) => named(all, (one) => one, asked);
  expect([of("aaaaaaaa-1"), of("bbbbbbbb"), of("aaaaaaaa"), of("bbbb"), of("")]).toEqual(["aaaaaaaa-1", "bbbbbbbb-1", null, null, null]);
});

it("leaves out the sessions a demand already stands for, but not a line that is held, and keeps to the lines left", () => {
  const { registry, open, held, operators, boardWith } = world();
  operators.add("p_ana");
  open("t-main", "person", "p_ana");
  open("t-1", "item", null, ["working", null], "one");
  const paused = open("t-2", "item", null, ["waiting", null], "two");
  for (let n = 0; n < 5; n++) open(`t-x${n}`, "contact", null, ["waiting", "question"]);
  held.set(paused, "paused");
  const said = boardWith(ANA, { skip: new Set(["t-1", "t-2"]), max: 3 });
  expect(said).not.toContain('"one"');
  expect(boardWith(ANA, { skip: new Set(["t-1", "t-2"]), max: 9 })).toContain('"two": paused');
  expect(said.match(/^- /gm)).toHaveLength(3);
  expect(said).toContain("\n3 more: lines lists them.");
  expect(boardWith(ANA, { skip: new Set(), max: 0 })).toContain("\n7 more: lines lists them.");
  expect(registry.linesOf("b")).toHaveLength(8);
});
