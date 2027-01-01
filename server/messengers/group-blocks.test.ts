// Where each message of a group went in the rows of the lines, so that a deleted one can be taken out (spec
// 2026-12-27-96, section 5). Security invariant: an id and a place, never a word, a name or a number.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openMessengers, type MessengerDb } from "./db.ts";
import { createGroupBlocks } from "./group-blocks.ts";

let dir: string, store: MessengerDb, ref: (one: string) => string, blocks: ReturnType<typeof createGroupBlocks>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-blocks-")); store = openMessengers(dir); ref = (one) => store.refOf("c", one); blocks = createGroupBlocks(store.db);
  store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES ('sales', 'office', ?, 'group', x'00', 1)").run(ref("sales"));
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

const row = (position: number, message: string, at = 1_000, quoted = false) => ({ ref: ref(message), position, quoted, at });
const kept = () => Number(store.db.prepare("SELECT count(*) AS n FROM group_blocks").get()!.n);

describe("where the messages of a group went", () => {
  it("is found by the message, once it is deleted", () => {
    blocks.keep("sales", "thread-1", "messenger:a", [row(1, "one"), row(2, "two"), row(2, "three", 1_000, true)]);
    expect(blocks.due("thread-1")).toEqual([]);
    blocks.deleted("sales", ref("two"), 2_000);
    blocks.deleted("sales", ref("three"), 2_000);
    expect(blocks.due("thread-1")).toEqual([{ sendId: "messenger:a", position: 2, quoted: false }, { sendId: "messenger:a", position: 2, quoted: true }]);
    expect(blocks.due("thread-2")).toEqual([]);
    expect(blocks.threads("sales", ref("two"))).toEqual(["thread-1"]);
  });

  it("holds for one deleted before its row was kept", () => {
    blocks.deleted("sales", ref("one"), 2_000);
    blocks.keep("sales", "thread-1", "messenger:a", [row(1, "one")]);
    expect(blocks.due("thread-1")).toHaveLength(1);
  });

  it("goes with the term, and with the group", () => {
    blocks.keep("sales", "thread-1", "messenger:a", [row(1, "old", 1_000), row(2, "new", 5_000)]);
    blocks.deleted("sales", ref("gone"), 1_000);
    blocks.expire(1_000);
    expect(kept()).toBe(1);
    store.db.prepare("DELETE FROM conversations WHERE id = 'sales'").run();
    expect(kept()).toBe(0);
  });
});
