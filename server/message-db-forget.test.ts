import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { DATA_DIR } from "./config.ts";
import { closeMessageDb, deleteThread, forgetThreadCopies, indexMemoryFile, insertMessage, insertNotificationLog, prepared, saveChatFollowup, settleChatFollowups, withCommandReceipt, recallMessages, removeMemoryFile, updateMessage } from "./message-db.ts";
import { ensureSearchIndex } from "./cjk-search.ts";
import { createForgetting, ensureForgetting } from "./message-db-forget.ts";
import type { Message } from "./store.ts";

/** What the registry says of it: with the server idle, and 40 thousand messages kept. */
const WITHIN_MS = 10_000;

const said = (id: string, text: string): Message => ({ id, at: 1_800_000_000_000, role: "user", kind: "text", text });
/** The files that hold these bytes. A word is looked for without its first letters, which an index may keep apart. */
const holding = (text: string) => ["messages.db", "messages.db-wal"].filter((name) => { try { return readFileSync(join(DATA_DIR, name)).includes(text); } catch { return false; } });
const due = () => prepared("SELECT search_index FROM words_to_forget").all().map((row) => row.search_index);
const gone = (text: string) => vi.waitFor(() => { expect(holding(text)).toEqual([]); expect(due()).toEqual([]); }, { timeout: WITHIN_MS, interval: 50 });
/** Enough of others' for the index not to be put together by chance. */
function others(count: number) {
  prepared("BEGIN").run();
  for (let n = 0; n < count; n++) insertMessage(`other-${n % 20}`, said(`o${n}`, `order ${n} of plain shirts for customer ${n * 7919}`));
  prepared("COMMIT").run();
}

beforeEach(() => { for (const table of ["messages", "words_to_forget"]) prepared(`DELETE FROM ${table}`).run(); });
afterEach(() => { vi.useRealTimers(); closeMessageDb(); });

it("takes the text of a deleted conversation out of the file at once, and its words from the search soon after", async () => {
  others(1_003);
  insertMessage("t", said("m", "the qzxheliotrope order is qzxlate"));
  expect(holding("heliotrope order is")).not.toEqual([]);
  deleteThread("t");
  expect(holding("heliotrope order is"), "the text, when the deletion returns").toEqual([]);
  expect(due(), "nothing of which conversation").toEqual(["messages_fts"]);
  await gone("heliotrope");
  expect(recallMessages("shirts", ["other-1"]).length, "what stays is still found").toBeGreaterThan(0);
  prepared("INSERT INTO messages_fts(messages_fts, rank) VALUES('integrity-check', 1)").run();
}, 30_000);

it("does the same with what a message said before it was changed, and with a memory file", async () => {
  others(1_003);
  insertMessage("t", said("m", "the qzxheliotrope order"));
  indexMemoryFile("bot", "notes.md", "qzxamaranth is preferred", { mtimeMs: 1, bytes: 1 });
  updateMessage("t", said("m", "the other order"));
  removeMemoryFile("bot", "notes.md");
  await gone("heliotrope");
  await gone("amaranth");
}, 30_000);

it("owes nothing for an answer that grows, nor for a change that keeps the words", () => {
  insertMessage("t", said("m", "The order"));
  updateMessage("t", said("m", "The order is on its way"));
  updateMessage("t", { ...said("m", "The order is on its way"), reactions: [] });
  expect(due()).toEqual([]);
});

it("gives way to who writes, and lets the server do the rest between its steps", async () => {
  others(3_000);
  insertMessage("t", said("m", "the qzxheliotrope order"));
  deleteThread("t");
  for (let n = 0; n < 60; n++) { insertMessage("busy", said(`b${n}`, `line ${n}`)); await delay(50); }
  expect(due(), "three seconds of a conversation under way").toEqual(["messages_fts"]);
  let served = 0;
  const serving = setInterval(() => { served += 1; }, 1);
  await gone("heliotrope");
  clearInterval(serving);
  expect(served).toBeGreaterThan(10);
  expect(prepared("SELECT count(*) AS n FROM messages WHERE thread_id = 'busy'").get()).toEqual({ n: 60 });
}, 30_000);

/** A database of its own, with what is counted here: how often its index was put together. */
async function own(run: (box: { db: DatabaseSync; left: () => number }) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "dmz-forget-")), db = new DatabaseSync(join(dir, "x.db"));
  try {
    db.exec("PRAGMA journal_mode = WAL");
    for (const [table, fts] of [["messages", "messages_fts"], ["memory_files", "memory_fts"]] as const) {
      db.exec(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, text TEXT)`);
      ensureSearchIndex(db, { table, fts, view: `${fts}_view`, triggerPrefix: fts });
    }
    ensureForgetting(db);
    for (let n = 0; n < 300; n++) db.prepare("INSERT INTO messages (text) VALUES (?)").run(`order ${n}`);
    await run({ db, left: () => db.prepare("SELECT 1 FROM words_to_forget").all().length });
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
}

it("does not wait forever for a server where someone always writes", () => own(async ({ db, left }) => {
  const forgetting = createForgetting(() => db, { patienceMs: 500 });
  db.exec("DELETE FROM messages WHERE id = 7");
  const writing = setInterval(() => { db.exec("INSERT INTO messages (text) VALUES ('one more')"); forgetting.wrote(); }, 20);
  try {
    forgetting.deleted(db);
    expect(left()).toBe(1);
    await vi.waitFor(() => { expect(left()).toBe(0); }, { timeout: WITHIN_MS, interval: 50 });
  } finally { clearInterval(writing); }
}), 20_000);

it("puts it together seldom for texts that change all the time, and at once for a deletion", () => own(async ({ db, left }) => {
  const forgetting = createForgetting(() => db, { restOf: () => 60_000 });
  const change = (text: string) => { db.prepare("UPDATE messages SET text = ? WHERE id = 7").run(text); forgetting.wrote(); };
  const done = () => vi.waitFor(() => { expect(left()).toBe(0); }, { timeout: WITHIN_MS, interval: 50 });
  change("first");
  await done();
  change("second");
  await delay(3_000);
  expect(left(), "it was done a moment ago").toBe(1);
  db.exec("DELETE FROM messages WHERE id = 8");
  forgetting.deleted(db);
  await done();
}), 30_000);

it("is taken up again by the server that starts after one that died in between", async () => {
  others(1_003);
  insertMessage("t", said("m", "the qzxheliotrope order"));
  closeMessageDb();
  const died = spawnSync(process.execPath, ["--input-type=module", "-e", `
    const { deleteThread } = await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/message-db.ts")).href)});
    deleteThread("t");
    process.kill(process.pid, "SIGKILL");
  `], { env: { ...process.env, DMZ_DATA_DIR: DATA_DIR }, encoding: "utf8" });
  expect([died.signal, died.stderr]).toEqual(["SIGKILL", ""]);
  expect(holding("heliotrope"), "it died before the words went").not.toEqual([]);
  expect(due()).toEqual(["messages_fts"]);
  await gone("heliotrope");
}, 60_000);

it("forgets what holds a conversation's words besides its rows, and nothing of another's nor a send still to go", () => {
  for (const table of ["notification_log", "command_receipts", "chat_followups"]) prepared(`DELETE FROM ${table}`).run();
  for (const thread of ["t", "t-longer"]) {
    insertNotificationLog({ id: `n-${thread}`, at: 1, kind: "message", botId: "b", botName: "B", threadId: thread, title: "t", body: `qzxnotice of ${thread}` } as never);
    withCommandReceipt("hook.ingest", `${thread}:k`, () => `qzxreceipt of ${thread}`, 1);
    saveChatFollowup({ id: `sent-${thread}`, kind: "direct", ownerId: "b", threadId: thread, payload: { text: `qzxsettled of ${thread}` } } as never);
    settleChatFollowups([`sent-${thread}`], "dispatched" as never);
    saveChatFollowup({ id: `waits-${thread}`, kind: "direct", ownerId: "b", threadId: thread, payload: { text: "waits" } } as never);
  }
  forgetThreadCopies(["t"]);
  const column = (sql: string) => prepared(sql).all().map((row) => String(Object.values(row)[0])).sort();
  expect(column("SELECT thread_id FROM notification_log")).toEqual(["t-longer"]);
  expect(column("SELECT key FROM command_receipts")).toEqual(["t-longer:k"]);
  expect(column("SELECT id FROM chat_followups")).toEqual(["sent-t-longer", "waits-t", "waits-t-longer"]);
  for (const word of ["qzxnotice of t", "qzxreceipt of t", "qzxsettled of t"]) {
    const bytes = readFileSync(join(DATA_DIR, "messages.db-wal")).toString("latin1");
    expect(new RegExp(`${word}(?!-longer)`).test(bytes), `${word} in the journal`).toBe(false);
  }
});
