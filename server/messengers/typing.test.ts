import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { openMessengers } from "./db.ts";
import type { Leave } from "./gate.ts";
import { createGroupCallers } from "./group-callers.ts";
import { createTyping, placesOf, type TypingDeps } from "./typing.ts";

const TURN = { botId: "bot", threadId: "line", turnId: "t1" }, YES: Leave = { ok: true, channel: "ch", link: null, media: false };
let running: string | undefined, leave: Leave, show: ReturnType<typeof vi.fn<(conversation: string, what: "read" | "typing") => Promise<void>>>, log: ReturnType<typeof vi.spyOn>;
beforeEach(() => { vi.useFakeTimers(); running = "t1"; leave = YES; show = vi.fn(async () => {}); log = vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const make = (more: Partial<TypingDeps> = {}) => createTyping({
  answered: () => ({ conversation: "talk", person: "ana", answering: "key" }), place: () => ({ channel: "ch", ref: "9/7" }), receivedAt: () => 5, waits: () => false,
  mayLeave: () => leave, connectionOf: () => ({ show }), running: () => running, ...more,
});
const typed = () => show.mock.calls.filter(([, what]) => what === "typing").length;

it("shows what they wrote as read and then typing, again and again while the turn runs, and nothing once it ends", async () => {
  make().began(TURN);
  await vi.advanceTimersByTimeAsync(0);
  expect(show.mock.calls).toEqual([["9/7", "read"], ["9/7", "typing"]]);
  await vi.advanceTimersByTimeAsync(12_000);
  expect(typed()).toBe(4);
  expect(show.mock.calls.filter(([, what]) => what === "read")).toHaveLength(1);
  running = undefined;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(typed()).toBe(4);
  expect(vi.getTimerCount()).toBe(0);
});

it("is of one turn: the next one on the line has its own, and one told of twice is one", async () => {
  const typing = make();
  typing.began(TURN);
  typing.began(TURN);
  await vi.advanceTimersByTimeAsync(4000);
  expect(typed()).toBe(2);
  running = "t2";
  typing.began({ ...TURN, turnId: "t2" });
  await vi.advanceTimersByTimeAsync(8000);
  expect(typed()).toBe(5);
  expect(vi.getTimerCount()).toBe(1);
  typing.close();
  expect(vi.getTimerCount()).toBe(0);
});

it("asks each time whether an answer could leave, as the answer to that message", async () => {
  const mayLeave = vi.fn(() => leave);
  make({ mayLeave }).began(TURN);
  await vi.advanceTimersByTimeAsync(0);
  expect(mayLeave).toHaveBeenCalledWith({ conversation: "talk", purpose: "reply", bot: "bot", person: "ana", answering: 5 });
  for (const why of ["blocked", "asked", "not-owner", "channel-off"] as const) {
    leave = { ok: false, why };
    const had = show.mock.calls.length;
    await vi.advanceTimersByTimeAsync(8000);
    expect(show.mock.calls, why).toHaveLength(had);
  }
  leave = YES;
  await vi.advanceTimersByTimeAsync(4000);
  expect(typed(), "it may again").toBe(2);
});

it("shows nothing for a turn nobody there waits for, nor in a place that has no signal", async () => {
  for (const more of [{ answered: () => null }, { place: () => null }] satisfies Partial<TypingDeps>[]) make(more).began(TURN);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(show).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("stops while the bot waits for them, and goes on after", async () => {
  let waits = false;
  make({ waits: () => waits }).began(TURN);
  await vi.advanceTimersByTimeAsync(0);
  waits = true;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(typed()).toBe(1);
  waits = false;
  await vi.advanceTimersByTimeAsync(4000);
  expect(typed()).toBe(2);
});

it("never throws, waits or says who: a signal that fails is left, and one that hangs is not doubled", async () => {
  show.mockRejectedValue(new Error("secret 5511900000002"));
  expect(() => make().began(TURN)).not.toThrow();
  await vi.advanceTimersByTimeAsync(4000);
  expect(typed()).toBeGreaterThanOrEqual(1);
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret|5511|talk|9\/7/);
  expect(log, "once for a turn").toHaveBeenCalledTimes(1);
  for (const more of [{ answered() { throw new Error("x"); } }, { mayLeave() { throw new Error("x"); } }, { running() { throw new Error("x"); } }] as Partial<TypingDeps>[]) expect(() => make(more).began(TURN)).not.toThrow();
  await vi.advanceTimersByTimeAsync(4000);
  show.mockReset().mockReturnValue(new Promise(() => {}));
  make({ connectionOf: () => ({ show }) }).began(TURN);
  await vi.advanceTimersByTimeAsync(40_000);
  expect(show.mock.calls.filter(([, what]) => what === "typing").length).toBeLessThanOrEqual(1);
});

it("goes on when the channel was away for a while", async () => {
  let there = false;
  make({ connectionOf: () => (there ? { show } : null) }).began(TURN);
  await vi.advanceTimersByTimeAsync(8000);
  there = true;
  await vi.advanceTimersByTimeAsync(4000);
  expect(typed()).toBe(1);
});

it("shows nothing of a turn that begins once the messengers are closed", async () => {
  const typing = make();
  typing.close();
  typing.began(TURN);
  await vi.advanceTimersByTimeAsync(8000);
  expect([show.mock.calls.length, vi.getTimerCount()]).toEqual([0, 0]);
});

it("is shown in a group only for a turn that someone there called for, by the name the group has now", () => {
  const dir = mkdtempSync(join(tmpdir(), "dmz-typing-")), store = openMessengers(dir);
  try {
    const callers = createGroupCallers(store), place = placesOf(store, callers), key = (name: string) => name.padEnd(43, "x");
    const has = (id: string, kind: string, name: string) => { store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES (?, 'ch', ?, ?, ?, 1)").run(id, store.refOf("conversation/ch", name), kind, store.seal("conversation", id, JSON.stringify({ id: name }))); };
    has("talk", "direct", "9/7"); has("crew", "group", "9/-5"); has("other", "group", "9/-6");
    callers.keep(key("by-ana"), { conversation: "crew", reach: { person: "ana" } });
    callers.keep(key("by-eve"), { conversation: "crew", reach: { outsider: true } });
    callers.keep(key("by-server"), { conversation: "crew", reach: { nobody: true } });
    expect(place("talk", "any")).toEqual({ channel: "ch", ref: "9/7" });
    expect([place("crew", key("by-ana")), place("crew", key("by-eve"))]).toEqual([{ channel: "ch", ref: "9/-5" }, { channel: "ch", ref: "9/-5" }]);
    expect([place("crew", key("by-server")), place("crew", "unknown"), place("other", key("by-ana")), place("gone", key("by-ana"))]).toEqual([null, null, null, null]);
    store.db.prepare("UPDATE conversations SET sealed = ? WHERE id = 'crew'").run(store.seal("conversation", "crew", JSON.stringify({ id: "9/-77" })));
    expect(place("crew", key("by-ana"))).toEqual({ channel: "ch", ref: "9/-77" });
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

it("asks for the place by the message that is answered", async () => {
  const place = vi.fn(() => null);
  make({ place }).began(TURN);
  await vi.advanceTimersByTimeAsync(0);
  expect(place).toHaveBeenCalledWith("talk", "key");
});
