// A demand opens and closes with its execution (2026-12-27-81, P3): through the real coordinator, whatever ends the turn.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { CoordinatorHost, HostTurnResult } from "../coordinator.ts";
import { RuntimeCoordinator } from "../runtime-coordinator.ts";
import { isQuiet } from "./rules.ts";
import type { Demand, DemandPatch, RootLine } from "../../shared/demands.ts";
import { checkDemands } from "./invariants.ts";
import { type DemandLifecycle, type DemandLifecycleDeps, openDemandLifecycle } from "./lifecycle.ts";

const HOUR = 60 * 60_000, DAY = 24 * HOUR;
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function fixture(more: Partial<DemandLifecycleDeps> & { off?: boolean; level?: "ask" | "full"; dataDir?: string; before?: number } = {}) {
  const { off, level = "full", dataDir = ":memory:", before = 0, ...deps } = more;
  let now = 1_800_000_000_000, turns = before;
  const held = new Map<string, (result: HostTurnResult) => void>(), logged: string[] = [], ended: string[] = [], reminded: string[] = [];
  const sessions = new Set<string>(), pending = new Set<string>(), writing = new Set<string>();
  const host: CoordinatorHost = {
    validate: () => undefined, busy: () => false, park: () => {}, report: () => {}, changed: () => {},
    names: (node, parent) => ({ requester: parent?.botId ?? "Ana", assignee: node.botId, person: "Ana" }), leadOf: () => false,
    levelOf: () => ({ level }), remind: (node) => { if (life === undefined || life.reminds(node.id)) reminded.push(node.id); },
    run: (node, _resumed, signal) => new Promise((resolve) => {
      signal.addEventListener("abort", () => resolve({ ok: false, text: "stopped" }), { once: true });
      held.set(node.id, resolve);
    }),
  } as CoordinatorHost;
  let life!: DemandLifecycle;
  const coordinator = new RuntimeCoordinator({
    dataDir, host, now: () => now, log: () => {},
    ...(off ? {} : { demands: (runtime) => (life = openDemandLifecycle(runtime, {
      now: () => now, who: ({ origin }) => ({ person: origin.kind === "person" ? "p_ana" : null }),
      lineOf: ({ bot, thread, person }) => ({ id: sessions.has(thread) ? `line-${thread}` : `line-${bot}-${person ?? thread}`, label: sessions.has(thread) ? "Order" : "", session: sessions.has(thread) }),
      rootLine: () => null,
      words: { writing: (thread) => writing.has(thread), pending: (thread) => pending.has(thread) },
      conversationLost: () => false, sessionDone: (thread) => { ended.push(thread); }, log: (line) => { logged.push(line); }, ...deps,
    })) }),
  });
  const begin = (text: string, { thread = "t-kiwi", bot = "kiwi", ...rest }: { thread?: string; bot?: string; goalRunId?: string; groupId?: string; demand?: string; outside?: boolean } = {}) => {
    const { groupId, outside, ...req } = rest, id = `turn-${++turns}`;
    coordinator.beginTurn({ id, address: { botId: bot, threadId: thread, ...(groupId ? { groupId } : {}) }, brief: text, level: "full",
      origin: outside ? { kind: "outside", event: true } as never : { kind: "user", request: text }, ...req });
    return id;
  };
  const end = async (id: string, result: Partial<HostTurnResult> = {}) => {
    const waiting = held.get(id), full = { ok: true, text: "Done.", ...result };
    if (waiting) { held.delete(id); waiting(full); } else coordinator.endTurn(id, full);
    await flush(); await flush();
  };
  const hand = (from: string, to: string, text: string, thread = `t-${to}`, options: Record<string, unknown> = {}, source = { botId: "kiwi", threadId: "t-kiwi" }) =>
    coordinator.enqueue(source, from, undefined, { botId: to, threadId: thread }, text, options).node;
  const tick = async (ms = 0) => { now += ms; coordinator.tick(); await flush(); };
  const all = () => life.demands.list({}), open = () => life.demands.list({ open: true });
  const only = () => { const demands = all(); expect(demands).toHaveLength(1); return demands[0]!; };
  const sound = () => { expect(checkDemands(life.demands)).toEqual([]); expect(logged).toEqual([]); };
  return { coordinator, begin, end, hand, tick, all, open, only, sound, sessions, pending, writing, ended, reminded, logged, life: () => life, now: () => now };
}
const cards = (id = "card-1") => ({ cards: { question: "Which size?", ids: [id] } });

describe("a demand and its execution", () => {
  it("tells a bot's own demand which automation its turn is of, and none when more than one turn or nobody's says it", () => {
    const of = new Map<string, string | undefined>(), fx = fixture({ who: ({ id }) => ({ person: null, ...(of.get(id) === undefined ? {} : { automation: of.get(id)! }) }) });
    of.set("turn-1", "c1");
    fx.begin("An order came", { outside: true });
    expect(fx.life().cameFrom("t-kiwi")).toMatchObject({ origin: { kind: "outside" }, automation: "c1" });
    fx.begin("Another", { outside: true, thread: "t-plum", bot: "plum" });
    expect(fx.life().cameFrom("t-plum")).not.toHaveProperty("automation");
  });

  it("opens with the message, names who asked, and closes in silence with the answer", async () => {
    const fx = fixture();
    const turn = fx.begin("Book\n  the room");
    expect(fx.only()).toMatchObject({ status: "active", owes: "bot", owner: "kiwi", line: "line-kiwi-p_ana", title: "Book the room", quote: "Book\n  the room", person: "p_ana",
      requester: { kind: "person", ref: "p_ana" }, nextCheckAt: fx.now() + DAY });
    expect(fx.life().demandsOfTurn("t-kiwi")).toEqual([fx.only().id]);
    await fx.end(turn);
    expect(fx.open()).toEqual([]);
    expect(fx.only().status).toBe("done");
    expect(isQuiet(fx.only())).toBe(true);
    expect(fx.life().demandsOfTurn("t-kiwi")).toEqual([]);
    fx.sound();
  });

  it("hides a secret the message carried, and keeps the title short", () => {
    const fx = fixture(), key = `sk-proj-${"a1B2".repeat(12)}`;
    fx.begin(`Use ${key} to ${"do it ".repeat(60)}`);
    expect(JSON.stringify(fx.only())).not.toContain(key);
    expect(fx.only().title.length).toBeLessThanOrEqual(120);
  });

  it("waits for the person on an open card, and the answer goes on with the same demand", async () => {
    const fx = fixture(), turn = fx.begin("Order shirts");
    await fx.end(turn, cards());
    expect(fx.only()).toMatchObject({ status: "waiting", owes: "person", person: "p_ana", reason: "question", asked: 1, askedAt: fx.now() });
    fx.coordinator.answerRoot(turn, "Large");
    expect(fx.only()).toMatchObject({ status: "active", owes: "bot", reason: null, asked: 0, askedAt: null });
    await fx.tick();
    await fx.end(turn);
    expect(fx.only().status).toBe("done");
    expect(fx.life().demands.events(fx.only().id).map((event) => [event.kind, event.by.kind])).toEqual([["opened", "person"], ["asked", "bot"], ["answered", "person"], ["closed", "server"]]);
    fx.sound();
  });

  it("takes the person's next message as the answer once nothing else can take it, and not before", async () => {
    const fx = fixture(), turn = fx.begin("Order shirts");
    await fx.end(turn, cards());
    await fx.end(fx.begin("What time is it?"));
    expect(fx.all()).toHaveLength(2);
    fx.coordinator.releaseParked(turn, "The card it waited on was replaced or closed");
    expect(fx.open()).toMatchObject([{ title: "Order shirts", status: "waiting" }]);
    await fx.end(fx.begin("Large, please"));
    expect(fx.all()).toHaveLength(2);
    expect(fx.open()).toEqual([]);
    fx.sound();
  });

  it("goes on with the demand the caller names", async () => {
    const fx = fixture();
    await fx.end(fx.begin("Order shirts"), { ok: false, text: "limit" });
    const { id } = fx.only();
    fx.begin("Look at it again", { demand: id });
    expect(fx.life().demandsOfTurn("t-kiwi")).toEqual([id]);
    expect(fx.all()).toHaveLength(1);
  });

  it("stays open after a failure, stalls at the second in a row, and the same request takes it up again", async () => {
    const fx = fixture();
    await fx.end(fx.begin("Order shirts"), { ok: false, text: "boom" });
    expect(fx.only()).toMatchObject({ status: "active", reason: "failure", nextCheckAt: fx.now() + DAY });
    await fx.end(fx.begin("Order shirts"), { ok: false, text: "boom" });
    expect(fx.only()).toMatchObject({ status: "stalled", reason: "failure", nextCheckAt: null });
    await fx.end(fx.begin("Order shirts"));
    expect(fx.only()).toMatchObject({ status: "done", reason: null });
    fx.sound();
  });

  it("is cancelled by the person's Stop, with what it handed on, and only fails on the server's own", async () => {
    const fx = fixture(), turn = fx.begin("Order shirts");
    fx.hand(turn, "mango", "Find a shop");
    fx.coordinator.stopAwaitingDirect("t-kiwi");
    expect(fx.all().map((d) => d.status)).toEqual(["cancelled", "cancelled"]);
    fx.begin("Order hats", { thread: "t-2" });
    fx.coordinator.stopAwaitingDirect("t-2", "The turn could not start");
    expect(fx.open()).toMatchObject([{ title: "Order hats", status: "active", reason: "failure" }]);
    fx.sound();
  });

  it("is not there when the execution could not be written, and never keeps one from running", async () => {
    const broken = fixture({ lineOf: () => { throw new Error("no lines"); } });
    const turn = broken.begin("Order shirts");
    expect(broken.coordinator.node(turn)?.status).toBe("source");
    await broken.end(turn);
    expect(broken.coordinator.node(turn)?.status).toBe("completed");
    expect(broken.all()).toEqual([]);
    expect(broken.logged.join()).toMatch(/demand/);
    expect(broken.logged.join()).not.toMatch(/shirts/);
  });

  it("is written nowhere while the single line is off", async () => {
    const fx = fixture({ off: true });
    await fx.end(fx.begin("Order shirts"));
    expect(fx.life()).toBeUndefined();
  });

  it("belongs to the automation or the outside event that began it", () => {
    const fx = fixture({ who: () => ({ person: "p_author", automation: "r-1" }) });
    fx.begin("Every morning", { outside: true });
    expect(fx.only()).toMatchObject({ requester: { kind: "routine", ref: "r-1" }, person: "p_author", quote: "" });
  });
});

describe("work handed on", () => {
  it("opens a demand that is part of the one that waits, and the last part brings it back", async () => {
    const fx = fixture(), turn = fx.begin("Plan the trip");
    const one = fx.hand(turn, "mango", "Find a hotel"), two = fx.hand(turn, "lima", "Find a flight");
    const [trip, hotel, flight] = fx.all();
    expect(hotel).toMatchObject({ owner: "mango", title: "Find a hotel", requester: { kind: "bot", ref: "kiwi" }, person: "p_ana", status: "active" });
    expect(fx.life().demands.linksOf(trip!.id)).toEqual(expect.arrayContaining([{ from: hotel!.id, to: trip!.id, kind: "part" }, { from: flight!.id, to: trip!.id, kind: "part" }]));
    await fx.end(turn);
    expect(fx.life().demands.get(trip!.id)).toMatchObject({ status: "waiting", owes: "bot", reason: "depends" });
    await fx.tick();
    await fx.end(one.id);
    await fx.tick();
    expect(fx.life().demands.get(trip!.id)?.status).toBe("waiting");
    await fx.end(two.id);
    await fx.tick();
    expect(fx.life().demands.get(trip!.id)?.status).toBe("active");
    await fx.end(turn);
    expect(fx.open()).toEqual([]);
    fx.sound();
  });

  it("asks nothing back for a notice: whoever sent it does not wait", async () => {
    const fx = fixture(), turn = fx.begin("Tell them");
    fx.hand(turn, "mango", "We moved to Friday", "t-mango", { mode: "notify" });
    const [told, notice] = fx.all();
    expect(fx.life().demands.linksOf(told!.id)).toEqual([{ from: notice!.id, to: told!.id, kind: "related" }]);
    await fx.end(turn);
    expect(fx.life().demands.get(told!.id)?.status).toBe("done");
    fx.sound();
  });

  it("outlives an execution that expired: the part stays open, and so does what waits for it", async () => {
    const fx = fixture(), turn = fx.begin("Plan the trip");
    const part = fx.hand(turn, "mango", "Find a hotel");
    await fx.end(turn);
    await fx.tick();
    await fx.end(part.id, cards());
    await fx.tick(25 * HOUR); await fx.tick(60 * HOUR); await fx.tick();
    expect(fx.coordinator.node(part.id)).toMatchObject({ status: "failed", outcome: "expired" });
    const [trip, hotel] = fx.all();
    expect(hotel).toMatchObject({ status: "waiting", owes: "person", reason: "question" });
    await fx.end(turn);
    expect(fx.life().demands.get(trip!.id)).toMatchObject({ status: "waiting", reason: "depends" });
    fx.sound();
  });
});

describe("the line that a demand's work came from", () => {
  const CONTACT = { origin: "contact", id: "line-c" } as const, ITEM = { origin: "item", id: "line-i" } as const;
  const from = (lines: Record<string, RootLine>, asked: string[] = []) => fixture({ rootLine: (thread) => { asked.push(thread); return lines[thread] ?? null; } });
  const lines = (fx: ReturnType<typeof fixture>) => fx.all().map(({ rootLine }) => rootLine);

  it("is the one its tree began in, through a room and a third bot, never where the work was handed to", async () => {
    const asked: string[] = [], fx = from({ "t-kiwi": CONTACT, "t-room": ITEM, "t-lima": ITEM }, asked);
    const turn = fx.begin("Where is my order?", { outside: true });
    const room = fx.hand(turn, "mango", "Find the order", "t-room");
    await fx.tick();
    fx.hand(room.id, "lima", "Ask the carrier", "t-lima", {}, { botId: "mango", threadId: "t-room" });
    expect(lines(fx)).toEqual([CONTACT, CONTACT, CONTACT]);
    expect(new Set(asked)).toEqual(new Set(["t-kiwi"]));
    fx.sound();
  });

  it("is none for a person's own request, and for what it hands on", () => {
    const fx = from({ "t-mango": CONTACT }), turn = fx.begin("Plan the trip");
    fx.hand(turn, "mango", "Find a hotel");
    expect(lines(fx)).toEqual([null, null]);
    expect(fx.life().rootLineOf(turn)).toBeNull();
    expect(fx.life().rootLineOf("never-ran")).toBeUndefined();
  });

  it("goes with a woken turn into what it hands on, though that turn began elsewhere", async () => {
    const fx = from({ "t-kiwi": CONTACT }), turn = fx.begin("Where is my order?", { outside: true });
    const part = fx.hand(turn, "mango", "Find the order", "t-room");
    await fx.end(turn);
    await fx.tick();
    await fx.end(part.id, cards());
    fx.coordinator.releaseParked(part.id, "closed");
    const open = fx.open().find(({ owner }) => owner === "mango")!;
    fx.coordinator.beginTurn({ id: "woken", address: { botId: "mango", threadId: "t-room" }, brief: "Woken", level: "full", origin: { kind: "user", request: "" }, wakes: [open.id] } as never);
    expect(fx.life().rootLineOf("woken")).toEqual(CONTACT);
    const next = fx.hand("woken", "lima", "Ask the carrier", "t-lima", {}, { botId: "mango", threadId: "t-room" });
    expect(fx.all().find(({ owner }) => owner === "lima")?.rootLine).toEqual(CONTACT);
    expect(fx.life().rootLineOf(next.id)).toEqual(CONTACT);
    fx.sound();
  });

  it.each([
    ["a contact's before an item's", [ITEM, CONTACT], CONTACT],
    ["a group's before an item's", [ITEM, { origin: "group", id: "line-g" }], { origin: "group", id: "line-g" }],
    ["an item's before none", [null, ITEM], ITEM],
    ["one written before this was kept as a contact's", [ITEM, undefined], { origin: "contact", id: null }],
  ] as const)("is the most closed of several: %s", (_what, of, expected) => {
    const fx = from({}), { demands } = fx.life();
    const { id: _id, version: _version, createdAt: _created, updatedAt: _updated, closedAt: _closed, rootLine: _line, ...base } = (fx.begin("One"), fx.only());
    for (const rootLine of of) {
      const demand = demands.insert({ ...base, ...(rootLine === undefined ? {} : { rootLine }) }, { kind: "opened", at: fx.now(), by: { kind: "server" } });
      demands.addRun(demand.id, "several", "t-room");
    }
    expect(fx.life().rootLineOf("several")).toEqual(expected);
  });
});

describe("a goal", () => {
  const goal = { goalRunId: "goal-1", thread: "t-room", groupId: "g-1" };
  it("is one demand over all its steps and bots, and ends with the goal", async () => {
    const fx = fixture();
    await fx.end(fx.begin("Lead: plan it", goal));
    await fx.end(fx.begin("Step: write it", { ...goal, bot: "mango" }), { ok: false, text: "boom" });
    await fx.end(fx.begin("Lead: review it", goal));
    expect(fx.only()).toMatchObject({ owner: "kiwi", status: "active", reason: null });
    fx.life().goalEnded("t-room", "goal-1", "completed");
    expect(fx.only().status).toBe("done");
    fx.sound();
  });

  it.each([["needs-input", { status: "waiting", reason: "question" }], ["blocked", { status: "active", reason: "failure" }], ["stopped", { status: "cancelled" }]] as const)(
    "that ends %s leaves its demand so", async (status, left) => {
      const fx = fixture();
      await fx.end(fx.begin("Lead: plan it", goal));
      fx.life().goalEnded("t-room", "goal-1", status);
      expect(fx.only()).toMatchObject(left);
      fx.sound();
    });
});

describe("a session of work", () => {
  it("ends with its last demand, and a person's conversation never does", async () => {
    const fx = fixture();
    fx.sessions.add("t-order");
    await fx.end(fx.begin("New order", { thread: "t-order", outside: true }));
    expect(fx.only()).toMatchObject({ status: "done", line: "line-t-order", label: "Order", requester: { kind: "channel", ref: "line-t-order" } });
    expect(isQuiet(fx.only())).toBe(true);
    expect(fx.ended).toEqual(["t-order"]);
    await fx.end(fx.begin("Hello"));
    expect(fx.ended).toEqual(["t-order"]);
    fx.sound();
  });

  it("goes on while its short state still lists something, read once it is written", async () => {
    const fx = fixture();
    fx.sessions.add("t-order"); fx.writing.add("t-order");
    await fx.end(fx.begin("New order", { thread: "t-order", outside: true }));
    expect(fx.only().status).toBe("active");
    fx.pending.add("t-order"); fx.writing.clear();
    fx.life().wordsWritten("t-order");
    expect(fx.only()).toMatchObject({ status: "active", nextCheckAt: fx.now() + DAY });
    expect(fx.ended).toEqual([]);
    fx.pending.clear();
    await fx.end(fx.begin("Anything new?", { thread: "t-order", outside: true }));
    expect(fx.ended).toEqual([]);
    fx.sound();
  });

  it("is not settled by words written while a later turn of the same demand runs", async () => {
    const fx = fixture();
    fx.sessions.add("t-order"); fx.writing.add("t-order");
    await fx.end(fx.begin("New order", { thread: "t-order", outside: true }));
    const { id } = fx.only();
    fx.begin("New order, again", { thread: "t-order", outside: true, demand: id });
    fx.life().wordsWritten("t-order");
    expect(fx.only().status).toBe("active");
  });
});

describe("what is deleted", () => {
  it("takes the demands of that conversation alone", async () => {
    const fx = fixture();
    await fx.end(fx.begin("One", { thread: "t-1" }));
    fx.begin("Two", { thread: "t-2" });
    fx.life().threadGone("t-1");
    expect(fx.all().map((d) => d.title)).toEqual(["Two"]);
    fx.life().botGone("kiwi");
    expect(fx.all()).toEqual([]);
  });

  it("goes 30 days after it closed, and an open one stays", async () => {
    const fx = fixture();
    await fx.end(fx.begin("Closed", { thread: "t-1" }));
    await fx.end(fx.begin("Open", { thread: "t-2" }), cards());
    await fx.tick(31 * DAY);
    expect(fx.all().map((d) => d.title)).toEqual(["Open"]);
  });
});

describe("what waits for a person's yes", () => {
  const woken = (fx: ReturnType<typeof fixture>, ids: string[]) => {
    fx.coordinator.beginTurn({ id: "wake", address: { botId: "kiwi", threadId: "t-kiwi" }, brief: "[woken]", level: "full", origin: { kind: "user", request: "x" }, wakes: ids });
    return "wake";
  };

  it("stays so when the turn ends, and the answer brings it back to the bot", async () => {
    const fx = fixture();
    await fx.end(fx.begin("Book the room"), { ok: false, text: "limit" });
    const { id } = fx.only();
    const turn = woken(fx, [id]);
    fx.life().askedYes([id], "p_ana");
    await fx.end(turn);
    expect(fx.only()).toMatchObject({ status: "authorization", owes: "person", person: "p_ana", reason: null });
    fx.life().authorized([id], "p_ana");
    expect(fx.only()).toMatchObject({ status: "active", owes: "bot", nextCheckAt: fx.now(), idleWakes: 0 });
    expect(fx.life().why(id)).toBe("authorized");
    expect(fx.life().demands.events(id).at(-1)).toMatchObject({ kind: "authorized", by: { kind: "person", ref: "p_ana" } });
    fx.sound();
  });

  it("is the step of every demand of the turn that the bot owes, since the turn does not say which it was for", () => {
    const fx = fixture();
    const [a, b] = [fx.begin("One"), fx.begin("Two", { thread: "t-2" })];
    const [one, two] = fx.all();
    expect(fx.life().owed([one!.id, two!.id])).toEqual([one!.id, two!.id]);
    fx.life().askedYes([one!.id], "p_ana");
    expect(fx.life().owed([one!.id, two!.id])).toEqual([two!.id]);
    expect(fx.life().owed([one!.id]), "none is the bot's: it is for all of them").toEqual([one!.id]);
    expect([a, b]).toHaveLength(2);
  });

  it("is over once the person writes there again, and an answer to what is closed changes nothing", async () => {
    const fx = fixture();
    const first = fx.begin("Book the room");
    fx.life().askedYes([fx.only().id], "p_ana");
    await fx.end(first);
    await fx.end(fx.begin("Forget it, use the small one"));
    expect(fx.only().status).toBe("done");
    fx.life().authorized([fx.only().id], "p_ana");
    expect(fx.only().status).toBe("done");
    fx.sound();
  });

  it("waits for the person where only a card of theirs does it", async () => {
    const fx = fixture(), turn = fx.begin("Remove the old bot");
    fx.life().needsPerson([fx.only().id]);
    await fx.end(turn);
    expect(fx.only()).toMatchObject({ status: "waiting", owes: "person", reason: "question" });
    fx.sound();
  });
});

describe("a session someone cancelled", () => {
  it("owes nothing any more, though nothing was running in it", async () => {
    const fx = fixture();
    fx.sessions.add("t-kiwi");
    await fx.end(fx.begin("Order 7", { outside: true }), cards());
    expect(fx.only()).toMatchObject({ status: "waiting" });
    fx.life().sessionCancelled("t-kiwi", "p_op");
    await flush();
    expect(fx.only()).toMatchObject({ status: "cancelled", nextCheckAt: null });
    expect(fx.life().demands.events(fx.only().id).at(-1)).toMatchObject({ kind: "cancelled", by: { kind: "person", ref: "p_op" } });
    fx.life().sessionCancelled("t-kiwi", "p_op");
    expect(fx.ended).toEqual(["t-kiwi"]);
    fx.sound();
  });
});

describe("a contact who asked to get no more messages", () => {
  const owing = async () => {
    const fx = fixture();
    fx.sessions.add("t-kiwi");
    await fx.end(fx.begin("Order 7", { outside: true }), cards());
    const { id, version } = fx.only();
    fx.life().demands.update(id, version, { status: "waiting", owes: "bot", reason: "depends", nextCheckAt: fx.now() + DAY }, { kind: "updated", at: fx.now(), by: { kind: "server" } });
    return fx;
  };

  it("leaves what the bot owes them stopped for who answers, also as the session ends and after a fall in between", async () => {
    const fx = await owing();
    fx.life().askedToStop("t-kiwi", true);
    expect(fx.only()).toMatchObject({ status: "stalled", reason: "asked-to-stop", nextCheckAt: null });
    // Asked again, as after a fall before the session ended, and then the session ends.
    fx.life().askedToStop("t-kiwi", true);
    fx.life().sessionCancelled("t-kiwi", null);
    await flush();
    expect(fx.only()).toMatchObject({ status: "stalled", reason: "asked-to-stop" });
    expect(fx.life().demands.events(fx.only().id).filter(({ kind }) => kind === "stalled")).toHaveLength(1);
    await fx.tick(3 * DAY);
    expect(fx.only()).toMatchObject({ status: "stalled" });
    fx.sound();
  });

  it("cancels what the bot did not owe, saying why, and only when the session ends", async () => {
    const fx = fixture();
    fx.sessions.add("t-kiwi");
    await fx.end(fx.begin("Order 7", { outside: true }), cards());
    fx.life().askedToStop("t-kiwi", false);
    expect(fx.only()).toMatchObject({ status: "waiting" });
    fx.life().askedToStop("t-kiwi", true);
    expect(fx.only()).toMatchObject({ status: "cancelled", reason: "asked-to-stop", nextCheckAt: null });
    fx.sound();
  });

  it("stays stopped when what its execution still asked is answered", async () => {
    const fx = fixture(), turn = fx.begin("Order 7");
    await fx.end(turn, cards());
    const { id, version } = fx.only();
    fx.life().demands.update(id, version, { owes: "bot" }, { kind: "updated", at: fx.now(), by: { kind: "server" } });
    fx.life().askedToStop("t-kiwi", false);
    fx.coordinator.answerRoot(turn, "Large");
    expect(fx.only()).toMatchObject({ status: "stalled", reason: "asked-to-stop", nextCheckAt: null });
    fx.sound();
  });

  it("says so when it cannot mark what is owed, so the session is not ended over it, and marks it when asked again", async () => {
    const fx = await owing(), demands = fx.life().demands, write = demands.update;
    demands.update = () => { throw new Error("disk"); };
    expect(() => fx.life().askedToStop("t-kiwi", true)).toThrow("disk");
    demands.update = write;
    fx.life().askedToStop("t-kiwi", true);
    expect(fx.only()).toMatchObject({ status: "stalled", reason: "asked-to-stop" });
  });

  it("is not what a new execution goes on with, though its caller named it", async () => {
    const fx = await owing(), { id } = fx.only();
    fx.life().askedToStop("t-kiwi", false);
    fx.begin("Order 7 again", { demand: id });
    expect(fx.life().demands.get(id)).toMatchObject({ status: "stalled", reason: "asked-to-stop" });
    expect(fx.life().demands.runsOf(id)).toHaveLength(1);
    expect(fx.all()).toHaveLength(2);
    fx.sound();
  });

  it("is not what the next turn of the same goal goes on with", async () => {
    const fx = fixture();
    await fx.end(fx.begin("Order 7", { goalRunId: "goal-1" }));
    const { id, version } = fx.only();
    fx.life().demands.update(id, version, { status: "waiting", owes: "bot", reason: "depends", closedAt: undefined } as never, { kind: "reopened", at: fx.now(), by: { kind: "server" } });
    fx.life().askedToStop("t-kiwi", false);
    fx.begin("Order 7", { goalRunId: "goal-1" });
    expect(fx.life().demands.get(id)).toMatchObject({ status: "stalled", reason: "asked-to-stop" });
    expect(fx.life().demands.runsOf(id)).toHaveLength(1);
  });

  it("keeps saying why when another bot takes the conversation", async () => {
    const fx = await owing();
    fx.life().askedToStop("t-kiwi", false);
    fx.life().sessionPassed("t-kiwi", { kind: "server" });
    expect(fx.only()).toMatchObject({ status: "transferred", reason: "asked-to-stop" });
    fx.sound();
  });

  it("is cancelled all the same when a person ends the session, still saying why", async () => {
    const fx = await owing();
    fx.life().askedToStop("t-kiwi", false);
    fx.life().sessionCancelled("t-kiwi", "p_op");
    await flush();
    expect(fx.only()).toMatchObject({ status: "cancelled", reason: "asked-to-stop" });
    fx.sound();
  });
});

describe("a session whose conversation another bot took over", () => {
  const passed = () => {
    const from = new Map<string, string>(), fx = fixture({ passedFrom: (thread) => from.get(thread) ?? null });
    fx.sessions.add("t-kiwi");
    return { ...fx, take: (thread: string, of: string) => { fx.sessions.add(thread); from.set(thread, of); } };
  };
  const change = (fx: ReturnType<typeof passed>, patch: object) => { const demand = fx.only(); fx.life().write.change(demand, patch, "updated", { kind: "server" }); };

  it("ends what it owed as passed on, and what the other bot opens goes on from it with its date and the questions already asked", async () => {
    const fx = passed();
    await fx.end(fx.begin("Order 7", { outside: true }), cards());
    change(fx, { dueAt: 5_000, asked: 2, askedAt: 4_000 });
    const [old] = fx.all();
    fx.life().sessionPassed("t-kiwi", { kind: "bot", ref: "kiwi" });
    expect(fx.only()).toMatchObject({ status: "transferred", reason: null, nextCheckAt: null, closedAt: fx.now() });
    expect(fx.life().demands.events(old!.id).at(-1)).toMatchObject({ kind: "transferred", by: { kind: "bot", ref: "kiwi" } });
    fx.take("t-lime", "t-kiwi");
    const turn = fx.begin("Order 7", { outside: true, bot: "lime", thread: "t-lime" });
    const [next] = fx.open();
    expect(next).toMatchObject({ owner: "lime", status: "active", dueAt: 5_000, asked: 2, askedAt: 4_000 });
    expect(fx.life().demands.linksOf(next!.id)).toEqual([{ from: next!.id, to: old!.id, kind: "continues" }]);
    await fx.end(turn);
    await fx.end(fx.begin("Another matter", { outside: true, bot: "lime", thread: "t-lime" }));
    expect(fx.all().find(({ title }) => title === "Another matter")).toMatchObject({ dueAt: null, asked: 0 });
    fx.sound();
  });

  it("goes on from the earliest date and the most questions of all that it owed", async () => {
    const fx = passed();
    await fx.end(fx.begin("One", { outside: true }), cards());
    change(fx, { dueAt: 9_000, asked: 1 });
    await fx.end(fx.begin("Two", { outside: true }), cards("card-2"));
    const two = fx.all().find(({ title }) => title === "Two")!;
    fx.life().write.change(two, { dueAt: 7_000, asked: 3 }, "updated", { kind: "server" });
    fx.life().sessionPassed("t-kiwi", { kind: "server" });
    fx.take("t-lime", "t-kiwi");
    fx.begin("One", { outside: true, bot: "lime", thread: "t-lime" });
    expect(fx.open()).toMatchObject([{ dueAt: 7_000, asked: 3 }]);
    expect(fx.life().demands.linksOf(fx.open()[0]!.id)).toHaveLength(2);
    fx.sound();
  });

  it("keeps what waits for work handed on until its result, and the turn that passed it on opens nothing again", async () => {
    const fx = passed(), turn = fx.begin("Weigh the crate", { outside: true }), child = fx.hand(turn, "pear", "Weigh it");
    fx.life().sessionPassed("t-kiwi", { kind: "bot", ref: "kiwi" });
    expect(fx.all().map(({ status }) => status)).not.toContain("transferred");
    expect(child).toBeDefined();
    const other = passed(), asked = other.begin("Pass me on", { outside: true });
    other.life().sessionPassed("t-kiwi", { kind: "bot", ref: "kiwi" });
    await other.end(asked);
    expect(other.only()).toMatchObject({ status: "transferred" });
    other.sound();
  });
});

describe("work handed on that waits for the person (P14)", () => {
  /** kiwi hands plum a piece, and plum asks. */
  const asks = async (more: Parameters<typeof fixture>[0] = {}) => {
    const fx = fixture({ level: "ask", ...more }), root = fx.begin("Order shirts"), part = fx.hand(root, "plum", "Pick the size");
    await fx.tick();
    await fx.end(part!.id, cards());
    await fx.end(root);
    return { ...fx, part: part!.id, of: () => fx.life().demands.demandsOfRun(part!.id)[0]! };
  };

  it("is reminded of once: the reminder is the next question of its demand, which asks no sooner than its space after it", async () => {
    const fx = await asks(), at = fx.now();
    expect(fx.of()).toMatchObject({ status: "waiting", owes: "person", asked: 1, nextCheckAt: at + DAY });
    await fx.tick(DAY + 1);
    await fx.tick();
    expect(fx.reminded).toEqual([fx.part]);
    expect(fx.of()).toMatchObject({ status: "waiting", asked: 2, askedAt: fx.now(), nextCheckAt: fx.now() + 3 * DAY });
    expect(fx.life().free(fx.of()), "while it waits there, its demand asks nothing").toBe(false);
    await fx.tick(2 * DAY + 1);
    expect(fx.coordinator.node(fx.part)).toMatchObject({ status: "failed", outcome: "expired" });
    expect(fx.of(), "it closed, and the next question keeps its date").toMatchObject({ status: "waiting", asked: 2, nextCheckAt: at + 4 * DAY + 1 });
    fx.sound();
  });

  it("holds the next question by their quiet hours, and is not reminded of past the most a bot asks, but still closes", async () => {
    const quiet = await asks({ quietUntil: (_person, at) => at + HOUR });
    await quiet.tick(DAY + 1);
    expect(quiet.of().nextCheckAt).toBe(quiet.now() + 3 * DAY + HOUR);
    for (const max of [0, 1]) {
      const fx = await asks({ followUps: () => ({ max, days: [1, 3, 3] }) });
      await fx.tick(DAY + 1);
      expect([max, fx.reminded, fx.of().asked]).toEqual([max, [], 1]);
      await fx.tick(2 * DAY + 1);
      expect(fx.coordinator.node(fx.part)).toMatchObject({ outcome: "expired" });
    }
  });

  it("with no demand is reminded of and closes as ever", async () => {
    const fx = fixture({ off: true, level: "ask" }), root = fx.begin("Order shirts"), part = fx.hand(root, "plum", "Pick the size")!.id;
    await fx.tick();
    await fx.end(part, cards());
    await fx.end(root);
    await fx.tick(DAY + 1);
    await fx.tick();
    expect(fx.reminded).toEqual([part]);
    await fx.tick(2 * DAY + 1);
    expect(fx.coordinator.node(part)).toMatchObject({ status: "failed", outcome: "expired" });
  });
});

describe("a turn that a restart cut and that runs again", () => {
  /** What `left` wrote as the bot in the turn that was cut, and the turn that runs again, still to end. */
  const rerun = async (left: (fx: ReturnType<typeof fixture>, demand: Demand) => void) => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-demand-rerun-"));
    dirs.push(dataDir);
    const one = fixture({ dataDir }), run = one.begin("Order shirts");
    await one.tick(1_000);
    left(one, one.only());
    one.coordinator.close();
    const two = fixture({ dataDir, before: 1 });
    await two.tick(HOUR);
    expect(two.coordinator.node(run)).toMatchObject({ status: "running", restarts: 1 });
    return { ...two, run };
  };
  const says = (patch: DemandPatch) => (fx: ReturnType<typeof fixture>, demand: Demand) => {
    const { write } = fx.life();
    write.declare(write.change(demand, patch, "updated", { kind: "bot", ref: "kiwi" }), patch.asked === 1 || undefined);
  };
  const question = (fx: { now(): number }): DemandPatch => ({ status: "waiting", owes: "person", asked: 1, askedAt: fx.now(), need: "the size", nextCheckAt: fx.now() + 2 * DAY });

  it("keeps the question, asked once and with its date", async () => {
    let asked: DemandPatch = {};
    const fx = await rerun((one, demand) => { asked = question(one); says(asked)(one, demand); });
    expect(fx.only()).toMatchObject(asked);
    await fx.end(fx.run);
    expect(fx.only()).toMatchObject(asked);
    fx.sound();
  });

  it("keeps the wait for someone outside, and what the bot still owes on a date", async () => {
    for (const patch of [{ status: "waiting", owes: "outside", need: "the parcel" }, { need: "look at the price" }] satisfies DemandPatch[]) {
      const at = fixture().now() + 3 * DAY, fx = await rerun(says({ ...patch, nextCheckAt: at }));
      await fx.end(fx.run);
      expect(fx.only()).toMatchObject({ status: "active", owes: "bot", ...patch, nextCheckAt: at });
      fx.sound();
    }
  });

  it("goes by what it says itself, by the answer that came before the restart, and closes what nothing was left for", async () => {
    const said = await rerun((one, demand) => { says(question(one))(one, demand); });
    says({ status: "active", owes: "bot", asked: 0, askedAt: null, nextCheckAt: said.now() + DAY })(said, said.only());
    await said.end(said.run);
    expect(said.only()).toMatchObject({ status: "active", owes: "bot", nextCheckAt: said.now() + DAY });

    const answered = await rerun((one, demand) => { one.life().needsPerson([demand.id]); one.life().personWrote("t-kiwi", "p_ana"); });
    await answered.end(answered.run);
    expect(answered.only()).toMatchObject({ status: "done" });

    const left = await rerun((one, demand) => { one.life().needsPerson([demand.id]); });
    await left.end(left.run);
    expect(left.only()).toMatchObject({ status: "waiting", owes: "person", reason: "question", asked: 1 });

    const nothing = await rerun(() => {});
    await nothing.end(nothing.run);
    expect(nothing.only()).toMatchObject({ status: "done" });
  });
});
