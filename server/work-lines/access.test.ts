import { expect, it, vi } from "vitest";

import { botOperator, personOperator, type OperatorKey } from "../../shared/bot-operators.ts";
import { createLineAccess, type Asker, type LineAction } from "./access.ts";
import type { Line, LineOrigin } from "./lines.ts";

const ACTIONS: LineAction[] = ["read", "guide", "pause", "resume", "cancel", "take", "return"];
const line = (id: string, origin: LineOrigin, ref: string | null = null): Line => ({ id, bot: "orders", origin, source: "", ref, label: null, createdAt: 1 });
const LINES: Record<string, Line> = Object.fromEntries([line("ana", "person", "p_ana"), line("hall", "room", "hall"), line("item", "item"), line("other", "item"), line("contact", "contact"), line("group", "group")].map((one) => [one.id, one]));

function world() {
  const operators = new Set<OperatorKey>(), recorded: unknown[] = [], record = vi.fn((...said: unknown[]) => { recorded.push(said); });
  const uses: Record<string, "act" | "read"> = { "p_ana ana": "act", "p_ana hall": "act", "p_ana item": "read", "p_ana other": "read" };
  const { reachLine } = createLineAccess({
    line: (id) => LINES[id] ?? null,
    ofThread: (thread) => ({ "t-ana": "ana", "t-hall": "hall", "t-item": "item", "t-contact": "contact", "t-link": "ana" })[thread] ?? null,
    uses: (person, { id }) => uses[`${person} ${id}`] ?? "none",
    isOperator: (_bot, who) => operators.has(who),
    privateTo: (thread, who) => `${thread} ${who}` === "t-op person:p_op" || `${thread} ${who}` === "t-link bot:helper",
    record, log: () => {},
  });
  const may = (who: Asker, id: string) => ACTIONS.filter((action) => reachLine(who, id, action).ok);
  return { operators, recorded, record, reachLine, may };
}
const OP: Asker = { person: "p_op" };

it("gives an operator every line of the bot, each use recorded before it is allowed", () => {
  const { operators, recorded, may, reachLine } = world();
  expect(Object.keys(LINES).flatMap((id) => may(OP, id)), "without the grant").toEqual([]);
  expect(recorded).toEqual([]);
  operators.add(personOperator("p_op"));
  for (const id of Object.keys(LINES)) expect([id, may(OP, id)]).toEqual([id, ACTIONS]);
  recorded.length = 0;
  reachLine(OP, "ana", "read");
  expect(recorded).toEqual([["person:p_op", LINES.ana, "read"]]);
  operators.clear();
  expect(reachLine(OP, "ana", "read"), "taken away, at the next call").toEqual({ ok: false });
});

it("reads nothing across lines when the record cannot be written", () => {
  const { operators, record, reachLine } = world();
  operators.add(personOperator("p_op"));
  record.mockImplementation(() => { throw new Error("disk full"); });
  expect(reachLine(OP, "ana", "read")).toEqual({ ok: false });
});

it("gives a person their own line and their room's, and the items they already read, with nothing recorded", () => {
  const { may, recorded } = world(), ana: Asker = { person: "p_ana" };
  expect(may(ana, "ana")).toEqual(["read", "guide", "pause", "resume", "cancel"]);
  expect(may(ana, "hall")).toEqual(["read", "guide", "pause", "resume", "cancel"]);
  expect(may(ana, "item")).toEqual(["read"]);
  expect([may(ana, "contact"), may(ana, "group"), may({ person: "p_bo" }, "ana"), may(ana, "gone")]).toEqual([[], [], [], []]);
  expect(recorded).toEqual([]);
});

it("keeps a turn to the line of its conversation, whoever it is for", () => {
  const { operators, may } = world();
  expect(may({ thread: "t-item" }, "item")).toEqual(["read", "guide", "pause", "resume", "cancel"]);
  expect([may({ thread: "t-item" }, "other"), may({ thread: "t-none" }, "item"), may({}, "item")], "for nobody").toEqual([[], [], []]);
  expect(may({ thread: "t-ana", person: "p_ana" }, "item"), "what the person reads on the web").toEqual([]);
  operators.add(personOperator("p_op"));
  expect(may({ thread: "t-hall", person: "p_op" }, "ana"), "an operator, where others read the answer").toEqual([]);
  expect(may({ thread: "t-op", person: "p_op" }, "ana"), "in their own conversation").toEqual(["read", "guide", "pause", "resume", "cancel"]);
});

it("lets a connected bot operate from its link's conversation, and never take a line over", () => {
  const { operators, may, recorded } = world();
  operators.add(botOperator("helper"));
  expect(may({ thread: "t-link", bot: "helper" }, "contact")).toEqual(["read", "guide", "pause", "resume", "cancel"]);
  expect(recorded[0]).toEqual(["bot:helper", LINES.contact, "read"]);
  expect([may({ thread: "t-hall", bot: "helper" }, "contact"), may({ thread: "t-link", bot: "stranger" }, "contact")]).toEqual([[], []]);
});

it("gives a connected bot nothing as its own: the conversation of its link is of the line of whoever granted it", () => {
  const { operators, may, recorded } = world(), helper: Asker = { thread: "t-link", bot: "helper" };
  expect(may(helper, "ana")).toEqual([]);
  operators.add(botOperator("helper"));
  expect(may(helper, "ana")).toEqual(["read", "guide", "pause", "resume", "cancel"]);
  expect(recorded[0]).toEqual(["bot:helper", LINES.ana, "read"]);
});

it("shows what was handed on from another line to whoever reads that one too, and to nobody once it is gone", () => {
  const lines: Record<string, Line> = { ...LINES, theirs: { ...line("theirs", "item"), bot: "stock" }, closed: { ...line("closed", "group"), bot: "stock" } };
  const operates = new Set<string>(), recorded: unknown[] = [];
  const sessions: Record<string, (string | null)[]> = { theirs: ["item", null], closed: ["contact"], other: ["gone"] };
  const access = createLineAccess({
    line: (id) => lines[id] ?? null, ofThread: (thread) => ({ "t-closed": "closed" })[thread] ?? null,
    uses: (person, { id }) => (`${person} ${id}` === "p_ana theirs" || `${person} ${id}` === "p_bo theirs" || `${person} ${id}` === "p_bo item" ? "read" : "none"),
    isOperator: (bot, who) => operates.has(`${bot} ${who}`), privateTo: () => false, record: (...said) => { recorded.push(said); },
    roots: (id) => sessions[id] ?? [],
  });
  const seen = (person: string, id: string) => (sessions[id] ?? []).map((rootLine) => access.opens({ person }, lines[id]!, { rootLine }));
  expect([seen("p_ana", "theirs"), seen("p_bo", "theirs")], "who uses only the bot that got it, and who uses both").toEqual([[false, true], [true, true]]);
  expect(access.shows({ person: "p_ana" }, lines.theirs!)).toBe(true);
  operates.add("stock person:p_op");
  expect([access.shows({ person: "p_op" }, lines.closed!), access.reachLine({ person: "p_op" }, "closed", "read"), access.allows({ person: "p_op" }, "closed", "cancel")], "an operator of the bot that got it alone").toEqual([false, { ok: false }, null]);
  expect(recorded).toEqual([]);
  operates.add("orders person:p_op");
  expect([access.shows({ person: "p_op" }, lines.closed!), access.reachLine({ person: "p_op" }, "closed", "read")]).toEqual([true, { ok: true }]);
  expect([access.shows({ person: "p_op" }, lines.other!), seen("p_op", "other")], "where it came from is gone").toEqual([false, [false]]);
  expect(access.allows({ thread: "t-closed" }, "closed", "read"), "the turn that does the work").toBe("own");
});

it("lets who a personal bot is of read what it talks with people from outside, on the web alone, each time on record", () => {
  const recorded: unknown[] = [], record = vi.fn((...said: unknown[]) => { recorded.push(said); }), uses = vi.fn((): "none" | "read" => "none");
  const access = createLineAccess({
    line: (id) => LINES[id] ?? null, ofThread: () => null, uses, isOperator: () => false, privateTo: () => true, record, log: () => {},
    owns: (person, { id }) => person === "p_ana" && (id === "group" || id === "contact"),
  });
  const may = (who: Asker, id: string) => [...ACTIONS, "demand" as const].filter((action) => access.reachLine(who, id, action).ok), ana: Asker = { person: "p_ana" };
  expect([may(ana, "group"), may(ana, "contact"), may(ana, "ana"), may({ person: "p_bo" }, "group")]).toEqual([["read"], ["read"], [], []]);
  expect(recorded).toEqual([["person:p_ana", LINES.group, "read"], ["person:p_ana", LINES.contact, "read"]]);
  expect([access.shows(ana, LINES.group!), access.shows(ana, LINES.ana!), access.operates(ana, "orders")]).toEqual([true, false, false]);
  expect([may({ ...ana, thread: "t-ana" }, "group"), may({ ...ana, bot: "helper" }, "group"), access.shows({ ...ana, thread: "t-ana" }, LINES.group!)], "no turn, of theirs or of a bot").toEqual([[], [], false]);
  uses.mockReturnValue("read");
  recorded.length = 0;
  expect(may(ana, "group"), "also when they would read it anyway").toEqual(["read"]);
  expect(recorded).toHaveLength(1);
  record.mockImplementation(() => { throw new Error("disk full"); });
  expect(may(ana, "group")).toEqual([]);
});
