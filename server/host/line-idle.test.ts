// A session of work nothing happened in for its time ends, with real registries of lines and fake everything else.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { IdleHours } from "../../shared/idle-hours.ts";
import type { TaskRecord } from "../store.ts";
import { type LineOrigin, openWorkLines, type WorkLines } from "../work-lines/lines.ts";
import { createLineIdle, type LineIdle } from "./line-idle.ts";

const HOUR = 3_600_000, REF = (n: number) => String(n).padStart(43, "k");
let dir: string, lines: WorkLines, now: number, idle: LineIdle, tasks: TaskRecord[];
let is: { on: boolean; readable: boolean; demands: boolean; hours: IdleHours; open: Set<string>; closedAt: Map<string, number>; works: Set<string>; asks: Set<string>; awaits: Set<string>; waits: Set<string>; held: Set<string>; channel: Set<string> };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-line-idle-"));
  now = 0; tasks = [];
  lines = openWorkLines(dir, { now: () => now });
  is = { on: true, readable: true, demands: true, hours: 168, open: new Set(), closedAt: new Map(), works: new Set(), asks: new Set(), awaits: new Set(), waits: new Set(), held: new Set(), channel: new Set() };
  idle = createLineIdle({
    on: () => is.on, now: () => now, lines: { registry: () => (is.readable ? lines : null) },
    store: {
      bots: [{ id: "a", tasks }], bot: (id: string) => ({ id, name: "A" }), taskByThread: (_bot: string, thread: string) => tasks.find(({ threadId }) => threadId === thread),
      setTaskClosedBy(_bot: string, thread: string, closedBy: TaskRecord["closedBy"]) { Object.assign(tasks.find(({ threadId }) => threadId === thread)!, { closedBy }); },
    } as never,
    demands: () => (is.demands ? { openFor: ({ thread }) => is.open.has(thread), lastClosedFor: ({ thread }) => is.closedAt.get(thread) ?? 0 } : undefined),
    held: (line) => is.held.has(line), works: (_bot, thread) => is.works.has(thread), asks: (thread) => is.asks.has(thread), awaits: (thread) => is.awaits.has(thread), ofChannel: (thread) => is.channel.has(thread),
    waits: (_line, thread) => is.waits.has(thread), idleHours: () => is.hours,
  });
});
afterEach(() => { idle.stop(); lines.close(); rmSync(dir, { recursive: true, force: true }); vi.useRealTimers(); });

function session(thread: string, origin: LineOrigin = "contact", n = tasks.length) {
  const { id } = lines.startSession({ bot: "a", origin, source: "office", ref: origin === "person" || origin === "room" ? thread : REF(n) }, thread);
  tasks.push({ threadId: thread, title: thread, createdAt: now, updatedAt: now, openedBy: { kind: "contact", botId: "a", name: "A", at: now } } as unknown as TaskRecord);
  return id;
}
const wrote = (thread: string) => { tasks.find(({ threadId }) => threadId === thread)!.updatedAt = now; };
const outcomes = () => Object.fromEntries(tasks.map(({ threadId, closedBy }) => [threadId, [lines.sessionOf(threadId)!.outcome, Boolean(closedBy)]]));
const OPEN = [null, false], DONE = ["done", true];

it("ends the one nothing happened in for its time, as done and by nobody, and leaves the one in use", () => {
  session("still"); session("lively");
  now = 2 * HOUR; wrote("lively");
  now = 168 * HOUR - 1; idle.sweep();
  expect(outcomes()).toEqual({ still: OPEN, lively: OPEN });
  now = 169 * HOUR; idle.sweep();
  expect(outcomes()).toEqual({ still: DONE, lively: OPEN });
  expect(lines.eventsOf("a").at(-1)).toMatchObject({ kind: "done", thread: "still", actor: null });
  const ended = lines.sessionOf("still");
  now = 169.5 * HOUR; idle.sweep();
  expect(lines.sessionOf("still")).toEqual(ended);
});

it("goes by what the line comes from, and never ends a person's or a room's", () => {
  for (const origin of ["person", "room", "item", "contact", "group"] as const) session(origin, origin);
  now = 9_000 * HOUR; idle.sweep();
  expect(outcomes()).toEqual({ person: OPEN, room: OPEN, item: DONE, contact: DONE, group: DONE });
});

it("leaves to its entry channel the conversation that one has open", () => {
  session("channel", "item"); session("woken", "item");
  is.channel.add("channel");
  now = 169 * HOUR; idle.sweep();
  expect(outcomes()).toEqual({ channel: OPEN, woken: DONE });
});

it("is kept for as long as something holds it, however long that is", () => {
  for (const what of ["open", "works", "asks", "awaits", "waits"] as const) {
    session(what); is[what].add(what);
  }
  is.held.add(session("held"));
  now = 90_000 * HOUR; idle.sweep();
  expect(Object.values(outcomes())).toEqual([OPEN, OPEN, OPEN, OPEN, OPEN, OPEN]);
  for (const what of ["open", "works", "asks", "awaits", "waits", "held"] as const) is[what].clear();
  idle.sweep();
  expect(Object.values(outcomes())).toEqual([DONE, DONE, DONE, DONE, DONE, DONE]);
});

it("counts its time again from when its last demand closed, and from when it was let go", () => {
  session("demand"); const line = session("hold");
  now = 100 * HOUR; is.closedAt.set("demand", now);
  lines.setHold(line, { pausedAt: now, takenBy: null, takenAt: null });
  now = 101 * HOUR; lines.setHold(line, { pausedAt: null, takenBy: null, takenAt: null });
  now = 267 * HOUR; idle.sweep();
  expect(outcomes()).toEqual({ demand: OPEN, hold: OPEN });
  now = 268 * HOUR; idle.sweep();
  expect(outcomes()).toEqual({ demand: DONE, hold: OPEN });
  now = 269 * HOUR; idle.sweep();
  expect(outcomes()).toEqual({ demand: DONE, hold: DONE });
});

it("takes the time of each line, and never ends one that is told not to", () => {
  session("one");
  is.hours = "never"; now = 90_000 * HOUR; idle.sweep();
  expect(outcomes()).toEqual({ one: OPEN });
  is.hours = 1; idle.sweep();
  expect(outcomes()).toEqual({ one: DONE });
});

it("ends nothing with the single line off, nor while the lines or the demands cannot be read", () => {
  session("one"); now = 169 * HOUR;
  for (const what of ["on", "readable", "demands"] as const) { is[what] = false; idle.sweep(); is[what] = true; expect(outcomes(), what).toEqual({ one: OPEN }); }
  is.demands = false;
  expect(idle.usedAt("one"), "nor does its entry channel end it").toBe(Infinity);
  is.demands = true;
  idle.sweep();
  expect(outcomes()).toEqual({ one: DONE });
});

it("closes the conversation of a session that a stop left ended and open", () => {
  session("one"); session("two");
  lines.endSession("one", "done");
  idle.sweep();
  expect(outcomes()).toEqual({ one: DONE, two: OPEN });
});

it("goes on with the others when one cannot be ended, and says no more than that", () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  session("bad"); session("good");
  Object.defineProperty(tasks[0]!, "updatedAt", { get() { throw new Error("SECRET"); } });
  now = 169 * HOUR; idle.sweep();
  expect(lines.sessionOf("good")!.outcome).toBe("done");
  expect(said).toHaveBeenCalledOnce();
  expect(String(said.mock.calls)).not.toContain("SECRET");
});

it("looks for the first time an hour after the start, so what came meanwhile is in its session before", () => {
  vi.useFakeTimers();
  session("one"); now = 169 * HOUR; idle.start();
  vi.advanceTimersByTime(HOUR - 1);
  expect(outcomes()).toEqual({ one: OPEN });
  vi.advanceTimersByTime(1);
  expect(outcomes()).toEqual({ one: DONE });
  idle.stop(); session("two"); now = 900 * HOUR;
  vi.advanceTimersByTime(3 * HOUR);
  expect(outcomes()).toMatchObject({ two: OPEN });
});
