import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { writeFileAtomic } from "./atomic.ts";
import { ThreadStarters } from "./thread-starters.ts";

// Spied, not replaced: every save still reaches the disk, and the tests count them.
vi.mock("./atomic.ts", { spy: true });

const ANA = `p_${"a".repeat(22)}`;
const DIEGO = `p_${"d".repeat(22)}`;
const nextTick = () => new Promise((resolve) => setImmediate(resolve));
const writesTo = (write: typeof writeFileAtomic, file: string) => vi.mocked(write).mock.calls.filter(([path]) => path === file).length;

describe("ThreadStarters", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "dmz-thread-starters-"));
    file = join(dir, "thread-starters.json");
    vi.mocked(writeFileAtomic).mockClear();
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const saved = () => JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
  const writes = () => writesTo(writeFileAtomic, file);

  it("starts with nobody recorded and nothing to refuse when the file is not there yet", () => {
    const starters = new ThreadStarters(file);

    expect([starters.refusal(), starters.get("t-1")]).toEqual([null, undefined]);
    expect([writes(), existsSync(file)]).toEqual([0, false]);
  });

  it.each([
    ["empty", ""],
    ["only NUL bytes, as a lost write leaves it", "\0\0\0\0"],
    ["not JSON", `{"t-1": "${ANA}"`],
    ["a list", `["t-1", "${ANA}"]`],
    ["null", "null"],
    ["a number", "42"],
  ])("refuses a file that is %s, and leaves it as it is", (_label, text) => {
    writeFileSync(file, text);
    const starters = new ThreadStarters(file);

    expect(starters.refusal()).toMatch(/^thread-starters\.json cannot be read .*Restore it from a backup.*bots\.manage/);
    expect(starters.refusal()).toContain(file);
    expect([writes(), readFileSync(file, "utf8")]).toEqual([0, text]);
  });

  it("refuses a file it cannot read at all", () => {
    mkdirSync(file);
    const starters = new ThreadStarters(file);

    expect(starters.refusal()).toMatch(/^thread-starters\.json cannot be read \(EISDIR/);
    expect(writes()).toBe(0);
  });

  it("reads past a byte-order mark", () => {
    writeFileSync(file, `\uFEFF${JSON.stringify({ "t-1": ANA })}`);
    const starters = new ThreadStarters(file);

    expect([starters.refusal(), starters.get("t-1")]).toEqual([null, ANA]);
  });

  it("keeps the readable entries of a readable file, and says how many it dropped", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    writeFileSync(file, JSON.stringify({ "t-1": ANA, "t-2": "not a person", "bad id!": DIEGO, "t-3": 7, "t-4": DIEGO }));
    const starters = new ThreadStarters(file);

    expect([starters.refusal(), starters.get("t-1"), starters.get("t-4"), starters.get("t-2")]).toEqual([null, ANA, DIEGO, undefined]);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/dropped 3 unreadable entries/));
    warn.mockRestore();
  });

  it("keeps the person of the oldest conversation past 50,000 conversations", () => {
    const many: Record<string, string> = {};
    for (let n = 0; n < 50_000; n++) many[`t-${n}`] = n === 0 ? ANA : DIEGO;
    writeFileSync(file, JSON.stringify(many));
    const starters = new ThreadStarters(file);

    starters.set("t-50000", DIEGO);

    expect(starters.get("t-0")).toBe(ANA);
    expect(new ThreadStarters(file).get("t-0")).toBe(ANA);
    expect(Object.keys(saved())).toHaveLength(50_001);
  });

  it("forgets a deleted conversation's person and saves the rest", async () => {
    const starters = new ThreadStarters(file);
    starters.set("t-gone", ANA);
    starters.set("t-kept", DIEGO);

    starters.forget("t-gone");
    await nextTick();

    expect(starters.get("t-gone")).toBeUndefined();
    expect(saved()).toEqual({ "t-kept": DIEGO });
    expect(new ThreadStarters(file).get("t-gone")).toBeUndefined();
  });

  it("saves the conversations forgotten in one tick once, at the end of it", async () => {
    const starters = new ThreadStarters(file);
    for (let n = 0; n < 500; n++) starters.set(`t-${n}`, ANA);
    starters.set("t-kept", DIEGO);
    const before = writes();

    for (let n = 0; n < 500; n++) starters.forget(`t-${n}`);
    expect(writes() - before).toBe(0);
    await nextTick();

    expect(writes() - before).toBe(1);
    expect(saved()).toEqual({ "t-kept": DIEGO });
  });

  it("takes the pending forgets into a new conversation's save, without saving again", async () => {
    const starters = new ThreadStarters(file);
    starters.set("t-gone", ANA);
    const before = writes();

    starters.forget("t-gone");
    starters.set("t-new", DIEGO);
    expect(saved()).toEqual({ "t-new": DIEGO });
    await nextTick();

    expect(writes() - before).toBe(1);
  });

  it("does not rewrite the file for a conversation it never had", async () => {
    const starters = new ThreadStarters(file);
    starters.set("t-kept", DIEGO);
    rmSync(file);
    const before = writes();

    starters.forget("t-unknown");
    await nextTick();

    expect(writes() - before).toBe(0);
    expect(existsSync(file)).toBe(false);
    expect(starters.get("t-kept")).toBe(DIEGO);
  });

  it("does not throw into a deletion when the file cannot be written", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const starters = new ThreadStarters(join(dir, "missing", "thread-starters.json"));
    starters.set("t-gone", ANA);

    expect(() => starters.forget("t-gone")).not.toThrow();
    await nextTick();
    expect(starters.get("t-gone")).toBeUndefined();
    warn.mockRestore();
  });
});

describe("ThreadStarters on the store's deletion of many conversations", () => {
  let home: string;
  afterEach(async () => {
    const { closeMessageDb } = await import("./message-db.ts");
    closeMessageDb();
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
  });

  it("saves once for one delete of several conversations, as the server hears it", async () => {
    home = mkdtempSync(join(tmpdir(), "dmz-thread-starters-store-"));
    vi.resetModules();
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    const atomic = await import("./atomic.ts");
    const { Store } = await import("./store.ts");
    const { ThreadStarters: Starters } = await import("./thread-starters.ts");
    const store = new Store(() => ({ instanceId: "claude", model: "m" }));
    const bot = store.createBot();
    const file = join(home, "thread-starters.json");
    const starters = new Starters(file);
    const threads = Array.from({ length: 5 }, () => store.createTask(bot.id)!.threadId);
    for (const threadId of threads) starters.set(threadId, ANA);
    // The same subscription server/index.ts makes, in its "thread.deleted" case.
    store.onChange((change) => { if (change.type === "thread.deleted") starters.forget(change.threadId); });
    const before = writesTo(atomic.writeFileAtomic, file);

    expect(store.deleteTasks(bot.id, threads)!.deleted).toHaveLength(5);
    await nextTick();

    expect(writesTo(atomic.writeFileAtomic, file) - before).toBe(1);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({});
  });
});
