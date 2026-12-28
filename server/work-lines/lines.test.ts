import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createSeal } from "../event-channels/seal.ts";
import { WORK_LINES_DB_FILE } from "./db.ts";
import { openWorkLines, type WorkLines } from "./lines.ts";

let dir: string;
const opened: WorkLines[] = [];
const open = (at = dir) => { const lines = openWorkLines(at); opened.push(lines); return lines; };
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-work-lines-")); });
afterEach(() => { for (const lines of opened.splice(0)) lines.close(); rmSync(dir, { recursive: true, force: true }); });

const key = (value: string) => createSeal(mkdtempSync(join(dir, "key-"))).ref("subject", "orders", value);
const file = () => join(dir, WORK_LINES_DB_FILE);

describe("the line of a key", () => {
  it("is the same for the same bot, origin, source and key, also after a restart", () => {
    const lines = open(), ref = key("order 1");
    const first = lines.lineFor({ bot: "b1", origin: "item", source: "orders", ref, label: "order" });
    expect(first).toMatchObject({ bot: "b1", origin: "item", source: "orders", ref, label: "order" });
    expect(first.id).toMatch(/^[\w-]{1,200}$/);
    expect(lines.lineFor({ bot: "b1", origin: "item", source: "orders", ref, label: "order" })).toEqual(first);
    lines.close();
    expect(open().lineFor({ bot: "b1", origin: "item", source: "orders", ref, label: "order" })).toEqual(first);
  });

  it("is one line when two notices of a new key arrive together, also through two handles", async () => {
    const one = open(), two = open(), ref = key("batch 7");
    const input = { bot: "b1", origin: "item", source: "batches", ref } as const;
    const got = await Promise.all([one, two, one, two].map(async (lines) => { await Promise.resolve(); return lines.lineFor(input).id; }));
    expect(new Set(got).size).toBe(1);
    expect(one.linesOf("b1")).toHaveLength(1);
  });

  it("is another for another bot, origin or source with the same key", () => {
    const lines = open(), ref = key("order 1");
    const ids = [
      lines.lineFor({ bot: "b1", origin: "item", source: "orders", ref }), lines.lineFor({ bot: "b2", origin: "item", source: "orders", ref }),
      lines.lineFor({ bot: "b1", origin: "contact", source: "orders", ref }), lines.lineFor({ bot: "b1", origin: "item", source: "batches", ref }),
    ].map(({ id }) => id);
    expect(new Set(ids).size).toBe(4);
    expect(lines.linesOf("b2").map(({ id }) => id)).toEqual([ids[1]]);
  });

  it("is always a new one without a key", () => {
    const lines = open(), input = { bot: "b1", origin: "item", source: "orders", ref: null } as const;
    expect(lines.lineFor(input).id).not.toBe(lines.lineFor(input).id);
  });

  it("takes the label the configuration has now", () => {
    const lines = open(), input = { bot: "b1", origin: "item", source: "orders", ref: key("order 1") } as const;
    const { id } = lines.lineFor({ ...input, label: "order" });
    expect(lines.lineFor({ ...input, label: "purchase" })).toMatchObject({ id, label: "purchase" });
    expect(lines.lineFor(input)).toMatchObject({ id, label: null });
  });

  it("never keeps the key's value: a reference that is not keyed is refused without being repeated", () => {
    const lines = open(), value = "order-4471-of-ada";
    lines.lineFor({ bot: "b1", origin: "item", source: "orders", ref: key(value) });
    for (const origin of ["item", "contact", "group"] as const) {
      let said = "";
      try { lines.lineFor({ bot: "b1", origin, source: "orders", ref: value }); } catch (error) { said = String(error); }
      expect(said).toContain("keyed reference");
      expect(said).not.toContain(value);
    }
    const bytes = readdirSync(dir).filter((name) => name.startsWith(WORK_LINES_DB_FILE)).map((name) => readFileSync(join(dir, name)).toString("latin1")).join("");
    expect(bytes).toContain("orders");
    expect(bytes).not.toContain(value);
  });
});

describe("the sessions of a line", () => {
  const lineOf = (lines: WorkLines, bot: string, value: string) => lines.lineFor({ bot, origin: "item", source: "orders", ref: key(value) }).id;

  it("are its conversations, and a conversation is of one line only", () => {
    const lines = open(), line = lineOf(lines, "b1", "order 1"), other = lineOf(lines, "b1", "order 2");
    lines.openSession(line, "t1");
    lines.openSession(line, "t1");
    lines.openSession(line, "t2");
    expect([lines.lineOfThread("t1")?.id, lines.lineOfThread("t2")?.id, lines.lineOfThread("t3")]).toEqual([line, line, null]);
    expect(lines.sessionsOf(line).map(({ thread }) => thread)).toEqual(["t1", "t2"]);
    expect(() => lines.openSession(other, "t1")).toThrow(/another line/);
    expect(() => lines.openSession("nowhere", "t9")).toThrow(/no such line/i);
    expect(lines.lineOfThread("t1")?.id).toBe(line);
  });

  it("end once, and the first outcome stays", () => {
    const lines = open(), line = lineOf(lines, "b1", "order 1");
    lines.openSession(line, "t1");
    expect(lines.sessionsOf(line)[0]).toMatchObject({ endedAt: null, outcome: null });
    lines.endSession("t1", "done");
    lines.endSession("t1", "failed");
    lines.endSession("unknown", "done");
    expect(lines.sessionsOf(line)[0]).toMatchObject({ outcome: "done", to: null, endedAt: expect.any(Number) });
  });

  it("handed over points to the line that goes on, and the one that receives to the session it came from", () => {
    const lines = open(), ref = key("contact 1");
    const gave = lines.lineFor({ bot: "b1", origin: "contact", source: "door", ref }).id, got = lines.lineFor({ bot: "b2", origin: "contact", source: "door", ref }).id;
    lines.openSession(gave, "t1");
    expect(() => lines.endSession("t1", "handed-over")).toThrow(/destination/);
    expect(() => lines.endSession("t1", "done", got)).toThrow(/destination/);
    lines.endSession("t1", "handed-over", got);
    lines.openSession(got, "t2", "t1");
    expect(lines.sessionsOf(gave)[0]).toMatchObject({ outcome: "handed-over", to: got });
    expect(lines.sessionsOf(got)[0]).toMatchObject({ thread: "t2", from: "t1", outcome: null });
  });

  it("forgotten one by one: the line goes with the last", () => {
    const lines = open(), line = lineOf(lines, "b1", "order 1");
    lines.openSession(line, "t1");
    lines.openSession(line, "t2");
    expect(lines.forgetThread("t1")).toEqual({ lineGone: null });
    expect(lines.lineOfThread("t2")?.id).toBe(line);
    expect(lines.forgetThread("t2")).toEqual({ lineGone: line });
    expect(lines.linesOf("b1")).toEqual([]);
    expect(lines.forgetThread("t2")).toEqual({ lineGone: null });
  });
});

describe("the file of lines", () => {
  it.skipIf(process.platform === "win32")("is the server user's alone", () => {
    open().lineFor({ bot: "b1", origin: "item", source: "orders", ref: null });
    for (const name of readdirSync(dir).filter((name) => name.startsWith(WORK_LINES_DB_FILE))) expect([name, statSync(join(dir, name)).mode & 0o777]).toEqual([name, 0o600]);
    opened.splice(0)[0]!.close();
    chmodSync(file(), 0o644);
    open();
    expect(statSync(file()).mode & 0o777).toBe(0o600);
  });

  it.each([["damaged", "not a database, not at all\n".repeat(200)], ["empty", ""]])("%s: says why and is left as it is", (_, text) => {
    writeFileSync(file(), text);
    expect(() => openWorkLines(dir)).toThrow(/work-lines\.db could not be read/);
    expect(readFileSync(file(), "utf8")).toBe(text);
  });

  it("of a newer version: says so and is left as it is", () => {
    open().lineFor({ bot: "b1", origin: "item", source: "orders", ref: null });
    opened.splice(0)[0]!.close();
    const raw = new DatabaseSync(file());
    raw.exec("PRAGMA user_version = 99");
    raw.close();
    expect(() => openWorkLines(dir)).toThrow(/work-lines\.db was written by a newer version of DmzBot \(schema 99/);
    const after = new DatabaseSync(file(), { readOnly: true });
    expect(after.prepare("SELECT count(*) AS n FROM lines").get()).toEqual({ n: 1 });
    after.close();
  });

  it("is born whole: a start that stopped before it was ready leaves no file in its place", () => {
    writeFileSync(`${file()}.new`, "half");
    open().lineFor({ bot: "b1", origin: "item", source: "orders", ref: null });
    expect(existsSync(`${file()}.new`)).toBe(false);
  });
});

describe("a session opened by its key", () => {
  const item = (ref: string | null) => ({ bot: "b1", origin: "item" as const, source: "orders", ref, label: "order" });

  it("is made with its line, and asked again it is the same, also with a line of its own", () => {
    const lines = open(), ref = key("order 1");
    const first = lines.startSession(item(ref), "t1");
    expect(lines.startSession(item(ref), "t2")).toEqual(first);
    expect(lines.sessionsOf(first.id).map(({ thread }) => thread)).toEqual(["t1", "t2"]);
    const alone = lines.startSession(item(null), "t3", "t1");
    expect(lines.startSession(item(null), "t3")).toEqual(alone);
    expect(lines.linesOf("b1")).toHaveLength(2);
    expect(lines.sessionsOf(alone.id)).toMatchObject([{ thread: "t3", from: "t1" }]);
  });
});

describe("work handed on from a line", () => {
  const ref = (one: string) => key(one);

  it("keeps the line it entered at, whatever number of bots it went through, also once that line is gone and after a restart", () => {
    const lines = open(), first = lines.startSession({ bot: "b1", origin: "item", source: "orders", ref: ref("order 1") }, "t1");
    const second = lines.startSession({ bot: "b2", origin: "item", source: "orders", ref: ref("order 1") }, "t2", undefined, first.id);
    const third = lines.lineFor({ bot: "b3", origin: "item", source: "orders", ref: ref("order 1") });
    lines.openSession(third.id, "t3", undefined, first.id);
    lines.endSession("t2", "done");
    expect([lines.sessionOf("t1"), lines.sessionOf("t2"), lines.sessionOf("t3")].map((one) => one?.rootLine)).toEqual([null, first.id, first.id]);
    const found = [{ thread: "t2", line: second.id }, { thread: "t3", line: third.id }];
    expect(lines.sessionsFrom(first.id), "open and ended").toEqual(found);
    expect([lines.sessionsFrom(second.id), lines.sessionsFrom(third.id)], "only the first").toEqual([[], []]);
    expect(lines.forgetThread("t1")).toEqual({ lineGone: first.id });
    lines.close();
    expect(open().sessionsFrom(first.id)).toEqual(found);
  });

  it("is found in a room or a conversation with no line of its own, by the work, until that conversation goes", () => {
    const lines = open(), first = lines.startSession({ bot: "b1", origin: "item", source: "orders", ref: ref("order 1") }, "t1");
    lines.handedInto(first.id, "hall", "work-1", true);
    lines.handedInto(first.id, "hall", "work-1", true);
    lines.handedInto(first.id, "hall", "work-2", true);
    lines.handedInto(first.id, "chat", "work-3", false);
    expect(lines.sessionsFrom(first.id)).toEqual([{ thread: "hall", line: null, work: "work-1", room: true }, { thread: "hall", line: null, work: "work-2", room: true }, { thread: "chat", line: null, work: "work-3" }]);
    expect(lines.lineOfThread("hall"), "no line of its own").toBeNull();
    lines.forgetThread("hall");
    expect(lines.sessionsFrom(first.id)).toEqual([{ thread: "chat", line: null, work: "work-3" }]);
  });

  it("names, once it is gone, the lines that hold nothing but what came from lines that are gone, whose memory goes with it", () => {
    const lines = open(), item = (bot: string) => ({ bot, origin: "item" as const, source: "orders", ref: ref("order 1") });
    const first = lines.startSession(item("b1"), "t1"), second = lines.startSession(item("b5"), "t5");
    const only = lines.startSession(item("b2"), "t2", undefined, first.id), mixed = lines.startSession(item("b3"), "t3", undefined, first.id), both = lines.startSession(item("b4"), "t4", undefined, first.id);
    lines.openSession(mixed.id, "t3b");
    lines.openSession(both.id, "t4b", undefined, second.id);
    expect([lines.rootsOf(only.id), lines.rootsOf(both.id), lines.rootsOf(first.id)]).toEqual([[first.id], [first.id, second.id], []]);
    expect(lines.leftBy(first.id), "still there").toEqual([]);
    lines.forgetThread("t1");
    expect(lines.leftBy(first.id)).toEqual([only.id]);
    lines.forgetThread("t5");
    expect(lines.leftBy(second.id)).toEqual([both.id]);
  });

  it("opens a file that was made before it was kept", () => {
    open().startSession({ bot: "b1", origin: "item", source: "orders", ref: null }, "t1");
    opened.splice(0)[0]!.close();
    const raw = new DatabaseSync(file());
    raw.exec("DROP TABLE handed_into; DROP INDEX sessions_root; ALTER TABLE sessions DROP COLUMN root_line");
    raw.close();
    expect(open().sessionOf("t1")).toMatchObject({ thread: "t1", rootLine: null });
  });
});
