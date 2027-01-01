// The one way to change a demand (2026-12-27-81, P10): who may, what it leaves, and one winner for two at once.
import { describe, expect, it } from "vitest";

import { ADMIN, ANA, BOB, boardWorld, HEAD, MEMBER, NOBODY, OPERATOR } from "./testing/board-world.ts";

const DAY = 24 * 60 * 60_000;
const ok = (result: ReturnType<ReturnType<typeof boardWorld>["runDemand"]>) => { if (!result.ok) throw new Error(result.refused); return result.demand; };
const kinds = (fx: ReturnType<typeof boardWorld>, id: string) => fx.life.demands.events(id).map(({ kind, by }) => [kind, by]);

describe("making one", () => {
  it("on the screen is the person's own, with a bot they use, and wakes it at once", () => {
    const fx = boardWorld(), made = ok(fx.runDemand({ person: ANA }, { do: "create", bot: "kiwi", title: " Order  shirts ", need: "The size", dueAt: 9_000, urgent: true }));
    expect(made).toMatchObject({ line: fx.lines.ana, owner: "kiwi", person: ANA, requester: { kind: "person", ref: ANA }, origin: { kind: "person", source: "chat", quote: "Order shirts" }, rootLine: null,
      title: "Order shirts", need: "The size", status: "active", owes: "bot", dueAt: 9_000, urgent: true, nextCheckAt: 1_000 });
    expect(kinds(fx, made.id)).toEqual([["opened", { kind: "person", ref: ANA }]]);
    expect(ok(fx.runDemand({ person: ANA }, { do: "create", bot: "kiwi", title: "Mine", owes: "person" }))).toMatchObject({ status: "waiting", owes: "person", person: ANA, nextCheckAt: 1_000 + DAY });
    for (const [who, bot] of [[NOBODY, "kiwi"], [ADMIN, "kiwi"], [OPERATOR, "kiwi"], [BOB, "own"], [ANA, "gone"]] as const) expect(fx.runDemand({ person: who }, { do: "create", bot, title: "x" })).toEqual({ ok: false, refused: "missing" });
    expect(fx.runDemand({ person: ANA }, { do: "create", bot: "kiwi", title: "  " })).toEqual({ ok: false, refused: "bad" });
  });

  it("for a group waits for someone to have it, from who is of the group", () => {
    const fx = boardWorld();
    expect(ok(fx.runDemand({ person: MEMBER }, { do: "create", unit: "g1", title: "Anyone" }))).toMatchObject({ owner: null, line: null, unit: "g1", status: "unassigned", person: MEMBER, nextCheckAt: 1_000 });
    expect(fx.runDemand({ person: ANA }, { do: "create", unit: "g1", title: "Anyone" })).toEqual({ ok: false, refused: "missing" });
    expect(fx.runDemand({ person: MEMBER }, { do: "create", title: "Nowhere" })).toEqual({ ok: false, refused: "bad" });
  });

  it("in a turn is of that conversation's line, keeps where its request came from, and is not of the turn", () => {
    const fx = boardWorld();
    fx.registry.openSession(fx.lines.ana, "t-ana");
    const { end } = fx.run("t-ana");
    const made = ok(fx.runDemand({ person: ANA, thread: "t-ana", self: "kiwi" }, { do: "create", title: "Call back" }));
    expect(made).toMatchObject({ line: fx.lines.ana, person: ANA, requester: { kind: "bot", ref: "kiwi" }, origin: { kind: "person", quote: "Order shirts" }, nextCheckAt: 1_000 + DAY });
    expect(kinds(fx, made.id)).toEqual([["opened", { kind: "bot", ref: "kiwi" }]]);
    end();
    expect(fx.get(made.id)).toMatchObject({ status: "active", version: 1 });
    expect(fx.life.demands.threadsOf(made.id), "what that conversation read goes with it").toEqual(["t-ana"]);
  });

  it("in a turn that came from outside stays of outside, and with no turn to tell is not made", () => {
    const fx = boardWorld(), asker = { thread: "t-contact", self: "kiwi" };
    fx.registry.openSession(fx.lines.contact, "t-contact");
    expect(fx.runDemand(asker, { do: "create", title: "x" })).toEqual({ ok: false, refused: "missing" });
    fx.run("t-contact", { origin: { kind: "outside", source: "webhook" } });
    expect(ok(fx.runDemand(asker, { do: "create", title: "x" }))).toMatchObject({ origin: { kind: "outside", source: "webhook" }, person: null, label: "Lead" });
    expect(fx.runDemand({ bot: "lime", thread: "t-contact", self: "kiwi" }, { do: "create", title: "x" }), "a bot of a link").toEqual({ ok: false, refused: "missing" });
  });
});

it("made from words that nobody confirmed keeps that they were not, by the run or by whoever handed the work", async () => {
  const fx = boardWorld(), make = () => ok(fx.runDemand({ person: ANA, thread: "t-ana", self: "kiwi" }, { do: "create", title: "Pay it" }));
  fx.registry.openSession(fx.lines.ana, "t-ana");
  fx.life.wakes("r-t-ana", [fx.add("ana", { run: { id: "x", unconfirmed: true } }).id]);
  const { end } = fx.run("t-ana");
  expect(make().run).toMatchObject({ unconfirmed: true });
  end();
  const next = fx.run("t-ana", { id: "r-2", rootId: "r-2" });
  expect(make().run).toBeUndefined();
  fx.handed.add("r-2");
  expect(make().run).toMatchObject({ unconfirmed: true });
  next.end();
  await new Promise((resolve) => { setImmediate(resolve); });
});

describe("changing one", () => {
  it("leaves the same from the screen and from the bot, but for who did it and when it is looked at again", () => {
    const fx = boardWorld(), [a, b] = [fx.add("ana"), fx.add("ana")];
    fx.registry.openSession(fx.lines.ana, "t-ana");
    const patch = { do: "update", title: "New", need: "Size", urgent: true, owes: "outside", dueAt: 5_000 } as const;
    ok(fx.runDemand({ person: ANA }, { ...patch, id: a.id }));
    ok(fx.runDemand({ person: ANA, thread: "t-ana", self: "kiwi" }, { ...patch, id: b.id }));
    const [screen, bot] = [fx.get(a.id), fx.get(b.id)];
    expect({ ...screen, id: "", nextCheckAt: 0 }).toEqual({ ...bot, id: "", nextCheckAt: 0 });
    expect(screen).toMatchObject({ title: "New", need: "Size", urgent: true, owes: "outside", status: "waiting", dueAt: 5_000, version: 2 });
    expect([kinds(fx, a.id).at(-1), kinds(fx, b.id).at(-1)]).toEqual([["updated", { kind: "person", ref: ANA }], ["updated", { kind: "bot", ref: "kiwi" }]]);
    expect([screen.nextCheckAt, fx.life.why(a.id), bot.nextCheckAt, fx.life.why(b.id)]).toEqual([1_000, "edited", 1_000 + DAY, undefined]);
  });

  it("is for who has the line or operates the bot, on record before; the rest are told no more than they may read", () => {
    const fx = boardWorld(), { id } = fx.add("ana"), edit = (who: string, title = "Changed") => fx.runDemand({ person: who }, { do: "update", id, title });
    expect([BOB, MEMBER, HEAD, ADMIN].map((who) => edit(who))).toEqual(Array(4).fill({ ok: false, refused: "not-yours" }));
    expect(edit(NOBODY)).toEqual({ ok: false, refused: "missing" });
    expect(fx.get(id).version).toBe(1);
    ok(edit(OPERATOR));
    expect(fx.recorded).toEqual([[`person:${OPERATOR}`, fx.lines.ana, "demand"]]);
    fx.broken.audit = true;
    expect(edit(OPERATOR, "Again")).toEqual({ ok: false, refused: "missing" });
    expect(fx.runDemand({ person: ANA }, { do: "update", id: fx.add("item").id, title: "x" }), "an item is read, not changed, by who uses the bot").toEqual({ ok: false, refused: "not-yours" });
  });

  it("lets one of two changes to the same version win", () => {
    const fx = boardWorld(), { id, version } = fx.add("ana");
    ok(fx.runDemand({ person: ANA }, { do: "update", id, version, title: "First" }));
    expect(fx.runDemand({ person: OPERATOR }, { do: "update", id, version, title: "Second" })).toEqual({ ok: false, refused: "changed" });
    expect(fx.get(id).title).toBe("First");
    expect(fx.recorded, "one that changes nothing is on no record").toEqual([]);
  });

  it("does not let the turn that goes on settle what someone changed meanwhile", () => {
    const fx = boardWorld();
    fx.registry.openSession(fx.lines.ana, "t-ana");
    const { demand, end } = fx.run("t-ana");
    ok(fx.runDemand({ person: ANA }, { do: "update", id: demand.id, need: "In blue" }));
    end();
    expect(fx.get(demand.id)).toMatchObject({ status: "active", need: "In blue", nextCheckAt: 1_000 });
  });

  it("hides a secret and cuts what is too long", () => {
    const fx = boardWorld(), { id } = fx.add("ana");
    const next = ok(fx.runDemand({ person: ANA }, { do: "update", id, title: "y".repeat(500), need: "key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789" }));
    expect(next.title.length).toBeLessThanOrEqual(120);
    expect(next.need).not.toContain("abcdefghijklmnop");
  });
});

describe("who has it", () => {
  it("one bot takes what its group has to give, and the next finds it taken", () => {
    const fx = boardWorld(), { id, version } = fx.add(null, { person: ANA });
    fx.registry.openSession(fx.lines.ana, "t-ana"); fx.registry.openSession(fx.lines.plum, "t-plum");
    expect(fx.runDemand({ thread: "t-x", self: "lime" }, { do: "take", id })).toEqual({ ok: false, refused: "missing" });
    expect(ok(fx.runDemand({ thread: "t-ana", self: "kiwi" }, { do: "take", id, version }))).toMatchObject({ owner: "kiwi", line: fx.lines.ana, status: "active", unit: "g1" });
    expect(kinds(fx, id).at(-1)).toEqual(["taken", { kind: "bot", ref: "kiwi" }]);
    expect(fx.runDemand({ thread: "t-plum", self: "plum" }, { do: "take", id, version })).toMatchObject({ ok: false });
    expect(fx.get(id).owner).toBe("kiwi");
  });

  it("who answers for the group, or its lead, gives it to a bot of the group that the person reaches", () => {
    const fx = boardWorld(), give = (who: Parameters<typeof fx.runDemand>[0], to: string, more = {}) => fx.runDemand(who, { do: "assign", id: fx.add(null, { person: ANA, ...more }).id, to });
    expect(ok(give({ person: HEAD }, "kiwi"))).toMatchObject({ owner: "kiwi", line: fx.lines.ana, nextCheckAt: 1_000 });
    expect(ok(give({ thread: "t-plum", self: "plum" }, "fig"))).toMatchObject({ owner: "fig" });
    expect([give({ person: MEMBER }, "kiwi"), give({ thread: "t-ana", self: "kiwi" }, "plum")]).toEqual(Array(2).fill({ ok: false, refused: "not-yours" }));
    expect([give({ person: HEAD }, "lime"), give({ person: HEAD }, "own"), give({ person: HEAD }, "gone"), give({ person: HEAD }, "kiwi", { person: NOBODY })]).toEqual(Array(4).fill({ ok: false, refused: "unreachable" }));
  });

  it("for no person has a line of its own that no conversation is read by, the same however it came to have a bot", () => {
    const fx = boardWorld(), asked = fx.add(null, { label: "Order" }), other = fx.add(null);
    fx.give(asked, "kiwi"); fx.give(other, "kiwi");
    const line = fx.registry.line(fx.get(asked.id).line!)!;
    expect([line.origin, line.bot, line.label, fx.get(other.id).line === line.id]).toEqual(["group", "kiwi", "Order", false]);
    expect(JSON.stringify(line), "the id of what was asked is no key to look for").not.toContain(asked.id);
    expect(fx.get(asked.id)).toMatchObject({ owner: "kiwi", status: "active", nextCheckAt: 1_000 });
    expect(kinds(fx, asked.id).at(-1)).toEqual(["assigned", { kind: "server" }]);
    expect(fx.view.open({ person: ANA }, asked.id), "a person of the bot").toMatchObject({ view: "outline" });
  });

  it("goes from a person's line to theirs with another bot, and from a contact's to the same contact's, for who operates both", () => {
    const fx = boardWorld(), mine = fx.add("ana"), contact = fx.add("contact", { person: ANA });
    expect(ok(fx.runDemand({ person: ANA }, { do: "assign", id: mine.id, to: "plum" }))).toMatchObject({ owner: "plum", line: fx.lines.plum });
    expect(fx.life.why(mine.id)).toBe("edited");
    expect(fx.runDemand({ person: OPERATOR }, { do: "assign", id: contact.id, to: "fig" })).toEqual({ ok: false, refused: "unreachable" });
    const moved = ok(fx.runDemand({ person: OPERATOR }, { do: "assign", id: contact.id, to: "plum" }));
    expect(fx.registry.line(moved.line!)).toMatchObject({ bot: "plum", origin: "contact", source: "c1", label: "Lead" });
  });

  it("stays where it is while a turn works on it", () => {
    const fx = boardWorld(), { demand } = fx.run("t-new");
    expect(fx.runDemand({ person: ANA }, { do: "assign", id: demand.id, to: "plum" })).toEqual({ ok: false, refused: "working" });
  });
});

describe("links", () => {
  it("joins two of one line; across lines only who operates both bots, with both on record", () => {
    const fx = boardWorld(), [a, b, bob, plum] = [fx.add("ana"), fx.add("ana"), fx.add("bob"), fx.add("plum")];
    ok(fx.runDemand({ person: ANA }, { do: "link", id: a.id, to: b.id, kind: "depends" }));
    expect(fx.life.demands.linksOf(a.id)).toEqual([{ from: a.id, to: b.id, kind: "depends" }]);
    expect(fx.runDemand({ person: ANA }, { do: "link", id: b.id, to: a.id, kind: "depends" })).toEqual({ ok: false, refused: "cycle" });
    expect(fx.runDemand({ person: ANA }, { do: "link", id: a.id, to: plum.id, kind: "related" }), "both hers, of two bots").toEqual({ ok: false, refused: "not-yours" });
    expect(fx.runDemand({ person: ANA }, { do: "link", id: a.id, to: "dnone", kind: "related" })).toEqual({ ok: false, refused: "missing" });
    ok(fx.runDemand({ person: OPERATOR }, { do: "link", id: bob.id, to: plum.id, kind: "related" }));
    expect(fx.recorded.map(([, line]) => line)).toEqual([fx.lines.bob, fx.lines.plum]);
  });
});

describe("answering and ending", () => {
  const asked = { owes: "person", status: "waiting", reason: "question", asked: 2, askedAt: 500 } as const;

  it("takes the answer to the bot at once, with the words kept until a turn heard them", () => {
    const fx = boardWorld(), { id } = fx.add("contact", { ...asked, person: ANA });
    expect(fx.runDemand({ person: BOB }, { do: "answer", id, text: "Blue" })).toEqual({ ok: false, refused: "not-yours" });
    expect(ok(fx.runDemand({ person: ANA }, { do: "answer", id, text: " Blue " }))).toMatchObject({ status: "active", owes: "bot", asked: 0, answer: { by: "person", text: "Blue" }, nextCheckAt: 1_000 });
    expect([kinds(fx, id).at(-1), fx.life.why(id)]).toEqual([["answered", { kind: "person", ref: ANA }], "answer"]);
    fx.registry.openSession(fx.lines.contact, "t-contact");
    fx.life.wakes("r-t-contact", [id]);
    const { end } = fx.run("t-contact");
    expect(fx.get(id).answer).toEqual({ by: "person", text: "Blue" });
    end();
    expect(fx.get(id).answer).toBeUndefined();
  });

  it("answers no question that is not there, nothing in a turn, and marks what an operator said", () => {
    const fx = boardWorld(), { id } = fx.add("ana", asked);
    fx.registry.openSession(fx.lines.ana, "t-ana");
    expect(fx.runDemand({ person: ANA, thread: "t-ana", self: "kiwi" }, { do: "answer", id, text: "Blue" }), "a bot answers for nobody").toEqual({ ok: false, refused: "not-yours" });
    expect(fx.runDemand({ person: ANA }, { do: "answer", id, text: " " })).toEqual({ ok: false, refused: "bad" });
    expect(ok(fx.runDemand({ person: OPERATOR }, { do: "answer", id, text: "Blue" })).answer).toEqual({ by: "operator", text: "Blue" });
    expect(fx.runDemand({ person: ANA }, { do: "answer", id, text: "Red" })).toEqual({ ok: false, refused: "not-waiting" });
  });

  it("asks the one place that says a yes, and never for a turn", () => {
    const fx = boardWorld(), { id } = fx.add("ana", { status: "authorization", owes: "person" });
    fx.registry.openSession(fx.lines.ana, "t-ana");
    expect(fx.runDemand({ person: ANA, thread: "t-ana", self: "kiwi" }, { do: "authorize", id, answer: "yes" })).toEqual({ ok: false, refused: "not-yours" });
    expect(fx.runDemand({ person: ANA }, { do: "answer", id, text: "yes" }), "words are no yes").toEqual({ ok: false, refused: "not-waiting" });
    ok(fx.runDemand({ person: ANA }, { do: "authorize", id, answer: "yes", ask: "a-1" }));
    expect(fx.authorized).toEqual([[id, ANA, "yes", "a-1"]]);
  });

  it("is closed by who owes the step: the person by saying so, the bot with what shows it", () => {
    const fx = boardWorld(), hers = fx.add("ana", asked), bots = fx.add("ana"), unsure = fx.add("ana");
    fx.registry.openSession(fx.lines.ana, "t-ana");
    const turn = { person: ANA, thread: "t-ana", self: "kiwi" };
    expect(fx.runDemand({ person: ANA }, { do: "close", id: bots.id })).toEqual({ ok: false, refused: "not-yours" });
    expect(fx.runDemand(turn, { do: "close", id: hers.id, evidence: "She did" })).toEqual({ ok: false, refused: "not-yours" });
    expect(ok(fx.runDemand({ person: ANA }, { do: "close", id: hers.id }))).toMatchObject({ status: "done", nextCheckAt: null });
    expect(ok(fx.runDemand(turn, { do: "close", id: bots.id, evidence: "Sent" }))).toMatchObject({ status: "done", evidence: "Sent" });
    expect(ok(fx.runDemand(turn, { do: "close", id: unsure.id }))).toMatchObject({ status: "unconfirmed" });
    expect(fx.runDemand({ person: ANA }, { do: "update", id: hers.id, title: "x" })).toEqual({ ok: false, refused: "closed" });
  });

  it("cancelled, stops the turn that works on nothing else, and is never the bot's to cancel", () => {
    const fx = boardWorld();
    fx.registry.openSession(fx.lines.ana, "t-ana");
    const { demand } = fx.run("t-ana");
    expect(fx.runDemand({ person: ANA, thread: "t-ana", self: "kiwi" }, { do: "cancel", id: demand.id })).toEqual({ ok: false, refused: "not-yours" });
    expect(ok(fx.runDemand({ person: ANA }, { do: "cancel", id: demand.id }))).toMatchObject({ status: "cancelled" });
    expect(fx.stopped).toEqual([["kiwi", "t-ana"]]);
    fx.life.wakes("r-t-two", [fx.add("ana").id, fx.add("ana").id]);
    fx.run("t-two");
    ok(fx.runDemand({ person: ANA }, { do: "cancel", id: fx.life.demandsOfTurn("t-two")[0]! }));
    expect(fx.stopped, "the turn goes on for the other").toHaveLength(1);
  });

  it("opens again a closed or a stopped one, and only those", () => {
    const fx = boardWorld(), closed = fx.add("ana", { status: "cancelled", nextCheckAt: null }), stalled = fx.add("ana", { status: "stalled", reason: "limit", nextCheckAt: null, idleWakes: 3 });
    for (const { id } of [closed, stalled]) {
      expect(ok(fx.runDemand({ person: ANA }, { do: "reopen", id }))).toMatchObject({ status: "active", owes: "bot", reason: null, idleWakes: 0, closedAt: null, nextCheckAt: 1_000 });
      expect([kinds(fx, id).at(-1)![0], fx.life.why(id)]).toEqual(["reopened", "resumed"]);
    }
    expect(fx.runDemand({ person: ANA }, { do: "reopen", id: closed.id })).toEqual({ ok: false, refused: "open" });
    expect(fx.runDemand({ person: ANA }, { do: "reopen", id: fx.add("ana", { status: "transferred", nextCheckAt: null }).id }), "another bot has it now").toEqual({ ok: false, refused: "closed" });
    expect(ok(fx.runDemand({ person: HEAD }, { do: "reopen", id: fx.add(null, { status: "cancelled", nextCheckAt: null }).id }))).toMatchObject({ status: "unassigned", owner: null, nextCheckAt: 1_000 });
  });
});

describe("undoing", () => {
  it("gives back what was there before the last change, once, to who made it or has the line", () => {
    const fx = boardWorld(), before = fx.add("ana", { need: "Size" }), { id } = before;
    ok(fx.runDemand({ person: ANA }, { do: "assign", id, to: "plum" }));
    expect(fx.runDemand({ person: BOB }, { do: "undo", id })).toEqual({ ok: false, refused: "not-yours" });
    const { version: _v, updatedAt: _u, ...was } = before;
    expect(ok(fx.runDemand({ person: ANA }, { do: "undo", id }))).toMatchObject(was);
    expect(kinds(fx, id).at(-1)![0]).toBe("undone");
    expect(fx.runDemand({ person: ANA }, { do: "undo", id })).toEqual({ ok: false, refused: "nothing" });
  });

  it("opens what was closed, cancels what was made and takes a link away", () => {
    const fx = boardWorld(), [a, b] = [fx.add("ana"), fx.add("ana")], undo = (id: string) => ok(fx.runDemand({ person: ANA }, { do: "undo", id }));
    ok(fx.runDemand({ person: ANA }, { do: "cancel", id: a.id }));
    expect(undo(a.id)).toMatchObject({ status: "active", nextCheckAt: 90_000, closedAt: null });
    ok(fx.runDemand({ person: ANA }, { do: "link", id: a.id, to: b.id, kind: "related" }));
    undo(a.id);
    expect(fx.life.demands.linksOf(a.id)).toEqual([]);
    expect(undo(ok(fx.runDemand({ person: ANA }, { do: "create", bot: "kiwi", title: "Oops" })).id)).toMatchObject({ status: "cancelled" });
  });

  it("does not undo over what came after", () => {
    const fx = boardWorld(), { id } = fx.add("ana");
    ok(fx.runDemand({ person: ANA }, { do: "update", id, title: "New" }));
    fx.life.wakeNow(id, "answer");
    expect(fx.runDemand({ person: ANA }, { do: "undo", id })).toEqual({ ok: false, refused: "changed" });
  });
});

it("says which of these the one who asks may do, as the commands themselves would", () => {
  const fx = boardWorld(), { id } = fx.add("ana", { owes: "person", status: "waiting", reason: "question" }), free = fx.add(null);
  expect(fx.may({ person: ANA }, fx.get(id))).toEqual(["update", "assign", "link", "answer", "close", "cancel"]);
  expect(fx.may({ person: BOB }, fx.get(id))).toEqual([]);
  expect(fx.may({ person: HEAD }, free)).toEqual(["assign", "cancel"]);
});

describe("what a turn says of its own demand", () => {
  const HOUR = 3_600_000;
  const turnOfAna = () => {
    const fx = boardWorld(), who = { person: ANA, thread: "t-ana", self: "kiwi" };
    fx.registry.openSession(fx.lines.ana, "t-ana");
    return { ...fx, who, ...fx.run("t-ana") };
  };

  it("stands at its end: the date, who owes the step, and what someone set on a board meanwhile", () => {
    const dated = turnOfAna();
    ok(dated.runDemand(dated.who, { do: "update", id: dated.demand.id, checkAt: 1_000 + 5 * HOUR }));
    dated.end();
    expect(dated.get(dated.demand.id)).toMatchObject({ status: "active", owes: "bot", nextCheckAt: 1_000 + 5 * HOUR });

    const owed = turnOfAna();
    const left = ok(owed.runDemand(owed.who, { do: "update", id: owed.demand.id, owes: "person", need: "the sizes", checkAt: 1_000 + 7 * HOUR }));
    owed.end();
    expect(owed.get(owed.demand.id), "nothing is written over it, so it can still be undone").toEqual(left);
    expect(left, "that turn asks them").toMatchObject({ status: "waiting", owes: "person", person: ANA, need: "the sizes", nextCheckAt: 1_000 + 7 * HOUR, asked: 1, askedAt: 1_000 });

    const web = turnOfAna();
    ok(web.runDemand({ person: ANA }, { do: "update", id: web.demand.id, checkAt: 1_000 + 9 * HOUR }));
    web.end();
    expect(web.get(web.demand.id)).toMatchObject({ status: "active", nextCheckAt: 1_000 + 9 * HOUR });
  });

  it("closes as ever when only its name was changed", () => {
    const fx = turnOfAna();
    ok(fx.runDemand(fx.who, { do: "update", id: fx.demand.id, title: "Shirts" }));
    fx.end();
    expect(fx.get(fx.demand.id).status).toBe("done");
  });

  it("waits for what it depends on, and goes on when that closes", () => {
    const fx = turnOfAna(), other = fx.add("ana");
    ok(fx.runDemand(fx.who, { do: "link", id: fx.demand.id, to: other.id, kind: "depends" }));
    fx.end();
    expect(fx.get(fx.demand.id)).toMatchObject({ status: "waiting", reason: "depends" });
    ok(fx.runDemand(fx.who, { do: "close", id: other.id, evidence: "Sent" }));
    expect(fx.get(fx.demand.id).nextCheckAt).toBe(1_000);
  });

  it("goes on with an older one of the same line, and what the turn opened leaves no trace on a board", () => {
    const fx = turnOfAna(), old = fx.add("ana", { status: "waiting", owes: "person" });
    expect(ok(fx.runDemand(fx.who, { do: "same", id: old.id }))).toMatchObject({ id: old.id, status: "active", owes: "bot" });
    expect(fx.get(fx.demand.id).status).toBe("done");
    fx.end();
    expect(fx.get(old.id).status).toBe("done");
    expect(fx.life.demands.list({ open: false, shown: true }).map(({ id }) => id)).toEqual([old.id]);
  });

  it("takes along the parts already handed on", () => {
    const fx = turnOfAna(), old = fx.add("ana"), part = fx.add("plum");
    fx.life.demands.link(part.id, fx.demand.id, "part", { kind: "linked", at: 1, by: { kind: "server" } });
    ok(fx.runDemand(fx.who, { do: "same", id: old.id }));
    expect(fx.life.demands.linksOf(part.id)).toEqual([{ from: part.id, to: old.id, kind: "part" }]);
  });

  it("is not the same as one of another line, one that ended, one at work, or a person's when nobody wrote", () => {
    const fx = turnOfAna(), who = fx.who;
    expect(fx.runDemand(who, { do: "same", id: fx.add("item").id })).toEqual({ ok: false, refused: "missing" });
    expect(fx.runDemand(who, { do: "same", id: fx.add("ana", { status: "cancelled", nextCheckAt: null }).id })).toEqual({ ok: false, refused: "closed" });
    expect(fx.runDemand(who, { do: "same", id: fx.run("t-side").demand.id })).toEqual({ ok: false, refused: "working" });
    expect(fx.runDemand({ person: ANA }, { do: "same", id: fx.add("ana").id })).toEqual({ ok: false, refused: "not-yours" });
    fx.end();
    fx.run("t-ana", { id: "r-out", rootId: "r-out", origin: { kind: "outside", source: "webhook" } as never });
    expect(fx.runDemand(who, { do: "same", id: fx.add("ana").id })).toEqual({ ok: false, refused: "not-yours" });
  });

  it("opens as theirs what they said they would do, by their own words alone, and tells them once it is kept", () => {
    const fx = turnOfAna(), said = "até sexta eu mando a planilha", open = (quote?: string, who = fx.who) => fx.runDemand(who, { do: "create", title: "Send the sheet", owes: "person", dueAt: 9_000, ...(quote === undefined ? {} : { quote }) });
    fx.wrote.push(["t-ana", ANA, "Oi! Até sexta eu mando a planilha."], ["t-ana", ANA, "Se der, eu mando a foto."], ["t-ana", BOB, "Eu mando a lista"]);
    for (const words of [undefined, "", "eu mando a foto", "Eu mando a lista", "Até sábado eu mando"]) expect([words, open(words)]).toEqual([words, { ok: false, refused: "not-yours" }]);
    expect(fx.noted).toEqual([]);
    const made = ok(open(said));
    expect(made).toMatchObject({ status: "waiting", owes: "person", person: ANA, quote: said, requester: { kind: "person", ref: ANA }, dueAt: 9_000, nextCheckAt: 9_000 });
    expect(kinds(fx, made.id)).toEqual([["opened", { kind: "bot", ref: "kiwi" }]]);
    expect(fx.noted).toEqual([["t-ana", made.id]]);
    ok(fx.runDemand({ person: ANA }, { do: "create", bot: "kiwi", title: "Mine", owes: "person" }));
    ok(fx.runDemand(fx.who, { do: "create", title: "Call back" }));
    expect(fx.noted, "what they or the bot made for itself needs no telling").toHaveLength(1);
  });

  it("ends the person's step only by words that person wrote, copied exactly", () => {
    const fx = turnOfAna(), mine = fx.add("ana", { status: "waiting", owes: "person" });
    fx.wrote.push(["t-ana", ANA, "Pronto,  já mandei a planilha."]);
    const close = (evidence?: string) => fx.runDemand(fx.who, { do: "close", id: mine.id, ...(evidence === undefined ? {} : { evidence }) });
    for (const words of [undefined, "", "mandei a lista", "mande", "."]) expect([words, close(words)]).toEqual([words, { ok: false, refused: "not-yours" }]);
    expect(ok(close("já mandei a planilha"))).toMatchObject({ status: "done", evidence: "já mandei a planilha" });
  });
});

it("changed from another line before it ever had a conversation, still has what was read where its words were written", () => {
  const fx = boardWorld(), made = ok(fx.runDemand({ person: ANA }, { do: "create", bot: "kiwi", title: "Order shirts", checkAt: 5_000 }));
  ok(fx.runDemand({ person: OPERATOR, thread: "t-operator", self: "kiwi" }, { do: "update", id: made.id, need: "The size in the file" }));
  expect(fx.life.wordsFrom(made.id), "its next turn reads as read what the operator's conversation did").toEqual(["t-operator"]);
  expect(fx.life.demands.threadsOf(made.id), "and it is no place for that turn").toEqual([]);
  fx.outside.add("t-operator");
  fx.registry.openSession(fx.lines.ana, "t-ana");
  const owed = fx.prompt.demandBoard({ person: ANA, thread: "t-ana", self: "kiwi" }).text;
  expect([owed.includes(made.id), owed.includes("Order shirts")], "on the bot's board, without words that may come from outside").toEqual([true, false]);
  fx.life.demands.forgetThread("t-operator");
  expect(fx.life.demands.get(made.id)?.id, "the demand is not that conversation's, and does not go with it").toBe(made.id);
});

it("counts as read outside when the conversation its words were written in is gone, for that is no longer known", () => {
  const fx = boardWorld(), made = ok(fx.runDemand({ person: ANA }, { do: "create", bot: "kiwi", title: "Order shirts", checkAt: 5_000 })), own = ok(fx.runDemand({ person: ANA }, { do: "create", bot: "kiwi", title: "Call Bob", checkAt: 5_000 }));
  ok(fx.runDemand({ person: OPERATOR, thread: "t-operator", self: "kiwi" }, { do: "update", id: made.id, title: "From the file" }));
  expect(fx.life.wordsLost(made.id)).toBe(false);
  fx.life.demands.forgetThread("t-operator");
  expect(fx.life.wordsFrom(made.id), "no conversation to take it from").toEqual([]);
  expect([fx.life.wordsLost(made.id), fx.life.wordsLost(own.id)]).toEqual([true, false]);
  fx.registry.openSession(fx.lines.ana, "t-ana");
  const owed = fx.prompt.demandBoard({ person: ANA, thread: "t-ana", self: "kiwi" }).text;
  expect([owed.includes(made.id), owed.includes("From the file"), owed.includes("Call Bob")]).toEqual([true, false, true]);
});

it("counts as read outside when a conversation it was worked in was started fresh or deleted since it began", () => {
  const fx = boardWorld(), [stays, fresh, gone] = ["Order shirts", "Call Bob", "Book a room"].map((title) => fx.add("ana", { title }));
  fx.life.demands.addRun(stays!.id, "r-1", "t-1"); fx.life.demands.addRun(fresh!.id, "r-2", "t-2");
  fx.life.demands.addRun(gone!.id, "r-3", "t-3"); fx.life.demands.addRun(gone!.id, "r-4", "t-4");
  fx.lost.add("t-2");
  fx.life.demands.forgetThread("t-3");
  expect([stays, fresh, gone].map((one) => fx.life.wordsLost(one!.id))).toEqual([false, true, true]);
  expect(fx.life.demands.threadsOf(gone!.id), "it goes on where it also ran").toEqual(["t-4"]);
});

describe("one whose person outside asked for no more", () => {
  const stopped = () => {
    const fx = boardWorld();
    fx.registry.openSession(fx.lines.ana, "t-ana");
    const { id } = fx.add("ana", { status: "stalled", reason: "asked-to-stop", nextCheckAt: null });
    return { fx, id, bot: { thread: "t-ana", self: "kiwi" } };
  };

  it("is not taken up again by any act of a bot, which is told why", () => {
    for (const command of [{ do: "update", owes: "bot" }, { do: "update", owes: "outside" }, { do: "update", owes: "person" }, { do: "reopen" }, { do: "assign", to: "fig" }, { do: "same" }] as const) {
      const { fx, id, bot } = stopped();
      expect(fx.runDemand(bot, { ...command, id }), JSON.stringify(command)).toEqual({ ok: false, refused: "asked-to-stop" });
      expect(fx.get(id)).toMatchObject({ status: "stalled", reason: "asked-to-stop", owner: "kiwi" });
    }
  });

  it("is still named and closed by its bot, with what it found", () => {
    const { fx, id, bot } = stopped();
    expect(ok(fx.runDemand(bot, { do: "update", id, title: "Call them instead" }))).toMatchObject({ status: "stalled", reason: "asked-to-stop" });
    expect(ok(fx.runDemand(bot, { do: "close", id, evidence: "Told at the front desk" }))).toMatchObject({ status: "done", evidence: "Told at the front desk" });
  });

  it("is not reopened by a bot after it is closed or cancelled either, however the bot gets there", () => {
    const ends = [
      [{ do: "close", evidence: "Told at the front desk" }, "done"],
      [{ do: "close" }, "unconfirmed"],
      [{ do: "cancel" }, "cancelled"],
    ] as const;
    for (const [end, status] of ends) {
      const { fx, id, bot } = stopped();
      // A bot has no `cancel` in a conversation: that one is a person's, on screen, and takes nothing up.
      expect(ok(fx.runDemand(end.do === "cancel" ? { person: ANA } : bot, { ...end, id }))).toMatchObject({ status, reason: "asked-to-stop" });
      for (const command of [{ do: "reopen" }, { do: "update", owes: "bot" }, { do: "assign", to: "fig" }, { do: "same" }] as const) {
        expect(fx.runDemand(bot, { ...command, id }), `${status} ${command.do}`).toEqual({ ok: false, refused: "asked-to-stop" });
        expect(fx.get(id)).toMatchObject({ status, reason: "asked-to-stop" });
      }
    }
  });

  it("goes back to stopped, never to active, when the bot undoes its own closing", () => {
    const { fx, id, bot } = stopped();
    ok(fx.runDemand(bot, { do: "close", id }));
    expect(ok(fx.runDemand(bot, { do: "undo", id }))).toMatchObject({ status: "stalled", reason: "asked-to-stop", nextCheckAt: null });
    expect(fx.runDemand(bot, { do: "update", id, owes: "bot" })).toEqual({ ok: false, refused: "asked-to-stop" });
  });

  it("follows the usual rules for its bot once a person takes up the closed one", () => {
    const { fx, id, bot } = stopped();
    ok(fx.runDemand(bot, { do: "close", id }));
    expect(ok(fx.runDemand({ person: ANA }, { do: "reopen", id }))).toMatchObject({ status: "active", reason: null });
    expect(ok(fx.runDemand(bot, { do: "update", id, owes: "outside" }))).toMatchObject({ status: "waiting", owes: "outside" });
  });

  it("is taken up again by a person, on screen", () => {
    for (const command of [{ do: "reopen" }, { do: "update", owes: "bot" }] as const) {
      const { fx, id } = stopped();
      expect(ok(fx.runDemand({ person: ANA }, { ...command, id })), command.do).toMatchObject({ status: "active", owes: "bot", reason: null });
    }
  });
});
