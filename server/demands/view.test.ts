// Who reads what of a demand (2026-12-27-81, P10): all of it, only where it stands, or nothing.
import { describe, expect, it } from "vitest";

import { ADMIN, ANA, BOB, boardWorld, HEAD, MEMBER, NOBODY, OPERATOR, ORG } from "./testing/board-world.ts";

const PEOPLE = { ana: ANA, bob: BOB, operator: OPERATOR, member: MEMBER, head: HEAD, admin: ADMIN, org: ORG, nobody: NOBODY };
type Name = keyof typeof PEOPLE;
const table = (read: (person: string) => unknown) => Object.fromEntries(Object.entries(PEOPLE).map(([name, key]) => [name, read(key)])) as Record<Name, unknown>;

describe("what each reader is given of one demand", () => {
  it.each([
    ["Ana's own", "ana", { ana: "all", bob: "outline", operator: "all", member: "outline", head: "outline", admin: "outline", org: "outline", nobody: null }],
    ["an item, open to who uses the bot", "item", { ana: "all", bob: "all", operator: "all", member: "outline", head: "outline", admin: "outline", org: "outline", nobody: null }],
    ["a contact's, for an operator alone", "contact", { ana: "outline", bob: "outline", operator: "all", member: "outline", head: "outline", admin: "outline", org: "outline", nobody: null }],
    ["one of a personal bot", "own", { ana: "all", bob: null, operator: null, member: null, head: null, admin: null, org: null, nobody: null }],
    ["one that a group has to assign", null, { ana: null, bob: null, operator: null, member: "outline", head: "outline", admin: null, org: "outline", nobody: null }],
  ] as const)("%s", (_what, at, expected) => {
    const { view, add } = boardWorld(), demand = add(at);
    expect(table((key) => view.seen({ person: key }, demand))).toEqual(expected);
  });

  it("gives who asked a group for something their own words, and nobody a demand of a bot that is gone", () => {
    const { view, add } = boardWorld();
    expect(view.seen({ person: BOB }, add(null, { requester: { kind: "person", ref: BOB } }))).toBe("all");
    expect(view.seen({ person: ANA }, { ...add("ana"), owner: "gone" })).toBeNull();
  });

  it("names whoever owes the step to themselves, and does not open a contact's words to them for it", () => {
    const { view, add } = boardWorld(), demand = add("contact", { owes: "person", person: ANA, status: "waiting", reason: "question" });
    expect(view.open({ person: ANA }, demand.id)).toMatchObject({ view: "outline", yours: true });
    expect(view.open({ person: BOB }, demand.id)).not.toHaveProperty("yours");
  });

  it("gives a turn what is of its own line, and of no other bot in the same conversation", () => {
    const { view, add, registry, lines } = boardWorld();
    registry.openSession(lines.ana, "t-ana");
    expect(view.seen({ thread: "t-ana", self: "kiwi" }, add("ana"))).toBe("all");
    expect(view.seen({ thread: "t-ana", self: "kiwi" }, add("bob"))).toBeNull();
    expect(view.seen({ thread: "t-ana", self: "plum" }, add("ana"))).toBeNull();
    expect(view.seen({ thread: "t-ana", self: "kiwi" }, add(null)), "one of its group that nobody has").toBe("outline");
    expect(view.seen({ thread: "t-ana", self: "lime" }, add(null))).toBeNull();
    expect(view.seen({}, add("ana"))).toBeNull();
  });
});

describe("a demand stopped because who it is for asked for no more", () => {
  it("names them to who operates the bot, and to nobody else", () => {
    const { view, add } = boardWorld(), demand = add("contact", { owes: "bot", status: "stalled", reason: "asked-to-stop", nextCheckAt: null, person: ANA });
    expect(view.open({ person: OPERATOR }, demand.id)).toMatchObject({ who: "Rui" });
    for (const reader of [ANA, BOB, ADMIN, HEAD]) expect(JSON.stringify(view.open({ person: reader }, demand.id)), reader).not.toContain("Rui");
    // Who reads the whole of one of their own without operating the bot is not given the name.
    const theirs = add("ana", { owes: "bot", status: "stalled", reason: "asked-to-stop", nextCheckAt: null });
    expect(view.open({ person: ANA }, theirs.id)).toMatchObject({ view: "all" });
    expect(JSON.stringify(view.open({ person: ANA }, theirs.id))).not.toContain("Rui");
    expect(view.open({ person: OPERATOR }, add("contact", { status: "stalled", reason: "access", nextCheckAt: null }).id)).not.toHaveProperty("who");
  });
});

describe("opening one", () => {
  it("writes down first that an operator read across, and reads nothing when it cannot", () => {
    const { view, add, recorded, broken, lines } = boardWorld(), { id } = add("contact");
    expect(view.open({ person: OPERATOR }, id)).toMatchObject({ view: "all", title: "Secret title", quote: "Secret quote" });
    expect(recorded).toEqual([[`person:${OPERATOR}`, lines.contact, "read"]]);
    broken.audit = true;
    expect(view.open({ person: OPERATOR }, id)).toBeNull();
    expect(view.open({ person: ANA }, add("ana").id), "one's own crosses no line").toMatchObject({ view: "all" });
  });

  it("says nothing of the content to who is given only where it stands", () => {
    const { view, add } = boardWorld(), { id } = add("ana");
    const seen = view.open({ person: MEMBER }, id)!;
    expect(seen).toEqual({ view: "outline", id, label: "", status: "active", owner: { id: "kiwi", name: "Kiwi" }, version: 1 });
    expect(view.open({ person: NOBODY }, id)).toBeNull();
    expect(view.open({ person: ANA }, "dmissing")).toBeNull();
  });

  it("tells the history by name, the parts still open, and a linked one no further than they may read it", () => {
    const { view, add, life } = boardWorld(), whole = add("ana"), part = add("contact"), done = add("ana", { status: "done", nextCheckAt: null });
    for (const one of [part, done]) life.demands.link(one.id, whole.id, "part", { kind: "linked", at: 2, by: { kind: "person", ref: ANA } });
    const seen = view.open({ person: ANA }, whole.id);
    expect(seen).toMatchObject({ view: "all", parts: { open: 1, total: 2 }, requester: { kind: "person", name: "ana" }, events: [{ kind: "opened", at: 1_000, by: { kind: "server" } }] });
    expect((seen as { links: unknown[] }).links).toContainEqual({ kind: "part", from: part.id, to: whole.id, other: { view: "outline", id: part.id, label: "Lead", status: "active", owner: { id: "kiwi", name: "Kiwi" }, version: 1 } });
    expect(JSON.stringify(view.open({ person: ANA }, whole.id))).not.toContain("p_");
  });
});

describe("the boards", () => {
  it("a person's has what they asked for or owe, wherever they still reach the bot", () => {
    const { view, add, off } = boardWorld();
    const mine = [add("ana"), add("own"), add("contact", { person: ANA, owes: "person", status: "waiting" }), add("plum")];
    add("bob"); add("item");
    const ids = () => view.boardOf({ person: ANA }, { kind: "me" }, 0)!.demands.map(({ id }) => id);
    expect(ids()).toEqual(mine.map(({ id }) => id));
    off.add(`${ANA} plum`);
    expect(ids()).toEqual(mine.slice(0, 3).map(({ id }) => id));
    expect(view.boardOf({ person: NOBODY }, { kind: "me" }, 0)).toEqual({ demands: [], total: 0 });
    expect(view.boardOf({ person: ANA, thread: "t-ana", self: "kiwi" }, { kind: "me" }, 0), "not from a conversation").toBeNull();
  });

  it("a bot's has every one of it, with a title only for whose line it is; an operator opens the others one by one", () => {
    const { view, add, recorded } = boardWorld(), mine = add("ana");
    add("bob"); add("contact"); add("plum");
    const board = (key: string) => view.boardOf({ person: key }, { kind: "bot", id: "kiwi" }, 0);
    expect(board(ANA)!.demands.filter((one) => one.view === "all").map(({ id }) => id)).toEqual([mine.id]);
    expect(board(OPERATOR)).toMatchObject({ total: 3, demands: [{ view: "outline", opens: true }, { opens: true }, { opens: true }] });
    expect(recorded, "a list says nothing of what is in them").toEqual([]);
    for (const key of [OPERATOR, HEAD, ADMIN]) expect(JSON.stringify(board(key))).not.toContain("Secret");
    expect(board(ADMIN)!.demands[0]).not.toHaveProperty("opens");
    expect(board(NOBODY)).toBeNull();
    expect(view.boardOf({ person: ADMIN }, { kind: "bot", id: "own" }, 0), "a personal bot's is its person's alone").toBeNull();
    expect(view.boardOf({ person: ANA }, { kind: "bot", id: "own" }, 0)).toEqual({ demands: [], total: 0 });
    expect(view.boardOf({ person: ANA }, { kind: "bot", id: "gone" }, 0)).toBeNull();
  });

  it("a group's has its own and its bots'; the groups below come only to who answers for it", () => {
    const { view, add, registry } = boardWorld(), own = add(null), kiwi = add("ana");
    const fig = add("ana", { owner: "fig", line: registry.lineFor({ bot: "fig", origin: "person", source: "", ref: ANA }).id }), below = add(null, { unit: "g2" });
    add("own"); add(null, { unit: "g3" });
    const board = (key: string, unit = "g1") => view.boardOf({ person: key }, { kind: "unit", id: unit }, 0);
    expect(board(MEMBER)!.demands.map(({ id }) => id)).toEqual([own.id, kiwi.id]);
    for (const key of [HEAD, ORG]) expect(board(key)!.demands.map(({ id }) => id)).toEqual([own.id, kiwi.id, fig.id, below.id]);
    expect(JSON.stringify(board(HEAD))).not.toContain("Secret");
    for (const key of [ANA, OPERATOR, NOBODY]) expect(board(key)).toBeNull();
    expect([board(MEMBER, "g2"), board(ORG, "none")]).toEqual([null, null]);
  });

  it("goes by pages of 50, urgent and due first, and keeps the closed apart without what was settled in one turn", () => {
    const { view, add, life, run } = boardWorld();
    for (let i = 0; i < 51; i++) add("ana");
    const urgent = add("ana", { urgent: true });
    const first = view.boardOf({ person: ANA }, { kind: "bot", id: "kiwi" }, 0)!, second = view.boardOf({ person: ANA }, { kind: "me" }, 1)!;
    expect([first.demands.length, first.total, first.demands[0]!.id, second.demands.length, second.total]).toEqual([50, 52, urgent.id, 2, 52]);
    life.demands.update(urgent.id, 1, { status: "done", evidence: "Sent", nextCheckAt: null }, { kind: "closed", at: 5, by: { kind: "server" } });
    run("t-quick").end();
    for (const scope of [{ kind: "me" }, { kind: "bot", id: "kiwi" }] as const) expect(view.boardOf({ person: ANA }, scope, 0, true)).toMatchObject({ total: 1, demands: [{ id: urgent.id, status: "done" }] });
  });
});

describe("a person's own bot", () => {
  const ids = (fx: ReturnType<typeof boardWorld>, who: Parameters<typeof fx.view.owedIn>[0]) => fx.view.owedIn(who).map(({ demand, seen }) => [demand.id, seen.view]);
  it("tells them, where only they read, what is theirs with every bot, and nothing of anybody else's", () => {
    const fx = boardWorld(), theirs = fx.add("ana"), with_ = fx.add("plum", { urgent: true });
    fx.clock.now += 1;
    const own = fx.add("own");
    fx.registry.openSession(fx.lines.own, "t-own"); fx.clock.now += 1;
    fx.add("bob"); fx.add("contact"); fx.add("item");
    const owes = fx.add("contact", { owes: "person", person: ANA, status: "waiting" });
    expect(ids(fx, { person: ANA, self: "own", thread: "t-own" })).toEqual([[with_.id, "all"], [theirs.id, "all"], [own.id, "all"], [owes.id, "outline"]]);
  });
  it("tells it nowhere else, to nobody else and by no other bot", () => {
    const fx = boardWorld(), own = fx.add("own");
    fx.add("plum");
    for (const who of [{ person: ANA, self: "own", thread: "t-shared" }, { self: "own", thread: "t-own" }, { person: BOB, self: "own", thread: "t-own" }, { person: ANA, self: "own", thread: "t-own", bot: "lime" }]) {
      expect(ids(fx, who).filter(([id]) => id !== own.id), JSON.stringify(who)).toEqual([]);
    }
    expect(ids(fx, { person: ANA, self: "kiwi", thread: "t-own" })).toEqual([]);
  });
});
