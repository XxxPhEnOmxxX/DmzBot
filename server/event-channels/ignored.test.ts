import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { type ChannelsDb, openChannelsDb } from "./db.ts";
import { ignoredRows, MAX_IGNORED_GROUPS } from "./ignored.ts";
import { MAX_SAMPLE_EVENTS } from "./sample.ts";

const DAY = 86_400_000;
let dir: string, file: ChannelsDb, rows: ReturnType<typeof ignoredRows>;
beforeEach(() => {
  file = openChannelsDb(dir = mkdtempSync(join(tmpdir(), "ignored-")));
  file.db.exec("INSERT INTO channels (id, author, state, revision, created_at) VALUES ('c', 'p', 'on', 1, 0)");
  rows = ignoredRows(file.db);
});
afterEach(() => { file.db.close(); rmSync(dir, { recursive: true, force: true }); });
const note = (type: string | null, at = 1, why: Parameters<typeof rows.note>[1]["why"] = "other-type") => rows.note("c", { why, type, body: { order: { note: "words of someone" } } }, at);

it("keeps what they look like by reason and type, and never a value", () => {
  note("order.updated"); note("order.updated", 5); note(null, 2, "unexpected");
  expect(rows.of("c", 10)).toEqual([
    { why: "other-type", type: "order.updated", hidden: false, events: 2, since: 1, fields: [{ path: "order", types: ["object"], present: 2, of: 2 }, { path: "order.note", types: ["text"], present: 2, of: 2 }], hiddenNames: 0, leftOut: 0 },
    expect.objectContaining({ why: "unexpected", type: null, hidden: false, events: 1 }),
  ]);
  expect(JSON.stringify(rows.of("c", 10))).not.toContain("someone");
});

it("does not say a type that looks like someone's data", () => {
  note("ana@example.com"); note("5511999990000"); note("two words");
  expect(rows.of("c", 10)).toEqual([expect.objectContaining({ type: null, hidden: true, events: 3 })]);
});

it("stops at its limits, for a day from the first of each", () => {
  for (let at = 0; at < MAX_SAMPLE_EVENTS + 5; at++) note("loud", at);
  for (let at = 0; at < MAX_IGNORED_GROUPS + 5; at++) note(`type-${String.fromCharCode(97 + at)}`, 100);
  const kept = rows.of("c", 200);
  expect([kept.length, kept[0]]).toEqual([MAX_IGNORED_GROUPS, expect.objectContaining({ type: "loud", events: MAX_SAMPLE_EVENTS })]);
  expect(rows.of("c", DAY)).toHaveLength(MAX_IGNORED_GROUPS - 1);
  note("later", DAY);
  expect(rows.of("c", DAY)).toHaveLength(MAX_IGNORED_GROUPS);
  rows.forget("c");
  expect(rows.of("c", DAY)).toEqual([]);
});
