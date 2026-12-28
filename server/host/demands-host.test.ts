// What the server tells the demands of its work (2026-12-27-81, P3): whose line each is owed in, and what ends with it.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BOT_MANAGERS_KEY } from "../audience.ts";
import { CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY } from "../cloud-sharing.ts";
import { personKeyOf } from "../person-key.ts";
import { openRuntimeStore } from "../runtime/store.ts";
import type { Assignment } from "../runtime/types.ts";
import type { RoutineRun } from "../routines.ts";
import type { StoreChange } from "../store.ts";
import { createDemandsHost, type DemandsHostDeps } from "./demands-host.ts";
import { createWorkLinesHost } from "./work-lines-host.ts";

const ANA = personKeyOf("ana"), KEYED = "k".repeat(43);
const cleanups: Array<() => void> = [];
const failed = vi.spyOn(console, "error").mockImplementation(() => {});
afterEach(() => { vi.useRealTimers(); const said = failed.mock.calls.flat(); failed.mockClear(); expect(said).toEqual([]); for (const clean of cleanups.splice(0).reverse()) clean(); });

function world(more: Partial<DemandsHostDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-demands-host-")), lines = createWorkLinesHost({ dataDir: dir }), runtime = openRuntimeStore(":memory:");
  let changed: (change: StoreChange) => void = () => {};
  const active = new Set<string>(), closed: string[][] = [], standIns = new Set<string>();
  const host = createDemandsHost({
    on: true, lines, conversationLost: () => false, store: { onChange: (listener) => { changed = listener; return () => {}; } }, standIn: (id) => standIns.has(id),
    actors: { turnActorOf: () => ANA, automationOf: () => undefined }, writing: () => false, subjectOf: (thread) => lines.keyOf(thread) === thread ? null : lines.keyOf(thread),
    active: (thread) => active.has(thread), workDone: (thread, outcome) => { closed.push([thread, outcome]); }, ...more,
  });
  cleanups.push(() => { lines.close(); try { runtime.close(); } catch { /* the test closed it */ } rmSync(dir, { recursive: true, force: true }); });
  const life = host.open?.(runtime), store = life?.watch(runtime) ?? runtime;
  const run = (id: string, patch: Partial<Assignment> = {}, room?: string): Assignment => {
    const thread = patch.assignee?.destination.threadId ?? "t-1";
    const one: Assignment = { id, rootId: id, depth: 0, origin: { kind: "person", source: "chat", ref: thread, quote: "Order shirts" }, requester: { kind: "person", threadId: thread },
      assignee: { botId: "kiwi", destination: room ? { kind: "room_thread", threadId: thread, groupId: room } : { kind: "standing_thread", threadId: thread } },
      mode: "work", reply: "resume", brief: "Order shirts", status: "running", level: "ask", levelSource: "own", executions: 1, restarts: 0,
      createdAt: 1, lastActivityAt: 1, result: "", rework: false, version: 1, ...patch };
    store.insert(one, { assignmentId: id, at: 1, kind: "started" } as never);
    return one;
  };
  const complete = (one: Assignment, patch: Partial<Assignment> = {}) =>
    store.update({ ...one, status: "completed", ...patch }, { assignmentId: one.id, at: 2, kind: "settled" } as never);
  const inSession = (thread: string) => lines.registry()!.startSession({ bot: "kiwi", origin: "item", source: "c-1", ref: KEYED, label: "Order" }, thread);
  const at = (thread: string): Partial<Assignment> => ({ assignee: { botId: "kiwi", destination: { kind: "standing_thread", threadId: thread } } });
  return { host, runtime, life: life!, lines, run, complete, inSession, at, active, closed, standIns, changed: (change: StoreChange) => changed(change) };
}
const immediate = () => new Promise<void>((resolve) => { setImmediate(resolve); });

describe("the line a demand is owed in", () => {
  it("is the person's with that bot, or the room's, with no session opened", () => {
    const fx = world();
    fx.run("r-1"); fx.run("r-2", {}, "g-1");
    const lines = fx.lines.registry()!.linesOf("kiwi");
    expect(lines.map(({ origin, source, ref, label }) => ({ origin, source, ref, label }))).toEqual([{ origin: "person", source: "", ref: ANA, label: null }, { origin: "room", source: "", ref: "g-1", label: null }]);
    expect(lines.flatMap(({ id }) => fx.lines.registry()!.sessionsOf(id))).toEqual([]);
    expect(fx.life.demands.list({}).map((d) => d.line)).toEqual(lines.map(({ id }) => id));
  });

  it("is the conversation's own where it is a session of work", () => {
    const fx = world(), line = fx.inSession("t-9");
    fx.run("r-1", { ...fx.at("t-9"), origin: { kind: "outside", source: "webhook" } });
    expect(fx.life.demands.list({})).toMatchObject([{ line: line.id, label: "Order", requester: { kind: "channel", ref: line.id } }]);
    fx.run("r-2", fx.at("t-9"));
    expect(fx.life.demands.list({})[1]).toMatchObject({ line: line.id, requester: { kind: "person", ref: ANA } });
  });

  it.each([null, CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY, BOT_MANAGERS_KEY])("is none for a marker or nobody (%s), and none for a stand-in root", (person) => {
    const fx = world({ actors: { turnActorOf: () => person, automationOf: () => undefined } });
    fx.run("r-1");
    fx.standIns.add("r-2"); fx.inSession("t-9"); fx.run("r-2", fx.at("t-9"));
    expect(fx.life.demands.list({})).toEqual([]);
    expect(fx.lines.registry()!.linesOf("kiwi")).toHaveLength(1);
  });

  it("keeps the line the work came from, also of a conversation that a line opened, and is a contact's when it cannot be told", () => {
    const subjects = new Map<string, string>(), fx = world({ subjectOf: (thread) => subjects.get(thread) ?? null }), line = fx.inSession("t-9");
    subjects.set("t-9", line.id).set("t-side", line.id).set("t-lost", "line-gone");
    for (const thread of ["t-9", "t-side", "t-lost", "t-1"]) fx.run(`r-${thread}`, fx.at(thread));
    const item = { origin: "item", id: line.id };
    expect(["t-9", "t-side", "t-lost", "t-1"].map((thread) => fx.host.rootLineOf(`r-${thread}`))).toEqual([item, item, { origin: "contact", id: null }, null]);
    expect(fx.host.rootLineOf("never-ran")).toBeUndefined();
  });

  it("is written nowhere while the single line is off", () => {
    const fx = world({ on: false });
    fx.run("r-1");
    expect(fx.host.open).toBeUndefined();
    expect(fx.lines.registry()!.linesOf("kiwi")).toEqual([]);
    fx.host.wordsWritten("t-1"); fx.host.goalEnded("t-1", "g", "completed");
  });
});

describe("what ends with the last demand", () => {
  it("is the session, unless its state lists something", async () => {
    const fx = world();
    fx.inSession("t-9");
    fx.lines.registry()!.stateFacts("t-9", { status: "waiting", blocked: null });
    fx.lines.registry()!.stateWords("t-9", { goal: "", done: [], pending: ["Ask the shop"] });
    fx.complete(fx.run("r-1", fx.at("t-9")));
    await immediate(); await immediate();
    expect(fx.closed).toEqual([]);
    expect(fx.life.demands.list({ open: true })).toHaveLength(1);
    fx.lines.registry()!.stateWords("t-9", { goal: "", done: ["Asked"], pending: [] });
    fx.complete(fx.run("r-2", { ...fx.at("t-9"), origin: { kind: "person", source: "chat", quote: "Now?" } }));
    await immediate(); await immediate();
    expect(fx.closed).toEqual([]);
  });

  it("is not a contact's conversation, which goes on after what they asked was answered", async () => {
    const fx = world(), line = fx.lines.registry()!.startSession({ bot: "kiwi", origin: "contact", source: "c-1", ref: KEYED }, "t-9");
    fx.complete(fx.run("r-1", { ...fx.at("t-9"), origin: { kind: "outside", source: "chat" } }));
    await immediate();
    expect(fx.life.demands.list({})).toMatchObject([{ line: line.id }]);
    expect(fx.life.demands.openIn("t-9")).toEqual([]);
    expect(fx.closed).toEqual([]);
  });

  it("stays as it is when the demands cannot be read any more", async () => {
    const fx = world({ writing: () => true });
    fx.inSession("t-9");
    fx.complete(fx.run("r-1", fx.at("t-9")));
    fx.host.wordsWritten("t-9"); fx.runtime.close();
    await immediate();
    expect(fx.closed).toEqual([]);
    expect(failed.mock.calls.flat()).toEqual([expect.stringMatching(/session not ended: \w+$/)]);
    failed.mockClear();
  });

  it("waits for the run that is still ending, and leaves the session to one that began meanwhile", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const fx = world();
    fx.inSession("t-9"); fx.active.add("t-9");
    fx.complete(fx.run("r-1", fx.at("t-9")));
    await immediate(); await immediate();
    expect(fx.closed).toEqual([]);
    vi.advanceTimersByTime(1_000);
    expect(fx.closed).toEqual([]);
    fx.complete(fx.run("r-2", fx.at("t-9")));
    await immediate(); await immediate();
    fx.active.clear();
    vi.advanceTimersByTime(1_000);
    expect(fx.closed).toEqual([["t-9", "done"]]);
  });
});

it.each([
  ["its run's words waited for their author", { unconfirmed: true }, [], true], ["its work was handed over from a messenger", {}, ["r-1"], true], ["neither", {}, [], undefined],
] as const)("wakes the bot with what the messenger brought marked: %s", async (_why, mark, handed, messenger) => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  const origins: unknown[] = [], routine = { id: "run-1", routineId: "r-9", routineName: "Morning check", target: "bot", status: "running", threadId: "t-7", ...mark } as RoutineRun;
  const fx = world({ runFor: (thread) => (thread === "t-7" ? routine : null), actors: { turnActorOf: () => ANA, automationOf: () => "r-9" }, wakes: {
    store: { bot: (id: string) => ({ id, name: "Kiwi" }), taskByThread: (_bot: string, threadId: string) => ({ threadId }), groupByThread: () => undefined, createTask: () => null } as never,
    answers: () => false, conversationOf: () => "t-1", reaches: () => true, readsRoom: () => true, fromMessenger: () => false, handedByMessenger: (run) => (handed as readonly string[]).includes(run), inherit: () => {}, markOutside: () => {}, markUnknown: () => {},
    held: () => false, busy: () => false, full: () => false, heldLine: () => null,
    startDirect: async (_bot, _where, _prompt, wake) => { origins.push((wake as { origin?: { messenger?: true } }).origin?.messenger); wake.began(); }, startRoom: async () => {},
  } });
  fx.complete(fx.run("r-1", { ...fx.at("t-7"), origin: { kind: "routine", source: "routine", ref: "r-9" } }), { status: "failed" });
  await vi.advanceTimersByTimeAsync(1);
  fx.host.start();
  await vi.advanceTimersByTimeAsync(25 * 60 * 60_000);
  fx.host.stop();
  expect(origins[0]).toBe(messenger);
  expect(origins.length).toBeGreaterThan(0);
});

it.each(["paused", "taken"] as const)("wakes nobody in a line that is %s, and does once that ends", async (how) => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  let line = "", hold: "paused" | "taken" | null = how;
  const began: string[] = [], asked: string[] = [];
  const fx = world({ wakes: {
    store: { bot: (id: string) => ({ id, name: "Kiwi" }), taskByThread: (_bot: string, threadId: string) => ({ threadId }), groupByThread: () => undefined, createTask: () => null } as never,
    answers: () => false, conversationOf: () => "t-1", reaches: () => true, readsRoom: () => true, fromMessenger: () => false, handedByMessenger: () => false, inherit: () => {}, markOutside: () => {}, markUnknown: () => {},
    held: () => false, busy: () => false, full: () => false, heldLine: (id) => { asked.push(id); return hold; },
    startDirect: async (_bot, { thread }, _prompt, wake) => { began.push(thread); wake.began(); }, startRoom: async () => {},
  } });
  fx.complete(fx.run("r-1"), { status: "failed" });
  await vi.advanceTimersByTimeAsync(1);
  const [demand] = fx.life.demands.list({ open: true });
  line = demand!.line!;
  fx.host.start();
  await vi.advanceTimersByTimeAsync(25 * 60 * 60_000);
  expect(began).toEqual([]);
  expect(new Set(asked), "asked by the line, not by a conversation").toEqual(new Set([line]));
  expect(fx.life.demands.get(demand!.id)).toMatchObject({ idleWakes: 0 });
  hold = null;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(began).toContain("t-1");
  fx.host.stop();
});

it("sends up what failed to the resource bot, and what its person says by a messenger comes back marked so", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  const BEA = personKeyOf("bea"), carried: [string, string][] = [], messenger = new Set<string>(), started: { bot: string; thread: string; prompt: string; messenger: boolean }[] = [];
  let fx: ReturnType<typeof world>;
  fx = world({
    raises: { bot: (id) => ({ name: id, unitId: "u-1" }), resourceOf: () => ({ bot: "helper", person: BEA }), seen: () => null, readOutside: () => false, language: () => undefined },
    actors: { turnActorOf: (thread) => (thread === "t-bea" ? BEA : ANA), automationOf: () => undefined },
    wakes: {
      store: { bot: (id: string) => ({ id, name: id }), taskByThread: () => ({}), groupByThread: () => undefined, createTask: () => null } as never, conversationOf: () => "t-bea", answers: () => false,
      reaches: () => true, readsRoom: () => true, fromMessenger: (thread) => messenger.has(thread), handedByMessenger: () => false, inherit: (from, to) => { carried.push([from, to]); }, markOutside: () => {}, markUnknown: () => {},
      held: () => false, busy: () => false, full: () => false, heldLine: () => null,
      startDirect: async (bot, { thread }, prompt, wake) => {
        const id = `w-${started.length}`;
        started.push({ bot, thread, prompt, messenger: (wake.origin as { messenger?: true } | undefined)?.messenger === true });
        fx.life.wakes(id, wake.take());
        fx.complete(fx.run(id, { assignee: { botId: bot, destination: { kind: "standing_thread", threadId: thread } } }));
      },
      startRoom: async () => {},
    },
  });
  fx.complete(fx.run("r-1"), { status: "failed" });
  const child = () => fx.life.demands.list({}).find(({ raised }) => raised)!;
  expect(child()).toMatchObject({ owner: "helper", person: BEA, title: "kiwi needs help: its work failed" });
  expect(fx.lines.registry()!.line(child().line!)).toMatchObject({ bot: "helper", origin: "person", ref: BEA });
  fx.host.start();
  await vi.advanceTimersByTimeAsync(10 * 60 * 60_000);
  expect(started).toMatchObject([{ bot: "helper", thread: "t-bea", messenger: false }]);
  expect(child()).toMatchObject({ status: "waiting", owes: "person", asked: 1 });
  messenger.add("t-bea");
  const heard = fx.run("r-2", { assignee: { botId: "helper", destination: { kind: "standing_thread", threadId: "t-bea" } }, origin: { kind: "person", source: "chat", ref: "t-bea", quote: "Use the old price" } });
  expect(fx.life.write.join("t-bea", child())).toMatchObject({ id: child().id });
  fx.complete(heard);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(started[1]).toMatchObject({ bot: "kiwi", thread: "t-1", messenger: true });
  expect(started[1]!.prompt).toContain("Use the old price");
  expect(carried, "what was read where those words were written goes with them, and what nobody quoted does not").toEqual([["t-bea", "t-1"]]);
  fx.host.stop();
});

it("closes what a channel's conversation still owes with the event that ended its subject", async () => {
  const fx = world();
  fx.inSession("t-9");
  fx.complete(fx.run("r-1", fx.at("t-9")), { status: "failed" });
  fx.host.subjectClosed("t-9", "OrderDone");
  await immediate();
  expect(fx.life.demands.list({})).toMatchObject([{ status: "done", evidence: "OrderDone" }]);
  expect(fx.closed).toEqual([["t-9", "done"]]);
});

it("opens a run's demand with its own name, and cancels it with the run a person stopped", () => {
  const routine = { id: "run-1", routineId: "r-9", routineName: "Morning check", target: "bot", status: "running", threadId: "t-7", unconfirmed: true } as RoutineRun;
  const fx = world({ runFor: (thread) => (thread === "t-7" ? routine : null), actors: { turnActorOf: () => ANA, automationOf: () => "r-9" } });
  const one = fx.run("r-1", { ...fx.at("t-7"), origin: { kind: "routine", source: "routine", ref: "r-9" } });
  expect(fx.life.demands.list({})).toMatchObject([{ title: "Morning check", requester: { kind: "routine", ref: "r-9" }, run: { id: "run-1", thread: "t-7", unconfirmed: true } }]);
  fx.complete(one, { status: "failed" });
  routine.status = "cancelled";
  fx.host.runChanged(routine);
  expect(fx.life.demands.list({})).toMatchObject([{ status: "cancelled" }]);
});

it("forgets what a deleted conversation or bot was owed", () => {
  const fx = world();
  fx.run("r-1"); fx.run("r-2", fx.at("t-2"));
  fx.changed({ type: "thread.deleted", threadId: "t-1" });
  expect(fx.life.demands.list({})).toHaveLength(1);
  fx.changed({ type: "bot.deleted", botId: "kiwi" });
  expect(fx.life.demands.list({})).toEqual([]);
});
