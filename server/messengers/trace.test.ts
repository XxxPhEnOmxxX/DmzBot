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

it("says whether the bot said anything there from a moment on, and not the server for itself", () => {
  const add = store.db.prepare("INSERT INTO outbox (id, conversation, purpose, bot, created_at, due_at) VALUES (?, 'v', 'notice', ?, ?, 1)");
  add.run("1", null, 9);
  add.run("2", "b", 5);
  const { saidSince } = createTrace(store);
  expect([saidSince("v", 5), saidSince("v", 6), saidSince("other", 1)]).toEqual([true, false, false]);
});

it("says whether an answer went there from a moment on, and a notice is none", () => {
  const add = store.db.prepare("INSERT INTO outbox (id, conversation, purpose, bot, created_at, due_at) VALUES (?, 'v', ?, 'b', ?, 1)");
  add.run("1", "notice", 9);
  add.run("2", "reply", 5);
  const { repliedSince } = createTrace(store);
  expect([repliedSince("v", 5), repliedSince("v", 6), repliedSince("other", 1)]).toEqual([true, false, false]);
});

it("knows who wrote in the day before the server stopped, however long ago that is: the last first, and only directly to a bot", () => {
  const DAY = 86_400_000, STOP = 10 * DAY;
  const wrote = (id: string, at: number, kind = "direct", owner: string | null = "b") => {
    if (kind === "direct") store.db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES (?, 'c', ?, x'00', 1, 1)").run(`k-${id}`, store.refOf("c", id));
    store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, owner, last_at) VALUES (?, 'c', ?, ?, ?, x'00', ?, 1)").run(id, store.refOf("c", id), kind, kind === "direct" ? `k-${id}` : null, owner);
    for (const when of [1, at]) store.db.prepare("INSERT INTO inbox (conversation, ref, at, received_at) VALUES (?, ?, 1, ?)").run(id, store.refOf(id, String(when)), when);
  };
  const { lately } = createTrace(store);
  expect(lately()).toEqual([]);
  wrote("early", STOP - DAY);
  wrote("last", STOP - 5);
  wrote("before", STOP - DAY - 1);
  wrote("group", STOP - 1, "group");
  wrote("nobodys", STOP - 1, "direct", null);
  store.db.prepare("INSERT INTO outbox (id, conversation, purpose, created_at, due_at) VALUES ('o', 'last', 'reply', ?, 1)").run(STOP);
  expect(lately()).toEqual([{ conversation: "last", channel: "c", contact: "k-last", bot: "b" }, { conversation: "early", channel: "c", contact: "k-early", bot: "b" }]);
});

it("says what became of a line of the web on its way out", () => {
  const add = store.db.prepare("INSERT INTO outbox (id, conversation, purpose, thread, message, state, why, created_at, due_at) VALUES (?, 'v', 'reply', 't', ?, ?, ?, 1, 1)");
  add.run("1", "waiting", "waiting", null);
  add.run("2", "sending", "sending", null);
  add.run("3", "sent", "sent", null);
  add.run("4", "failed", "failed", "blocked");
  const { leftAs } = createTrace(store);
  expect(["waiting", "sending", "sent", "failed", "other"].map((message) => leftAs("t", message))).toEqual([{ is: "going" }, { is: "going" }, { is: "sent" }, { is: "failed", why: "blocked" }, null]);
});

it("counts the messages of a line that did not leave, each once", () => {
  const add = store.db.prepare("INSERT INTO outbox (id, conversation, purpose, thread, message, state, created_at, due_at) VALUES (?, 'v', 'reply', ?, ?, ?, 1, 1)");
  add.run("1", "t", "a", "failed");
  add.run("2", "t", "a", "failed");
  add.run("3", "t", "b", "sent");
  add.run("4", "t", null, "failed");
  add.run("5", "another", "c", "failed");
  const { failedOf } = createTrace(store);
  expect([failedOf("t"), failedOf("another"), failedOf("none")]).toEqual([1, 1, 0]);
});
