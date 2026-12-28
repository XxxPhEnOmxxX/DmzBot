import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { type ChannelsDb, openChannelsDb } from "./db.ts";
import { type OpenQuestion, questionRows } from "./questions.ts";
import { createSeal } from "./seal.ts";
import { subjectRows } from "./subjects.ts";

const HOUR = 3_600_000;
let dir: string, file: ChannelsDb, rows: ReturnType<typeof questionRows>, subjects: ReturnType<typeof subjectRows>;
const open = () => { file = openChannelsDb(dir); rows = questionRows(file.db); const seal = createSeal(dir); subjects = subjectRows(file.db, () => seal); };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "questions-"));
  open();
  file.db.exec("INSERT INTO channels (id, author, state, revision, created_at) VALUES ('c', 'p', 'on', 1, 0)");
  subjects.write("c", "s", { status: "open", order: null, memory: {} }, { node: "order", idleMs: HOUR, apart: false }, 0);
});
afterEach(() => { file.db.close(); rmSync(dir, { recursive: true, force: true }); });

const ask = (id: string, more: Partial<OpenQuestion> = {}): OpenQuestion => ({ id, thread: "t", channel: "c", subject: "s", slot: "north", bot: "a", run: null, dueAt: 100, ...more });
const ids = (found: readonly OpenQuestion[]) => found.map(({ id }) => id);

it("comes due once its time is up, and again after a stop until it is settled", () => {
  rows.door.open(ask("one")); rows.door.open(ask("one", { dueAt: 5 })); rows.door.open(ask("two", { dueAt: 200 }));
  expect([ids(rows.door.of("t")), rows.door.next(), rows.door.take(99)]).toEqual([["one", "two"], 100, []]);
  expect(rows.door.take(100)).toEqual([ask("one")]);
  file.db.close(); open();
  expect([ids(rows.door.take(101)), rows.door.next()]).toEqual([["one"], 200]);
  expect([rows.door.drop("t", "one"), rows.door.drop("t", "one"), rows.door.take(101)]).toEqual([true, false, []]);
});

it("waits while the channel is paused or the subject silenced, and comes due after", () => {
  rows.door.open(ask("one"));
  file.db.exec("UPDATE channels SET state = 'paused'");
  expect([rows.door.next(), rows.door.take(500)]).toEqual([null, []]);
  file.db.exec("UPDATE channels SET state = 'on'; UPDATE subjects SET status = 'silenced'");
  expect([rows.door.next(), rows.door.take(500)]).toEqual([null, []]);
  file.db.exec("UPDATE subjects SET status = 'open'");
  expect(ids(rows.door.take(500))).toEqual(["one"]);
});

it("is withdrawn, never due, once its subject moved on or its turn did not end well", () => {
  rows.door.open(ask("one")); rows.door.open(ask("two", { subject: "other" })); rows.door.open(ask("three", { subject: "other", run: "r" }));
  rows.withdraw("c", "s"); rows.withdrawRun("r", "interrupted");
  expect([ids(rows.door.withdrawn()), ids(rows.door.take(500))]).toEqual([["one", "three"], ["two"]]);
});

it("keeps its subject from closing for being idle, until it is settled or withdrawn", () => {
  rows.door.open(ask("one", { dueAt: 5 * HOUR }));
  expect([subjects.read("c", "s", 3 * HOUR)?.status, subjects.closeIdle(3 * HOUR)]).toEqual(["open", []]);
  rows.door.take(5 * HOUR);
  expect(subjects.closeIdle(5 * HOUR)).toEqual([]);
  file.db.exec("UPDATE subjects SET ruled_slot = 'north', owner_node = 'call', owner_slot = 'south'");
  rows.withdraw("c", "s");
  expect(subjects.closeIdle(5 * HOUR)).toEqual([{ channel: "c", subject: "s" }]);
  expect(file.db.prepare("SELECT ruled_slot, owner_node, owner_slot FROM subjects").get()).toEqual({ ruled_slot: null, owner_node: null, owner_slot: null });
});

it("goes by when its conversation was last used, where that is told, and is as before where it is not", () => {
  const conversation = file.db.prepare("INSERT INTO conversations (thread, bot, channel, subject, author) VALUES (?, 'a', 'c', 's', 'p')");
  conversation.run("t");
  let used: number | null = null;
  const seal = createSeal(dir), told = subjectRows(file.db, () => seal, (thread) => (thread === "t" ? used : 0));
  told.write("c", "s", { status: "open", order: null, memory: {} }, { node: "order", idleMs: HOUR, apart: false }, 0);
  for (used of [Infinity, 2.5 * HOUR]) expect([told.read("c", "s", 3 * HOUR)?.status, told.closeIdle(3 * HOUR)]).toEqual(["open", []]);
  for (used of [null, 2 * HOUR]) expect(told.read("c", "s", 3 * HOUR)?.status).toBe("closed");
  used = null;
  expect(told.closeIdle(3 * HOUR)).toEqual([{ channel: "c", subject: "s" }]);
});

it("keeps it no longer than any other while its time does not run", () => {
  rows.door.open(ask("one", { dueAt: 5 * HOUR }));
  file.db.exec("UPDATE channels SET state = 'paused'");
  expect(subjects.read("c", "s", 3 * HOUR)?.status).toBe("closed");
  file.db.exec("UPDATE channels SET state = 'on'; UPDATE subjects SET status = 'silenced'");
  expect(subjects.closeIdle(3 * HOUR)).toEqual([{ channel: "c", subject: "s" }]);
});

it("whose time is up stays due when its turn is stopped for it, and not when that turn failed first", () => {
  rows.door.open(ask("one", { run: "r" }));
  rows.door.take(100);
  rows.withdrawRun("r", "interrupted");
  expect(ids(rows.door.take(100))).toEqual(["one"]);
  rows.withdrawRun("r", "failed");
  expect([ids(rows.door.take(100)), ids(rows.door.withdrawn())]).toEqual([[], ["one"]]);
});

it("whose time was up before a pause waits for the channel, and its subject with it", () => {
  rows.door.open(ask("one"));
  rows.door.take(100);
  file.db.exec("UPDATE channels SET state = 'paused'");
  expect([rows.door.take(200), subjects.closeIdle(3 * HOUR)]).toEqual([[], []]);
  file.db.exec("UPDATE channels SET state = 'on'");
  expect(ids(rows.door.take(200))).toEqual(["one"]);
});
