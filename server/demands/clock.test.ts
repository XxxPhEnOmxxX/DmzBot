// The server wakes the bot when a demand is due (2026-12-27-81, P5): through the real coordinator, on a fake clock.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Demand, DemandPatch, NewDemand } from "../../shared/demands.ts";
import type { CoordinatorHost, HostTurnResult } from "../coordinator.ts";
import { RuntimeCoordinator } from "../runtime-coordinator.ts";
import { createDemandClock, type DemandClockDeps, WAKE_RETRY_MS } from "./clock.ts";
import { checkDemands } from "./invariants.ts";
import { type DemandLifecycle, type DemandLifecycleDeps, openDemandLifecycle } from "./lifecycle.ts";

const HOUR = 60 * 60_000, DAY = 24 * HOUR, START = 1_800_000_000_000;
const dirs: string[] = [], closes: Array<() => void> = [];
beforeEach(() => { vi.useFakeTimers({ now: START, toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] }); });
afterEach(() => { for (const close of closes.splice(0)) close(); vi.useRealTimers(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const folder = () => { const dir = mkdtempSync(join(tmpdir(), "dmz-demand-clock-")); dirs.push(dir); return dir; };
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function fixture({ dataDir = ":memory:", life: lifeDeps = {}, ...more }: Partial<DemandClockDeps> & { dataDir?: string; life?: Partial<DemandLifecycleDeps> } = {}) {
  let life!: DemandLifecycle, ids = 0;
  const logged: string[] = [], started: { bot: string; thread: string; prompt: string; demands: string[]; run: string }[] = [];
  const paused = new Set<string>(), heldLines = new Map<string, "paused" | "taken">(), gone = new Set<string>(), live = new Map<string, string>(), told: string[] = [];
  let places = 20, refuse: Error | null = null;
  const host = {
    validate: () => undefined, busy: () => false, park: () => {}, report: () => {}, changed: () => {}, names: () => ({ requester: "Ana", assignee: "Kiwi", person: "Ana" }),
    leadOf: () => false, levelOf: () => ({ level: "full" }), run: () => new Promise(() => {}),
  } as unknown as CoordinatorHost;
  const clock = { poke: () => {} } as { poke(): void; stop?(): void };
  const coordinator = new RuntimeCoordinator({
    dataDir, host, now: Date.now, log: () => {},
    demands: (runtime) => (life = openDemandLifecycle(runtime, {
      now: Date.now, who: ({ origin }) => ({ person: origin.kind === "person" ? "p_ana" : null }),
      lineOf: ({ bot, thread }) => ({ id: `line-${bot}-${thread}`, label: "", session: false }),
      rootLine: () => null, words: { writing: () => false, pending: () => false }, conversationLost: () => false, sessionDone: () => {}, log: (line) => { logged.push(line); }, changed: () => { clock.poke(); }, ...lifeDeps,
    })),
  });
  const begin = (bot: string, thread: string, brief: string, wakes?: string[]) => {
    const id = `turn-${++ids}-${Date.now()}`;
    coordinator.beginTurn({ id, address: { botId: bot, threadId: thread }, brief, level: "full", origin: { kind: "user", request: brief }, ...(wakes ? { wakes } : {}) });
    live.set(thread, id);
    return id;
  };
  const start = () => {
    const made = createDemandClock({
      demands: life.demands, nextAsk: life.nextAsk, postpone: life.postpone, free: life.free, why: life.why, stop: life.halt, failed: life.wakeFailed, now: Date.now,
      held: (bot) => paused.has(bot), heldLine: (line) => heldLines.get(line) ?? null, may: ({ person }) => person === null || !gone.has(person),
      place: ({ line }) => ({ thread: line!.split("-").slice(2).join("-") }), busy: (_bot, { thread }) => live.has(thread), full: () => live.size >= places,
      waiting: ({ id }) => { told.push(id); },
      start: async (bot, { thread }, prompt, demands) => { if (refuse) throw refuse; const ids = demands.map(({ id }) => id); started.push({ bot, thread, prompt, demands: ids, run: begin(bot, thread, "wake", ids) }); },
      waits: (error) => (error as { code?: string }).code === "held", log: (line) => { logged.push(line); }, ...more,
    });
    Object.assign(clock, made);
    closes.push(() => { made.stop(); });
    return made;
  };
  const end = async (thread: string, result: Partial<HostTurnResult> = {}) => {
    const run = live.get(thread)!;
    live.delete(thread);
    coordinator.endTurn(run, { ok: true, text: "Done.", ...result });
    await flush();
  };
  const open = (title: string, more: Partial<NewDemand> = {}, thread = "t1"): Demand => {
    const made = life.demands.insert({
    line: `line-kiwi-${thread}`, owner: "kiwi", unit: null, requester: { kind: "person", ref: "p_ana" }, origin: { kind: "person", source: "chat", quote: title }, owes: "bot", person: "p_ana",
    title, need: "", label: "", status: "active", reason: null, urgent: false, dueAt: null, nextCheckAt: Date.now() + HOUR, asked: 0, askedAt: null, idleWakes: 0, quote: title, evidence: "", ...more,
  }, { kind: "opened", at: Date.now(), by: { kind: "server" } });
    life.demands.addRun(made.id, `opened-${made.id}`, thread);
    return made;
  };
  const waits = { status: "waiting", owes: "outside" } as const;
  const get = (demand: Demand) => life.demands.get(demand.id)!;
  const patch = (demand: Demand, change: DemandPatch) => life.demands.update(demand.id, get(demand).version, change, { kind: "updated", at: Date.now(), by: { kind: "server" } });
  const pass = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await flush(); };
  const sound = () => { expect(checkDemands(life.demands)).toEqual([]); expect(logged).toEqual([]); };
  return { coordinator, begin, start, end, open, waits, get, patch, pass, sound, started, paused, heldLines, gone, live, told, logged, life: () => life,
    set places(n: number) { places = n; }, set refuse(error: Error | null) { refuse = error; } };
}

describe("a demand that is due", () => {
  it("starts one turn of its bot, in its line, and is looked at again a day later when nobody says when", async () => {
    const fx = fixture(), demand = fx.open("Book the room", fx.waits);
    fx.start();
    await fx.pass(HOUR - 1_000);
    expect(fx.started).toEqual([]);
    await fx.pass(2_000);
    expect(fx.started).toMatchObject([{ bot: "kiwi", thread: "t1", demands: [demand.id] }]);
    expect(fx.started[0]!.prompt).toContain(demand.id);
    expect(fx.get(demand)).toMatchObject({ status: "waiting", owes: "outside", idleWakes: 1 });
    await fx.pass(5 * HOUR);
    expect(fx.started, "it has a live execution").toHaveLength(1);
    await fx.end("t1");
    expect(fx.get(demand).nextCheckAt).toBe(Date.now() + DAY);
    await fx.pass(DAY + 1_000);
    expect(fx.started).toHaveLength(2);
    fx.sound();
  });

  it("goes with the others of its line, ten at most, the urgent and the soonest due first; another line has its own turn", async () => {
    const fx = fixture();
    const twelve = Array.from({ length: 12 }, (_, n) => fx.open(`Item ${n}`, fx.waits));
    fx.patch(twelve[11]!, { urgent: true });
    fx.patch(twelve[10]!, { dueAt: START + DAY });
    for (let n = 0; n < 5; n++) fx.open(`Other ${n}`, fx.waits, "t2");
    fx.start();
    await fx.pass(HOUR + 1_000);
    expect(fx.started.map(({ thread, demands }) => [thread, demands.length])).toEqual([["t1", 10], ["t2", 5]]);
    expect(fx.started[0]!.demands.slice(0, 2)).toEqual([twelve[11]!.id, twelve[10]!.id]);
    await fx.end("t1");
    await fx.pass(WAKE_RETRY_MS);
    expect(fx.started.map(({ thread, demands }) => [thread, demands.length])).toEqual([["t1", 10], ["t2", 5], ["t1", 2]]);
    fx.sound();
  });

  it("shares a turn only with what is for the same person and came the same way: no turn acts for two", async () => {
    const fx = fixture(), ana = fx.open("Ana's", fx.waits), bob = fx.open("Bob's", { ...fx.waits, person: "p_bob" }), mail = fx.open("From a webhook", { ...fx.waits, origin: { kind: "outside", source: "webhook" } });
    const again = fx.open("Ana's too", fx.waits);
    fx.start();
    await fx.pass(HOUR + 1_000);
    for (const _ of [1, 2]) { await fx.end("t1"); await fx.pass(WAKE_RETRY_MS); }
    expect(fx.started.map(({ demands }) => demands)).toEqual([[ana.id, again.id], [bob.id], [mail.id]]);
  });

  it("gives each run that has its own conversation a turn there, though they are of one routine and one line", async () => {
    const fx = fixture(), of = (id: string) => ({ ...fx.waits, origin: { kind: "routine", source: "routine", ref: "r-1" } as const, run: { id, thread: `t-${id}` } });
    const first = fx.open("Check", of("a")), second = fx.open("Check", of("b"));
    fx.start();
    await fx.pass(HOUR + 1_000);
    await fx.end("t1"); await fx.pass(WAKE_RETRY_MS);
    expect(fx.started.map(({ demands }) => demands)).toEqual([[first.id], [second.id]]);
    fx.sound();
  });

  it("waits while its bot or its line is held, and wakes when that ends", async () => {
    const fx = fixture(), demand = fx.open("Book", fx.waits);
    fx.paused.add("kiwi");
    const clock = fx.start();
    await fx.pass(2 * HOUR);
    fx.paused.clear(); fx.heldLines.set(demand.line!, "paused"); clock.poke();
    await fx.pass(HOUR);
    fx.heldLines.set(demand.line!, "taken");
    await fx.pass(HOUR);
    expect(fx.started).toEqual([]);
    fx.heldLines.clear(); clock.poke();
    await fx.pass(0);
    expect(fx.started).toHaveLength(1);
    fx.sound();
  });

  it("waits for a place, and those that wait go by urgency, then by due date", async () => {
    const fx = fixture();
    fx.places = 0;
    const plain = fx.open("Plain", fx.waits, "t1"), soon = fx.open("Soon", { ...fx.waits, dueAt: START + DAY }, "t2"), urgent = fx.open("Urgent", { ...fx.waits, urgent: true }, "t3");
    fx.start();
    await fx.pass(HOUR + 1_000);
    expect(fx.started).toEqual([]);
    expect(new Set(fx.told)).toEqual(new Set([plain.id, soon.id, urgent.id]));
    for (const thread of ["t3", "t2", "t1"]) {
      fx.places = 1;
      await fx.pass(WAKE_RETRY_MS);
      expect(fx.started.at(-1)!.thread).toBe(thread);
      await fx.end(thread);
    }
  });

  it("is not woken by date while what it depends on is open, and is at once when that closes", async () => {
    const fx = fixture(), first = fx.open("First", { ...fx.waits, nextCheckAt: START + 9 * DAY }, "t9"), then = fx.open("Then", { status: "waiting", owes: "bot", reason: "depends" });
    fx.life().demands.link(then.id, first.id, "depends", { kind: "linked", at: START, by: { kind: "server" } });
    fx.start();
    await fx.pass(2 * DAY);
    expect(fx.started).toEqual([]);
    fx.life().halt(fx.get(first), "access");
    await fx.pass(HOUR);
    expect(fx.started, "a stalled one is still open").toEqual([]);
    fx.coordinator.beginTurn({ id: "last", address: { botId: "kiwi", threadId: "t9" }, brief: "x", level: "full", demand: first.id });
    fx.coordinator.endTurn("last", { ok: true, text: "Done." });
    await fx.pass(0);
    expect(fx.started.map(({ demands }) => demands)).toEqual([[then.id]]);
    expect(fx.started[0]!.prompt).toMatch(/waited for is closed/);
  });

  it("stalls when the person it is for is gone, with no turn", async () => {
    const fx = fixture(), demand = fx.open("Book", fx.waits);
    fx.gone.add("p_ana");
    fx.start();
    await fx.pass(HOUR + 1_000);
    expect(fx.started).toEqual([]);
    expect(fx.get(demand)).toMatchObject({ status: "stalled", reason: "access", nextCheckAt: null });
    fx.sound();
  });
});

describe("a wake that changes nothing", () => {
  it("is the last at the third in a row", async () => {
    const fx = fixture(), demand = fx.open("Watch", fx.waits);
    fx.start();
    await fx.pass(HOUR + 1_000);
    for (const wakes of [1, 2]) {
      await fx.end("t1");
      expect(fx.get(demand)).toMatchObject({ status: "waiting", idleWakes: wakes });
      await fx.pass(DAY + 1_000);
    }
    await fx.end("t1");
    expect(fx.get(demand)).toMatchObject({ status: "stalled", reason: "limit", nextCheckAt: null });
    await fx.pass(9 * DAY);
    expect(fx.started).toHaveLength(3);
    fx.sound();
  });

  it("starts the count again once one changes something", async () => {
    const fx = fixture(), demand = fx.open("Ask", fx.waits);
    fx.start();
    await fx.pass(HOUR + 1_000);
    await fx.end("t1");
    await fx.pass(DAY + 1_000);
    await fx.end("t1", { cards: { question: "Which?", ids: ["c1"] } });
    expect(fx.get(demand)).toMatchObject({ status: "waiting", reason: "question", idleWakes: 0 });
  });
});

describe("a wake and a person", () => {
  it("is one turn when the answer comes first, and that turn has the demand", async () => {
    const fx = fixture(), demand = fx.open("Order shirts", { status: "waiting", owes: "person", reason: "question", asked: 1, askedAt: START });
    fx.start();
    await fx.pass(HOUR - 1);
    const run = fx.begin("kiwi", "t1", "Large");
    await fx.pass(HOUR);
    expect(fx.started).toEqual([]);
    expect(fx.life().demands.demandsOfRun(run).map(({ id }) => id)).toEqual([demand.id]);
    expect(fx.get(demand)).toMatchObject({ status: "active", idleWakes: 0 });
    fx.sound();
  });

  it("is one turn when the person writes in it: what waited for the answer is taken up", async () => {
    const fx = fixture(), demand = fx.open("Order shirts", { status: "waiting", owes: "person", reason: "question", asked: 1, askedAt: START - DAY });
    fx.start();
    await fx.pass(HOUR + 1_000);
    fx.life().personWrote("t1", "p_bob");
    expect(fx.get(demand).status, "not theirs to answer").toBe("waiting");
    fx.life().personWrote("t1", "p_ana");
    expect(fx.get(demand)).toMatchObject({ status: "active", owes: "bot", idleWakes: 0 });
    await fx.end("t1");
    expect(fx.get(demand).status).toBe("done");
    fx.sound();
  });

  it("is one turn when an answer kept elsewhere wakes it as it falls due", async () => {
    const fx = fixture(), demand = fx.open("Order shirts", fx.waits);
    fx.start();
    await fx.pass(HOUR - 1);
    fx.life().wakeNow(demand.id, "answer");
    await fx.pass(HOUR);
    expect(fx.started).toHaveLength(1);
    expect(fx.started[0]!.prompt).toMatch(/answer/);
  });

  it("forgets why it was due once a turn of someone took it up", async () => {
    const fx = fixture(), demand = fx.open("Order shirts", { status: "waiting", owes: "person", reason: "question", asked: 1, askedAt: START });
    fx.life().wakeNow(demand.id, "answer");
    fx.begin("kiwi", "t1", "Large");
    expect(fx.life().why(demand.id)).toBeUndefined();
  });

  it("stopped by the person ends the turn and owes the rest as before", async () => {
    const fx = fixture(), demand = fx.open("Book", fx.waits);
    fx.start();
    await fx.pass(HOUR + 1_000);
    fx.coordinator.cancelDirect("t1");
    expect(fx.get(demand)).toMatchObject({ status: "waiting", nextCheckAt: expect.any(Number) });
  });

  it("is in every demand of the turn when it hands work on", async () => {
    const fx = fixture(), one = fx.open("One"), two = fx.open("Two");
    fx.start();
    await fx.pass(HOUR + 1_000);
    const { run } = fx.started[0]!;
    fx.coordinator.enqueue({ botId: "kiwi", threadId: "t1" }, run, undefined, { botId: "mango", threadId: "t-mango" }, "Find it", {});
    await fx.end("t1");
    for (const demand of [one, two]) expect(fx.get(demand)).toMatchObject({ status: "waiting", reason: "depends" });
    fx.sound();
  });
});

describe("a stop of the server", () => {
  it("before the turn began wakes it once on return, and after does not repeat it", async () => {
    const dataDir = folder();
    const one = fixture({ dataDir, start: () => new Promise(() => {}) }), demand = one.open("Book", one.waits);
    const clock = one.start();
    await one.pass(HOUR + 1_000);
    clock.stop(); one.coordinator.close();

    const two = fixture({ dataDir });
    const second = two.start();
    await two.pass(0);
    expect(two.started.map(({ demands }) => demands)).toEqual([[demand.id]]);
    second.stop(); two.coordinator.close();

    const three = fixture({ dataDir });
    three.start();
    await three.pass(HOUR);
    expect(three.started).toEqual([]);
  });

  it("of ten days wakes each demand once", async () => {
    const fx = fixture(), demand = fx.open("Book", { ...fx.waits, nextCheckAt: START + HOUR });
    vi.setSystemTime(START + 10 * DAY);
    fx.start();
    await fx.pass(0);
    await fx.end("t1");
    await fx.pass(HOUR);
    expect(fx.started).toHaveLength(1);
    expect(fx.get(demand).idleWakes).toBe(1);
  });
});

describe("a turn the server refuses", () => {
  it("is asked for again, and counts as a failure of the demand when it never starts", async () => {
    const fx = fixture(), demand = fx.open("Book", fx.waits);
    fx.refuse = new Error("no engine");
    fx.start();
    await fx.pass(2 * HOUR);
    expect(fx.get(demand)).toMatchObject({ status: "waiting", reason: "failure" });
    expect(fx.logged.join(" ")).not.toContain("Book");
    await fx.pass(DAY + 2 * HOUR);
    expect(fx.get(demand)).toMatchObject({ status: "stalled", reason: "failure" });
  });

  it("waits however long when what refuses it is a pause", async () => {
    const fx = fixture(), demand = fx.open("Book", fx.waits);
    fx.refuse = Object.assign(new Error("held"), { code: "held" });
    fx.start();
    await fx.pass(3 * DAY);
    expect(fx.get(demand).reason).toBeNull();
    fx.refuse = null;
    await fx.pass(HOUR);
    expect(fx.started).toHaveLength(1);
  });
});

describe("a person who owes the step", () => {
  const owes = { status: "waiting", owes: "person", reason: "question", asked: 1, askedAt: START, nextCheckAt: START + DAY } as const;
  const asks = async (fx: ReturnType<typeof fixture>, ms: number, thread = "t1") => { await fx.pass(ms); if (fx.live.has(thread)) await fx.end(thread, { text: "Any news?" }); };

  it("is asked three times in all, one, three and three days apart, and then the demand stalls", async () => {
    const fx = fixture(), demand = fx.open("Order shirts", owes);
    fx.start();
    await asks(fx, DAY + 1_000);
    expect(fx.get(demand)).toMatchObject({ status: "waiting", asked: 2, askedAt: Date.now(), nextCheckAt: Date.now() + 3 * DAY, idleWakes: 0 });
    await asks(fx, 3 * DAY - HOUR);
    expect(fx.started).toHaveLength(1);
    await asks(fx, HOUR + 1_000);
    expect(fx.get(demand)).toMatchObject({ asked: 3, nextCheckAt: Date.now() + 3 * DAY });
    await asks(fx, 3 * DAY + 1_000);
    expect(fx.started).toHaveLength(2);
    expect(fx.get(demand)).toMatchObject({ status: "stalled", reason: "no-answer", owes: "person", nextCheckAt: null });
    expect(fx.life().demands.events(demand.id).at(-1)).toMatchObject({ kind: "stalled", by: { kind: "server" } });
    fx.sound();
  });

  it("does not hear a question that did not leave: a turn that failed counts none", async () => {
    const fx = fixture(), demand = fx.open("Order shirts", owes);
    fx.start();
    await fx.pass(DAY + 1_000);
    await fx.end("t1", { ok: false, text: "boom" });
    expect(fx.get(demand)).toMatchObject({ status: "waiting", reason: "failure", asked: 1, askedAt: START });
    fx.sound();
  });

  it("is not asked in their quiet hours: it leaves at their end, and the space counts from there", async () => {
    const end = START + DAY + 9 * HOUR, fx = fixture({ life: { quietUntil: (_person, at) => (at >= START + DAY - HOUR && at < end ? end : null) } });
    const demand = fx.open("Order shirts", owes), work = fx.open("Look at the stock", { ...fx.waits, nextCheckAt: START + DAY });
    fx.start();
    await fx.pass(DAY + 1_000);
    expect(fx.started.map(({ demands }) => demands), "the work goes on").toEqual([[work.id]]);
    await fx.end("t1");
    expect(fx.get(demand)).toMatchObject({ asked: 1, nextCheckAt: end });
    await asks(fx, 9 * HOUR);
    expect(fx.get(demand)).toMatchObject({ asked: 2, nextCheckAt: Date.now() + 3 * DAY });
    expect(Date.now()).toBeGreaterThanOrEqual(end);
    fx.sound();
  });

  it("is asked nothing more by a bot set so: the demand stalls with no turn", async () => {
    const fx = fixture({ life: { followUps: () => ({ max: 0, days: [] }) } }), demand = fx.open("Order shirts", owes);
    fx.start();
    await fx.pass(DAY + 1_000);
    expect(fx.started).toEqual([]);
    expect(fx.get(demand)).toMatchObject({ status: "stalled", reason: "no-answer" });
    fx.sound();
  });

  it("is asked at once when the time passed long ago, on a clock that moves while it is read", async () => {
    let ticks = 0;
    const fx = fixture({ now: () => Date.now() + ticks++, life: { now: () => Date.now() + ticks++ } }), demand = fx.open("Order shirts", { ...owes, askedAt: START - 10 * DAY, nextCheckAt: START });
    fx.start();
    await fx.pass(1);
    expect(fx.started).toHaveLength(1);
    expect(fx.get(demand).version, "opened and woken").toBe(2);
  });

  it("is asked about three demands of theirs in one message", async () => {
    const fx = fixture(), three = ["Shirts", "Caps", "Socks"].map((title) => fx.open(title, owes));
    fx.start();
    await asks(fx, DAY + 1_000);
    expect(fx.started).toHaveLength(1);
    expect(fx.started[0]!.demands).toHaveLength(3);
    expect(fx.started[0]!.prompt).toContain("one short message");
    for (const one of three) expect(fx.get(one).asked).toBe(2);
    fx.sound();
  });

  it("has one question at a time where only one can be answered; the others wait and count none, and other work goes on", async () => {
    const fx = fixture({ oneAtATime: () => true });
    const [first, second] = [fx.open("Shirts", { ...owes, askedAt: START - 1 }), fx.open("Caps", owes)];
    const work = fx.open("Look at the stock", { ...fx.waits, nextCheckAt: START + DAY });
    fx.start();
    await asks(fx, DAY + 1_000);
    expect(new Set(fx.started.flatMap(({ demands }) => demands))).toEqual(new Set([second.id, work.id]));
    expect([fx.get(first).asked, fx.get(second).asked]).toEqual([1, 2]);
    fx.patch(work, { status: "cancelled", nextCheckAt: null });
    for (let n = 0; n < 2; n++) await asks(fx, 3 * DAY + 1_000);
    expect(fx.get(second)).toMatchObject({ status: "stalled", asked: 3 });
    await asks(fx, WAKE_RETRY_MS);
    expect(fx.get(first).asked, "its turn came").toBe(2);
    fx.sound();
  });

  it("starts the count over with any word of theirs, also for what else they were asked there", async () => {
    const fx = fixture(), one = fx.open("Shirts", { ...owes, asked: 2 }), other = fx.open("Caps", { ...owes, asked: 3 });
    fx.start();
    await fx.pass(HOUR);
    fx.begin("kiwi", "t1", "the blue ones");
    const [taken, left] = [fx.get(one), fx.get(other)].sort((a, b) => a.status.localeCompare(b.status));
    expect(taken).toMatchObject({ status: "active", owes: "bot", asked: 0 });
    expect(left).toMatchObject({ status: "waiting", owes: "person", asked: 0, askedAt: Date.now(), nextCheckAt: Date.now() + DAY });
    await fx.end("t1");
    fx.sound();
  });

  it("brings back with one word what stalled for want of an answer", async () => {
    const fx = fixture(), demand = fx.open("Shirts", { ...owes, asked: 3, status: "stalled", reason: "no-answer", nextCheckAt: null });
    fx.start();
    fx.begin("kiwi", "t1", "sorry, the blue ones");
    expect(fx.get(demand)).toMatchObject({ status: "active", owes: "bot", reason: null, asked: 0 });
    expect(fx.life().demands.list({})).toHaveLength(1);
    await fx.end("t1");
    expect(fx.get(demand).status).toBe("done");
    fx.sound();
  });
});

it("hands what a group was asked to whoever gives it out, the urgent first, and one that fails keeps none of the others", async () => {
  const seen: string[] = [], fx = fixture({ unassigned: async ({ title }) => { seen.push(title); if (title === "bad") throw new Error("no disk"); } });
  const ask = (title: string, more: Partial<NewDemand> = {}) => fx.life().demands.insert({
    line: null, owner: null, unit: "g1", requester: { kind: "person", ref: "p_ana" }, origin: { kind: "person", source: "chat", quote: "" }, rootLine: null, owes: "bot", person: "p_ana", title, need: "", label: "",
    status: "unassigned", reason: null, urgent: false, dueAt: null, nextCheckAt: START, asked: 0, askedAt: null, idleWakes: 0, quote: "", evidence: "", ...more,
  }, { kind: "opened", at: START, by: { kind: "server" } });
  ask("later"); ask("bad", { urgent: true }); ask("not yet", { nextCheckAt: START + DAY });
  fx.start();
  await vi.advanceTimersByTimeAsync(0); await flush();
  expect([seen, fx.logged]).toEqual([["bad", "later"], ["not given out: Error"]]);
  await vi.advanceTimersByTimeAsync(WAKE_RETRY_MS); await flush();
  expect(seen, "still nobody's, so asked about again").toEqual(["bad", "later", "bad", "later"]);
});
