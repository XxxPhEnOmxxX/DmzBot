// Where a woken bot's turn runs, for whom and with what mark (2026-12-27-81, P5).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { Demand, NewDemand } from "../../shared/demands.ts";
import { openDemands } from "../demands/store.ts";
import { personKeyOf } from "../person-key.ts";
import { openRuntimeStore } from "../runtime/store.ts";
import { createDemandWakes, createRoomWake, type DemandWakesDeps } from "./demand-wakes.ts";
import { createWorkLinesHost } from "./work-lines-host.ts";

const ANA = personKeyOf("ana"), BOB = personKeyOf("bob"), KEYED = "k".repeat(43);
const cleanups: Array<() => void> = [];
afterEach(() => { for (const clean of cleanups.splice(0).reverse()) clean(); });

function world(more: Partial<DemandWakesDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-demand-wakes-")), lines = createWorkLinesHost({ dataDir: dir }), runtime = openRuntimeStore(":memory:"), demands = openDemands(runtime);
  cleanups.push(() => { lines.close(); runtime.close(); rmSync(dir, { recursive: true, force: true }); });
  const tasks = new Map<string, { threadId: string; title?: string; closedBy?: object; openedBy?: object }>(), rooms = new Map<string, { id: string; memberIds: string[] }>();
  const direct: unknown[][] = [], room: unknown[][] = [], inherited: string[][] = [], byMessenger = new Set<string>();
  let made = 0;
  const wakes = createDemandWakes({
    lines, demands: () => demands, wordsFrom: demands.threadsOf, wordsLost: () => false, markUnknown: () => {},
    store: {
      bot: (id: string) => (id === "gone" ? undefined : { id, name: "Kiwi" }), taskByThread: (_bot: string, thread: string) => tasks.get(thread), groupByThread: (thread: string) => rooms.get(thread),
      createTask: (_bot: string, title: string, _activate: boolean, _project: undefined, openedBy: object) => { const task = { threadId: `new-${++made}`, title, openedBy }; tasks.set(task.threadId, task); return task; },
    } as unknown as DemandWakesDeps["store"],
    conversationOf: (person) => { const thread = `main-${person}`; tasks.set(thread, { threadId: thread }); return thread; },
    answers: () => false, reaches: () => true, readsRoom: () => true, fromMessenger: (thread) => byMessenger.has(thread), handedByMessenger: () => false, automationOf: ({ origin }) => (origin.kind === "routine" ? origin.ref : undefined),
    inherit: (from, to) => { inherited.push([from, to]); }, markOutside: () => {},
    startDirect: async (...args) => { direct.push(args); args[3].began(); }, startRoom: async (...args) => { room.push(args); args[3].began(); }, ...more,
  });
  const line = (origin: "person" | "room" | "item", ref: string) => lines.registry()!.lineFor({ bot: "kiwi", origin, source: origin === "item" ? "c-1" : "", ref, ...(origin === "item" ? { label: "Order" } : {}) }).id;
  const open = (where: string, more: Partial<NewDemand> = {}, ...threads: string[]): Demand => {
    const demand = demands.insert({
      line: where, owner: "kiwi", unit: null, requester: { kind: "person", ref: ANA }, origin: { kind: "person", source: "chat", quote: "Order shirts" }, owes: "bot", person: ANA,
      title: "Order shirts", need: "", label: "", status: "active", reason: null, urgent: false, dueAt: null, nextCheckAt: 1, asked: 0, askedAt: null, idleWakes: 0, quote: "", evidence: "", ...more,
    }, { kind: "opened", at: 1, by: { kind: "server" } });
    threads.forEach((thread, n) => demands.addRun(demand.id, `run-${demand.id}-${n}`, thread));
    return demand;
  };
  return { wakes, lines, line, open, tasks, rooms, direct, room, inherited, byMessenger };
}

describe("the conversation", () => {
  it("is where the demand last had a turn, while it is open", () => {
    const fx = world(), demand = fx.open(fx.line("person", ANA), {}, "t-1", "t-2");
    fx.tasks.set("t-1", { threadId: "t-1" }); fx.tasks.set("t-2", { threadId: "t-2" });
    expect(fx.wakes.place(demand)).toEqual({ thread: "t-2" });
    fx.tasks.set("t-2", { threadId: "t-2", closedBy: {} });
    expect(fx.wakes.place(demand)).toEqual({ thread: "t-1" });
  });

  it("is the person's own with that bot when none is left", () => {
    const fx = world();
    expect(fx.wakes.place(fx.open(fx.line("person", ANA)))).toEqual({ thread: `main-${ANA}` });
  });

  it("is a session of its line of work: the newest open one, or one opened now", () => {
    const fx = world(), line = fx.line("item", KEYED), registry = fx.lines.registry()!, demand = fx.open(line, { person: null, requester: { kind: "channel", ref: line } }, "old");
    fx.tasks.set("old", { threadId: "old", closedBy: {}, openedBy: { kind: "channel", botId: "kiwi" } }); registry.openSession(line, "old"); registry.endSession("old", "done");
    expect(fx.wakes.place(demand)).toEqual({ thread: "new-1" });
    expect(registry.lineOfThread("new-1")?.id).toBe(line);
    expect(fx.tasks.get("new-1")).toMatchObject({ title: "Order", openedBy: { kind: "channel" } });
    expect(fx.wakes.place(demand), "one is enough").toEqual({ thread: "new-1" });
  });

  it("of work handed on from another line is the line's next session, which still says where that work entered", () => {
    const fx = world(), registry = fx.lines.registry()!, from = registry.startSession({ bot: "fig", origin: "contact", source: "door", ref: KEYED }, "talk").id;
    const line = registry.startSession({ bot: "kiwi", origin: "group", source: "handed-on", ref: KEYED, label: "Order" }, "work", undefined, from).id;
    registry.endSession("work", "done");
    fx.tasks.set("work", { threadId: "work", closedBy: {}, openedBy: { kind: "work", botId: "fig", threadId: "talk" } });
    const demand = fx.open(line, { person: null, rootLine: { origin: "contact", id: from } }, "work");
    expect(fx.wakes.place(demand)).toEqual({ thread: "new-1" });
    expect(registry.sessionOf("new-1")).toMatchObject({ rootLine: from });
    expect(fx.tasks.get("new-1")!.openedBy, "no work the other bot can reach").toMatchObject({ kind: "channel", botId: "kiwi" });
    // A line that only a demand of the group came to from there is as it was.
    const other = fx.line("item", KEYED);
    fx.wakes.place(fx.open(other, { person: null, rootLine: { origin: "contact", id: from } }));
    expect(registry.sessionsOf(other)).toMatchObject([{ rootLine: null }]);
  });

  it("is the line's own session, and never a short one beside it", () => {
    const fx = world({ answers: (thread) => thread === "beside" }), line = fx.line("item", KEYED), registry = fx.lines.registry()!;
    for (const threadId of ["own", "beside"]) { fx.tasks.set(threadId, { threadId }); registry.openSession(line, threadId); }
    expect(fx.wakes.place(fx.open(line, { person: null, requester: { kind: "channel", ref: line } }))).toEqual({ thread: "own" });
  });

  it("is the room's, while the bot is in it", () => {
    const fx = world(), demand = fx.open(fx.line("room", "g-1"), {}, "r-1");
    fx.rooms.set("r-1", { id: "g-1", memberIds: ["kiwi"] });
    expect(fx.wakes.place(demand)).toEqual({ thread: "r-1", room: "g-1" });
    expect(fx.wakes.may(demand)).toBe(true);
    fx.rooms.set("r-1", { id: "g-1", memberIds: [] });
    expect(fx.wakes.may(demand)).toBe(false);
  });

  it("is not known while the lines cannot be read", () => {
    const fx = world(), demand = fx.open(fx.line("person", ANA));
    expect(createDemandWakesWithoutLines(fx, demand)).toBeNull();
  });
});
const createDemandWakesWithoutLines = (fx: ReturnType<typeof world>, demand: Demand) => { const registry = fx.lines.registry; fx.lines.registry = () => null; try { return fx.wakes.place(demand); } finally { fx.lines.registry = registry; } };

describe("whose turn it is", () => {
  const started = async (fx: ReturnType<typeof world>, demand: Demand, thread = "t-1", room?: string) => {
    await fx.wakes.start("kiwi", { thread, ...(room ? { room } : {}) }, "wake", [demand]);
    return (room ? fx.room : fx.direct)[0]!;
  };

  it("is the person's it is for, and what a messenger brought stays marked", async () => {
    const fx = world(), line = fx.line("person", ANA);
    expect((await started(fx, fx.open(line, {}, "t-1")))[3]).toMatchObject({ origin: { kind: "user", request: "Order shirts", person: ANA }, unattended: false });
    const far = world(); far.byMessenger.add("t-1");
    expect((await started(far, far.open(far.line("person", ANA), {}, "t-1")))[3]).toMatchObject({ origin: { kind: "user", person: ANA, messenger: true } });
  });

  it("is a routine's own, or an outside event's, marked as such", async () => {
    const fx = world(), line = fx.line("person", ANA);
    expect((await started(fx, fx.open(line, { origin: { kind: "routine", source: "routine", ref: "r-9" } })))[3]).toMatchObject({ origin: { kind: "outside", routine: "r-9" }, unattended: true });
    const marked: string[] = [], out = world({ markOutside: (thread) => { marked.push(thread); } });
    expect((await started(out, out.open(out.line("item", KEYED), { person: null, origin: { kind: "outside", source: "webhook" } })))[3]).toMatchObject({ origin: { kind: "outside", event: true } });
    expect(marked).toEqual(["t-1"]);
  });

  it("keeps that words from a messenger are behind it, whoever or whatever asked", async () => {
    for (const origin of [{ kind: "person", source: "chat", quote: "Order shirts" }, { kind: "routine", source: "routine", ref: "r-9" }, { kind: "outside", source: "webhook" }] as NewDemand["origin"][]) for (const far of [true, false]) {
      const fx = world(), line = fx.line("item", KEYED);
      if (far) fx.byMessenger.add("t-1");
      expect(((await started(fx, fx.open(line, { origin }, "t-1")))[3] as { origin: { messenger?: true } }).origin.messenger).toBe(far || undefined);
    }
  });

  it("is nobody's when a leader gives out what a group was asked, whoever asked, and marked when it came from outside", async () => {
    for (const from of ["person", "outside"] as const) {
      const marked: string[] = [], fx = world({ markOutside: (thread) => { marked.push(thread); } }), registry = fx.lines.registry()!;
      const line = registry.lineFor({ bot: "kiwi", origin: "group", source: "demands:give-out", ref: KEYED }), at = fx.wakes.session({ id: "kiwi", name: "Kiwi" } as never, line)!;
      expect(fx.tasks.get(at.thread)).toMatchObject({ openedBy: { kind: "channel" } });
      const asked = fx.open(line.id, from === "outside" ? { origin: { kind: "outside", source: "webhook" } } : {}, "t-read");
      await fx.wakes.start("kiwi", at, "wake", [{ ...asked, owner: null, line: null }]);
      const wake = fx.direct[0]![3] as { origin: { kind: string }; person?: string; unattended: boolean };
      expect([wake.origin.kind, wake.unattended, wake.person], from).toEqual(["outside", true, undefined]);
      expect(JSON.stringify(wake.origin)).not.toContain(ANA);
      expect(marked).toEqual(from === "outside" ? [at.thread] : []);
      expect(fx.inherited, "what was read where it was written goes with it").toEqual([["t-read", at.thread]]);
    }
  });

  it("is nobody's in a room, where others write too", async () => {
    const fx = world(), [, , , wake] = await started(fx, fx.open(fx.line("room", "g-1")), "r-1", "g-1");
    expect((wake as { origin: object }).origin).toEqual({ kind: "user", request: "Order shirts" });
  });

  it("reads what was read where its demands came from", async () => {
    const fx = world();
    await started(fx, fx.open(fx.line("person", ANA), {}, "old", "t-1"));
    expect(fx.inherited).toEqual([["old", "t-1"]]);
  });

  it("is marked, and as if a messenger were behind it, when where its words were written is gone", async () => {
    for (const lost of [true, false]) {
      const marked: string[] = [], fx = world({ wordsLost: () => lost, markUnknown: (thread) => { marked.push(thread); } });
      const wake = (await started(fx, fx.open(fx.line("person", ANA), {}, "t-1")))[3] as { origin: { messenger?: true } };
      expect([marked, wake.origin.messenger]).toEqual(lost ? [["t-1"], true] : [[], undefined]);
    }
  });

  it("takes the demands once, so a second execution of the same turn counts no other wake", async () => {
    const fx = world(), demand = fx.open(fx.line("person", ANA)), wake = (await started(fx, demand))[3] as { take(): string[] };
    expect(wake.take()).toEqual([demand.id]);
    expect(wake.take()).toEqual([]);
  });
});

describe("whom it may be for", () => {
  it("is someone with an account who reaches the bot, or no person at all", () => {
    const fx = world({ reaches: (person) => person === ANA }), line = fx.line("person", ANA);
    expect(fx.wakes.may(fx.open(line))).toBe(true);
    expect(fx.wakes.may(fx.open(line, { person: BOB }))).toBe(false);
    expect(fx.wakes.may(fx.open(fx.line("item", KEYED), { person: null }))).toBe(true);
  });
});

it("ends the wait for the start when the execution begins, not when the turn does", async () => {
  const fx = world({ startDirect: (_bot, _place, _prompt, wake) => { wake.take(); return new Promise(() => {}); } });
  await fx.wakes.start("kiwi", { thread: "t-1" }, "wake", [fx.open(fx.line("person", ANA))]);
});

it("is refused when the turn ended with no execution", async () => {
  const fx = world({ startDirect: async () => {} });
  await expect(fx.wakes.start("kiwi", { thread: "t-1" }, "wake", [fx.open(fx.line("person", ANA))])).rejects.toThrow("did not start");
});

describe("a room's own wake", () => {
  const room = (problem?: string) => {
    const said: string[] = [], queues = new Map<string, Promise<void>>();
    const start = createRoomWake<{ cancelled: boolean; wake?: { origin: object } & Parameters<DemandWakesDeps["startRoom"]>[3] & { prompt: string } }, object>({
      queues, bot: () => ({}), problem: () => problem, begin: () => { said.push("begin"); return { cancelled: false }; }, finish: () => { said.push("finish"); }, ready: async () => true,
      turn: async (operation, _room, _thread, _bot, prompt) => { said.push(`turn ${prompt} ${operation.wake?.take().join()}`); },
    });
    const wake = { origin: { kind: "outside" as const }, unattended: true, take: () => ["d-1"], began: () => {} };
    return { said, queues, run: () => start("kiwi", { thread: "r-1", room: "g-1" }, "wake", wake) };
  };

  it("waits for the turn before it in that conversation, and gives it back", async () => {
    const fx = room();
    let end = (): void => {};
    fx.queues.set("r-1", new Promise((resolve) => { end = resolve; }));
    const run = fx.run();
    await Promise.resolve();
    expect(fx.said).toEqual(["begin"]);
    end(); await run;
    expect(fx.said).toEqual(["begin", "turn wake d-1", "finish"]);
  });

  it("is refused where the bot has no place any more, and leaves the conversation free", async () => {
    const fx = room("no longer a member");
    await expect(fx.run()).rejects.toThrow("no longer a member");
    expect(fx.said).toEqual(["begin", "finish"]);
    await expect(fx.queues.get("r-1")).resolves.toBeUndefined();
  });
});
