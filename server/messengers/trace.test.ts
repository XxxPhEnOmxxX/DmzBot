import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { openMessengers, type MessengerDb } from "./db.ts";
import { createTrace } from "./trace.ts";

let dir: string, store: MessengerDb;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-trace-"));
  store = openMessengers(dir);
  store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES ('v', 'c', ?, 'direct', ?, 1)").run(store.refOf("c", "v"), store.seal("conversation", "v", "x"));
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

it("says when a line of the web left, the first time it did, and nothing of one that waits or could not", () => {
  const add = store.db.prepare("INSERT INTO outbox (id, conversation, purpose, thread, message, state, created_at, due_at, settled_at) VALUES (?, 'v', 'question', 't', ?, ?, 1, 1, ?)");
  add.run("1", "waiting", "waiting", null);
  add.run("2", "failed", "failed", 5);
  add.run("3", "sent", "sent", 9);
  add.run("4", "sent", "sent", 7);
  const { sentAt } = createTrace(store);
  expect(["waiting", "failed", "sent", "other"].map((message) => sentAt("t", message))).toEqual([null, null, 7, null]);
  expect(sentAt("another", "sent")).toBeNull();
});

it("says which channel a message came by, and nothing of one it does not know", () => {
  store.db.prepare("INSERT INTO inbox (conversation, ref, at, received_at) VALUES ('v', ?, 1, 1)").run(store.refOf("m", "1"));
  const { channelOf } = createTrace(store);
  expect([channelOf(store.refOf("m", "1")), channelOf(store.refOf("m", "2"))]).toEqual(["c", null]);
});
