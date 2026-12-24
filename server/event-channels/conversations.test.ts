import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { conversationRows } from "./conversations.ts";
import { type ChannelsDb, openChannelsDb } from "./db.ts";

let dir: string, file: ChannelsDb;
beforeEach(() => {
  file = openChannelsDb(dir = mkdtempSync(join(tmpdir(), "conversations-")));
  file.db.exec("INSERT INTO channels (id, author, state, revision, created_at) VALUES ('c', 'p', 'on', 1, 0)");
});
afterEach(() => { file.db.close(); rmSync(dir, { recursive: true, force: true }); });

it("is of its channel for good, and about a subject only until it ends", () => {
  const { door } = conversationRows(file.db, () => 1);
  door.opened({ thread: "t", bot: "a", channel: "c", subject: "s" });
  expect([door.about("t"), door.channelOf("t")]).toEqual([{ channel: "c", subject: "s" }, "c"]);
  door.end("t");
  expect([door.about("t"), door.channelOf("t"), door.channelOf("other")]).toEqual([null, "c", null]);
  door.forget("t");
  expect(door.channelOf("t")).toBeNull();
});

it("keeps the destination of its last turn while it is open, unless it is of one notice alone", () => {
  const rows = conversationRows(file.db, () => 1);
  rows.door.opened({ thread: "t", bot: "a", channel: "c", subject: "s" });
  rows.door.opened({ thread: "alone", bot: "a", channel: "c", subject: null });
  expect(rows.door.slotOf("t")).toBeNull();
  rows.turn("c", "s", "north"); rows.turn("c", "s", "south");
  expect([rows.door.slotOf("t"), rows.door.slotOf("alone")]).toEqual(["south", null]);
  rows.door.end("t");
  expect(rows.door.slotOf("t")).toBeNull();
});
