// The line of the work a bot hands on from a line that is no person's nor a room's (2026-12-27-81).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { createHandedLines } from "./handed-on.ts";
import { type LineOrigin, openWorkLines, type WorkLines } from "./lines.ts";

let dir: string, lines: WorkLines;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-handed-on-")); lines = openWorkLines(dir); });
afterEach(() => { lines.close(); rmSync(dir, { recursive: true, force: true }); });
const REF = "x".repeat(43), OTHER = "y".repeat(43);
const start = (origin: LineOrigin, thread = "t1", ref: string | null = REF) => lines.startSession({ bot: "kiwi", origin, source: "door", ref, label: "order" }, thread);
/** `turn`: the line of the work of each turn. `subjects`: the conversations that are a line's. */
const handed = (turn: Record<string, string | null>, { on = true, subjects = Object.keys(turn) }: { on?: boolean; subjects?: string[] } = {}) => createHandedLines({
  on: () => on, lines: { registry: () => lines }, isLine: (thread) => subjects.includes(thread),
  lineOf: ({ threadId }) => (threadId in turn ? { id: turn[threadId]!, origin: lines.line(turn[threadId] ?? "")?.origin ?? null } : null),
});

it("of an item is the same item's with the bot that gets it, with the conversation as its session", () => {
  const first = start("item"), hand = handed({ t1: first.id });
  hand.opened({ threadId: "t1" }, { bot: "kiwi" }, { bot: "mango", threadId: "w1" });
  const line = lines.lineOfThread("w1")!;
  expect(line).toMatchObject({ bot: "mango", origin: "item", source: "door", ref: REF, label: "order" });
  expect(lines.sessionOf("w1")).toMatchObject({ rootLine: first.id, from: null });
  expect(line.id, "the one a notice of the item would have there").toBe(lines.lineFor({ bot: "mango", origin: "item", source: "door", ref: REF, label: "order" }).id);
});

it.each(["contact", "group"] as const)("of a %s is closed and its own, never theirs, and the same for all that comes from it", (origin) => {
  const first = start(origin), hand = handed({ t1: first.id });
  hand.opened({ threadId: "t1" }, { bot: "kiwi" }, { bot: "mango", threadId: "w1" });
  hand.opened({ threadId: "t1" }, { bot: "kiwi" }, { bot: "mango", threadId: "w2" });
  const line = lines.lineOfThread("w1")!;
  expect(line).toMatchObject({ bot: "mango", origin: "group", label: "order" });
  expect([line.source, line.ref]).not.toContain("door");
  expect(line.ref).not.toBe(REF);
  expect(lines.lineOfThread("w2")?.id).toBe(line.id);
  const second = start(origin, "t2", OTHER);
  handed({ t2: second.id }).opened({ threadId: "t2" }, { bot: "kiwi" }, { bot: "mango", threadId: "w3" });
  expect(lines.lineOfThread("w3")?.id, "of someone else").not.toBe(line.id);
  expect(lines.lineAt({ bot: "mango", origin, source: "door", ref: REF }), "theirs, with the bot that helps").toBeNull();
});

it("handed on again points to the first line, also when that one is gone", () => {
  const first = start("contact"), hand = handed({ t1: first.id, w1: first.id, w2: first.id });
  hand.opened({ threadId: "t1" }, { bot: "kiwi" }, { bot: "mango", threadId: "w1" });
  hand.opened({ threadId: "w1" }, { bot: "mango" }, { bot: "plum", threadId: "w2" });
  lines.forgetThread("t1");
  hand.opened({ threadId: "w2" }, { bot: "plum" }, { bot: "fig", threadId: "w3" });
  expect(["w1", "w2", "w3"].map((thread) => lines.sessionOf(thread)?.rootLine)).toEqual([first.id, first.id, first.id]);
  expect(lines.lineOfThread("w3"), "closed, since what it was is not known any more").toMatchObject({ bot: "fig", origin: "group" });
});

it("to a room, or from one, keeps no line of its own, and is found from the first one", () => {
  const first = start("item"), hand = handed({ t1: first.id, hall: first.id }, { subjects: ["t1"] });
  hand.opened({ threadId: "hall" }, { bot: "mango" }, { bot: "plum", threadId: "w1" });
  expect(lines.lineOfThread("w1")).toBeNull();
  hand.sent({ threadId: "t1" }, { id: "n1", threadId: "hall", room: true });
  hand.sent({ threadId: "hall" }, { id: "n2", threadId: "w1", room: false });
  hand.opened({ threadId: "t1" }, { bot: "kiwi" }, { bot: "mango", threadId: "w2" });
  hand.sent({ threadId: "t1" }, { id: "n3", threadId: "w2", room: false });
  expect(lines.sessionsFrom(first.id), "each once").toEqual([{ thread: "w2", line: lines.lineOfThread("w2")!.id }, { thread: "hall", line: null, work: "n1", room: true }, { thread: "w1", line: null, work: "n2" }]);
});

it("in a bot's own other conversation goes on in the item's line, and with a contact in none but what that bot knows of them", () => {
  const item = start("item"), contact = start("contact", "t2", OTHER), hand = handed({ t1: item.id, t2: contact.id });
  hand.opened({ threadId: "t1" }, { bot: "kiwi" }, { bot: "kiwi", threadId: "w1" });
  hand.opened({ threadId: "t2" }, { bot: "kiwi" }, { bot: "kiwi", threadId: "w2" });
  hand.sent({ threadId: "t2" }, { id: "n1", threadId: "w2", room: false });
  expect([lines.lineOfThread("w1")?.id, lines.lineOfThread("w2")]).toEqual([item.id, null]);
  expect(lines.sessionsFrom(contact.id)).toEqual([{ thread: "w2", line: null, work: "n1" }]);
});

it("goes on in the conversation it has until that session ends, and any other conversation is as it was", () => {
  const first = start("item"), hand = handed({ t1: first.id });
  hand.opened({ threadId: "t1" }, { bot: "kiwi" }, { bot: "mango", threadId: "w1" });
  expect([hand.goesOn("w1"), hand.goesOn("t1"), hand.goesOn("chat")]).toEqual([true, true, true]);
  for (const thread of ["w1", "t1"]) lines.endSession(thread, "done");
  expect([hand.goesOn("w1"), hand.goesOn("t1")]).toEqual([false, true]);
});

it("is none for a person's work, for work whose line is not known, and while the single line is off", () => {
  const first = start("item");
  handed({}).opened({ threadId: "chat" }, { bot: "kiwi" }, { bot: "mango", threadId: "w1" });
  handed({ t1: null }).opened({ threadId: "t1" }, { bot: "kiwi" }, { bot: "mango", threadId: "w2" });
  const off = handed({ t1: first.id }, { on: false });
  off.opened({ threadId: "t1" }, { bot: "kiwi" }, { bot: "mango", threadId: "w3" });
  off.sent({ threadId: "t1" }, { id: "n1", threadId: "hall", room: true });
  expect([lines.linesOf("mango"), lines.sessionsFrom(first.id)]).toEqual([[], []]);
});
