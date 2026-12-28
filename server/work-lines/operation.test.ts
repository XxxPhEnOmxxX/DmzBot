import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";

import { bindDecisionRetention } from "../decision-log.ts";
import { appendUsage, flushUsageLedger, readUsage, type UsageRow } from "../usage-ledger.ts";
import { WORK_LINES_DB_FILE } from "./db.ts";
import { openWorkLines, type WorkLines } from "./lines.ts";
import { createLineOperation } from "./operation.ts";

const DAY = 24 * 60 * 60_000, START = Date.UTC(2026, 11, 20, 12);
let dir: string, now: number, lines: WorkLines;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-line-operation-")); now = START; lines = openWorkLines(dir, { now: () => now }); });
afterEach(() => { bindDecisionRetention(() => 180); lines.close(); rmSync(dir, { recursive: true, force: true }); });

const item = (thread: string, label = "Order", bot = "a") => lines.startSession({ bot, origin: "item", source: "ch", ref: null, label }, thread).id;
const operation = () => createLineOperation({ registry: () => lines, linesOf: (bot) => lines.linesOf(bot), sessionsOf: (line) => lines.sessionsOf(line.id), usage: (from) => readUsage(dir, { from: new Date(from), to: new Date(now) }), now: () => now });
const kinds = (bot = "a") => operation().eventsOf(bot, 0).map(({ kind }) => kind).reverse();
const spend = (threadId: string, costUsd: number | null, botId = "a") =>
  appendUsage(dir, { at: new Date(now).toISOString(), botId, botName: "A", threadId, instanceId: "i", driverKind: "claude", model: "m", input: 1, output: 1, costUsd, trigger: { kind: "owner" } } satisfies UsageRow);

it("keeps what happens to a session, each once, with its time", () => {
  const line = item("t1");
  item("t1");
  now += 10; lines.stateFacts("t1", { status: "working", blocked: null });
  now += 10; lines.stateFacts("t1", { status: "working", blocked: null });
  now += 10; lines.stateFacts("t1", { status: "waiting", blocked: "question" });
  now += 10; lines.endSession("t1", "done");
  lines.endSession("t1", "failed");
  expect(operation().eventsOf("a", 0)).toEqual([
    { id: expect.any(Number), line, origin: "item", label: "Order", kind: "done", at: START + 40, by: null, to: null, costUsd: null },
    { id: expect.any(Number), line, origin: "item", label: "Order", kind: "working", at: START + 10, by: null, to: null, costUsd: null },
    { id: expect.any(Number), line, origin: "item", label: "Order", kind: "opened", at: START, by: null, to: null, costUsd: null },
  ]);
});

it("says where a line that was handed over went, and who acted", () => {
  const line = item("t1"), next = lines.startSession({ bot: "b", origin: "item", source: "ch", ref: null }, "t2", "t1").id;
  lines.endSession("t1", "handed-over", next);
  lines.recordLine({ line, kind: "paused", actor: "person:p_ana" });
  expect(operation().eventsOf("a", 0)).toMatchObject([{ kind: "paused", by: "person:p_ana" }, { kind: "handed-over", to: next }, { kind: "opened" }]);
});

it("says who cancelled a session though stopping its turn had ended it already, and changes no other author", () => {
  item("t1"); item("t2");
  lines.endSession("t1", "cancelled");
  lines.endSession("t1", "cancelled", undefined, "person:p_ana");
  lines.endSession("t1", "cancelled", undefined, "person:p_bo");
  lines.endSession("t2", "done");
  lines.endSession("t2", "cancelled", undefined, "person:p_ana");
  expect(operation().eventsOf("a", 0).map(({ kind, by }) => [kind, by])).toEqual([["done", null], ["cancelled", "person:p_ana"], ["opened", null], ["opened", null]]);
});

it("takes no content: a field it does not know, a name for an actor, or a kind of no list is refused", () => {
  const line = item("t1"), odd = (more: object) => () => { lines.recordLine({ line, kind: "guided", ...more } as never); };
  for (const more of [{ text: "tangerina" }, { actor: "Ana tangerina" }, { kind: "tangerina" }, { thread: "tangerina ripe" }, { to: line }, { kind: "handed-over" }]) expect(odd(more), JSON.stringify(more)).toThrow();
  expect(kinds()).toEqual(["opened"]);
  expect(() => { lines.recordLine({ line: "gone", kind: "guided" }); }).toThrow("no such line");
  expect(readFileSync(join(dir, WORK_LINES_DB_FILE)).toString("latin1")).not.toContain("tangerina");
});

it("counts by kind, by how each session stands, by time and by cost, as the usage ledger has it", async () => {
  item("t1"); item("t2"); item("t3", "Refund");
  lines.startSession({ bot: "a", origin: "person", source: "", ref: "p_ana" }, "t4");
  item("other", "Order", "b");
  now += 1_000; await spend("t1", 0.25); await spend("t1", null); await spend("other", 9, "b"); await spend("t1", 7, "b"); await spend("nowhere", 5);
  now += 1_000; lines.endSession("t1", "done");
  now += 1_000; lines.endSession("t3", "failed"); await spend("t3", 0.5); await spend("t4", 1);
  await flushUsageLedger(dir);
  const none = { sessions: 0, open: 0, done: 0, handedOver: 0, failed: 0, cancelled: 0, turns: 0, durationMs: 0, costUsd: null, unpriced: 0 };
  expect(operation().countsOf("a", START)).toEqual({
    since: START,
    total: { ...none, sessions: 4, open: 2, done: 1, failed: 1, turns: 4, durationMs: 5_000, costUsd: 1.75, unpriced: 1 },
    kinds: [
      { ...none, origin: "item", label: "Order", sessions: 2, open: 1, done: 1, turns: 2, durationMs: 2_000, costUsd: 0.25, unpriced: 1 },
      { ...none, origin: "item", label: "Refund", sessions: 1, failed: 1, turns: 1, durationMs: 3_000, costUsd: 0.5 },
      { ...none, origin: "person", label: null, sessions: 1, open: 1, turns: 1, costUsd: 1 },
    ],
  });
  expect(operation().countsOf("nobody", START)).toEqual({ since: START, total: none, kinds: [] });
});

it("gives each thing that happened what was spent from it to the next, so that they add up to the count", async () => {
  item("t1");
  now += 10; lines.stateFacts("t1", { status: "working", blocked: null });
  now += 10; await spend("t1", 0.25);
  now += 10; lines.endSession("t1", "done");
  now += 10; await spend("t1", 0.5);
  await flushUsageLedger(dir);
  expect(operation().eventsOf("a", 0).map(({ kind, costUsd }) => [kind, costUsd])).toEqual([["done", 0.5], ["working", 0.25], ["opened", null]]);
  expect(operation().countsOf("a", 0).total.costUsd).toBe(0.75);
});

it("leaves out what ended before the time asked for, and still counts what is open", async () => {
  item("old"); item("open");
  now += 1_000; lines.endSession("old", "done");
  now += DAY; item("new"); await spend("open", 1); await flushUsageLedger(dir);
  expect(operation().countsOf("a", now - 1_000).total).toMatchObject({ sessions: 2, open: 2, done: 0, costUsd: 1 });
  expect(operation().eventsOf("a", now - 1_000)).toMatchObject([{ kind: "opened" }]);
});

it("still counts the work of a line whose conversation was deleted", () => {
  item("t1");
  now += 500; lines.endSession("t1", "done");
  lines.forgetThread("t1");
  item("t2"); lines.forgetThread("t2");
  expect(lines.linesOf("a")).toEqual([]);
  // The one deleted while open came to no end: it is counted, as nothing.
  expect(operation().countsOf("a", 0)).toMatchObject({ total: { sessions: 2, open: 0, done: 1, durationMs: 500 }, kinds: [{ origin: "item", label: "Order" }] });
});

it("is kept for as long as the record of decisions is", () => {
  bindDecisionRetention(() => 30);
  item("t1");
  now += 29 * DAY; item("t2");
  expect(kinds()).toEqual(["opened", "opened"]);
  now += 2 * DAY; item("t3");
  expect(operation().eventsOf("a", 0).map(({ at }) => at)).toEqual([START + 31 * DAY, START + 29 * DAY]);
});

it("is added to a file that had none of it", () => {
  lines.close();
  const db = new DatabaseSync(join(dir, WORK_LINES_DB_FILE));
  db.exec("ALTER TABLE line_events DROP COLUMN origin; ALTER TABLE line_events DROP COLUMN label");
  db.close();
  lines = openWorkLines(dir, { now: () => now });
  item("t1");
  expect(operation().eventsOf("a", 0)).toMatchObject([{ origin: "item", label: "Order", kind: "opened" }]);
});
