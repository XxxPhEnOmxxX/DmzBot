import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { type ChannelsDb, openChannelsDb } from "./db.ts";
import { ignoredRows, MAX_IGNORED_GROUPS, MAX_IGNORED_TYPES } from "./ignored.ts";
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
  for (let at = 0; at < MAX_IGNORED_GROUPS + 5; at++) note(`type-${String.fromCharCode(97 + at)}`, 100, "no-case");
  const kept = rows.of("c", 200);
  expect([kept.length, kept[0]]).toEqual([MAX_IGNORED_GROUPS, expect.objectContaining({ type: "loud", events: MAX_SAMPLE_EVENTS })]);
  expect(rows.of("c", DAY)).toHaveLength(MAX_IGNORED_GROUPS - 1);
  note("later", DAY, "no-case");
  expect(rows.of("c", DAY)).toHaveLength(MAX_IGNORED_GROUPS);
  rows.forget("c");
  expect(rows.of("c", DAY)).toEqual([]);
});

describe("many types nobody declared, which may be someone's data", () => {
  const letter = (at: number) => `name-${String.fromCharCode(97 + at)}`;
  const shown = (at: number) => rows.of("c", at).map(({ type, hidden, events }) => [type, hidden, events]);

  it("are all one group without a name, from the 11th on", () => {
    for (let at = 0; at < MAX_IGNORED_TYPES; at++) note(letter(at), at + 1);
    note("ana@example.com", 20);
    expect(shown(30)).toHaveLength(MAX_IGNORED_TYPES + 1);
    note(letter(MAX_IGNORED_TYPES), 30);
    expect(rows.of("c", 30)).toEqual([expect.objectContaining({ why: "other-type", type: null, hidden: true, since: 1, events: MAX_IGNORED_TYPES + 2, fields: [expect.objectContaining({ path: "order", present: MAX_IGNORED_TYPES + 2 }), expect.anything()] })]);
    note(letter(0), 40);
    expect(shown(40)).toEqual([[null, true, MAX_IGNORED_TYPES + 3]]);
    expect(JSON.stringify(file.db.prepare("SELECT * FROM ignored").all())).not.toContain("name-");
  });

  it("stay so for a day from then, though the group itself is as old as its first event", () => {
    for (let at = 0; at <= MAX_IGNORED_TYPES; at++) note(letter(at), at === 0 ? 0 : DAY - 10);
    note("another", DAY + 5);
    expect(shown(DAY + 5)).toEqual([[null, true, 1]]);
    note("another", 2 * DAY + 10);
    expect(shown(2 * DAY + 10)).toEqual([["another", false, 1]]);
  });

  it("are found also with every group taken, and leave the types a flow declares alone", () => {
    for (let at = 0; at < MAX_IGNORED_GROUPS - MAX_IGNORED_TYPES; at++) note(`declared-${String.fromCharCode(97 + at)}`, 1, "no-case");
    for (let at = 0; at <= MAX_IGNORED_TYPES; at++) note(letter(at), 2);
    expect(shown(3)).toHaveLength(MAX_IGNORED_GROUPS - MAX_IGNORED_TYPES + 1);
    expect(shown(3).at(-1)).toEqual([null, true, MAX_IGNORED_TYPES + 1]);
    rows.forget("c"); note(letter(0), 4);
    expect(shown(5)).toEqual([[letter(0), false, 1]]);
  });
});

it("keeps apart the events that came with no type at all", () => {
  note(null);
  for (let at = 0; at <= MAX_IGNORED_TYPES; at++) note(`name-${String.fromCharCode(97 + at)}`, 2);
  expect(rows.of("c", 5).map(({ type, hidden, events }) => [type, hidden, events])).toEqual([[null, false, 1], [null, true, MAX_IGNORED_TYPES + 1]]);
});
