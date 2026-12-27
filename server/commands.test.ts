import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCommand, commandReceipt, pruneCommandReceipts } from "./commands.ts";
import { DATA_DIR } from "./config.ts";
import { closeMessageDb, deleteThreads, insertMessage, readThread } from "./message-db.ts";
import type { Message } from "./store.ts";

const msg = (id: string, text: string): Message => ({ id, role: "bot", kind: "text", text, at: 1 });

describe("runCommand", () => {
  beforeEach(() => {
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
    mkdirSync(DATA_DIR, { recursive: true });
  });

  it("applies a new command once and returns its result", () => {
    let applied = 0;
    const result = runCommand({ kind: "digest.append", key: "t1:turn-1" }, () => {
      applied += 1;
      return { digestId: "d1" };
    });
    expect(result).toEqual({ digestId: "d1" });
    expect(applied).toBe(1);
  });

  it("returns the stored result on a repeat of the same kind and key without applying again", () => {
    let applied = 0;
    const apply = () => {
      applied += 1;
      return { digestId: `d${applied}` };
    };
    const first = runCommand({ kind: "digest.append", key: "t1:turn-1" }, apply);
    const second = runCommand({ kind: "digest.append", key: "t1:turn-1" }, apply);
    expect(second).toEqual(first);
    expect(applied).toBe(1);
  });

  it("keeps commands of different kinds apart even when the key matches", () => {
    runCommand({ kind: "digest.append", key: "shared" }, () => "a");
    const other = runCommand({ kind: "hook.ingest", key: "shared" }, () => "b");
    expect(other).toBe("b");
  });

  it("expires receipts older than 30 days and keeps the rest", () => {
    const day = 24 * 60 * 60_000;
    const now = 100 * day;
    runCommand({ kind: "digest.append", key: "old" }, () => "a", () => now - 30 * day - 1);
    runCommand({ kind: "digest.append", key: "edge" }, () => "b", () => now - 30 * day);
    pruneCommandReceipts(now);
    expect(commandReceipt("digest.append", "old")).toBeNull();
    expect(commandReceipt("digest.append", "edge")).not.toBeNull();
  });

  it("only logs a failure to expire them: it runs on a timer, where a throw would close the server", () => {
    runCommand({ kind: "digest.append", key: "stuck" }, () => "a", () => 1);
    const database = new DatabaseSync(join(DATA_DIR, "messages.db"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      database.exec("CREATE TRIGGER reject_test_expiry BEFORE DELETE ON command_receipts BEGIN SELECT RAISE(ABORT, 'fixture expiry failure'); END");
      expect(() => pruneCommandReceipts()).not.toThrow();
      expect(logged).toHaveBeenCalledWith(expect.stringContaining("command receipts"), "fixture expiry failure");
    } finally {
      logged.mockRestore();
      database.exec("DROP TRIGGER IF EXISTS reject_test_expiry");
      database.close();
    }
    pruneCommandReceipts();
    expect(commandReceipt("digest.append", "stuck")).toBeNull();
  });

  it("erases a deleted conversation's receipts, and no other conversation's", () => {
    runCommand({ kind: "digest.append", key: "t1:turn-1" }, () => "its words");
    runCommand({ kind: "hook.ingest", key: "t1:turn-1:tool-1" }, () => "its words");
    runCommand({ kind: "digest.append", key: "t10:turn-1" }, () => "another");
    deleteThreads(["t1"]);
    expect(commandReceipt("digest.append", "t1:turn-1")).toBeNull();
    expect(commandReceipt("hook.ingest", "t1:turn-1:tool-1")).toBeNull();
    expect(commandReceipt("digest.append", "t10:turn-1")).not.toBeNull();
  });

  it("writes the receipt and the command's rows in one transaction", () => {
    expect(() =>
      runCommand({ kind: "digest.append", key: "t1:turn-2" }, () => {
        insertMessage("t1", msg("m1", "half done"));
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(readThread("t1", "/nonexistent").messages).toEqual([]);
    expect(commandReceipt("digest.append", "t1:turn-2")).toBeNull();
    const retried = runCommand({ kind: "digest.append", key: "t1:turn-2" }, () => {
      insertMessage("t1", msg("m1", "done"));
      return "ok";
    });
    expect(retried).toBe("ok");
    expect(readThread("t1", "/nonexistent").messages.map((m) => m.text)).toEqual(["done"]);
  });

  it("survives a restart", () => {
    runCommand({ kind: "launch.acquire", key: "ticket-9" }, () => ({ slot: 3 }));
    closeMessageDb();
    let applied = 0;
    const again = runCommand({ kind: "launch.acquire", key: "ticket-9" }, () => {
      applied += 1;
      return { slot: 99 };
    });
    expect(again).toEqual({ slot: 3 });
    expect(applied).toBe(0);
    expect(commandReceipt("launch.acquire", "ticket-9")).toMatchObject({ kind: "launch.acquire", key: "ticket-9", result: { slot: 3 } });
  });
});

describe("runCommand nesting", () => {
  beforeEach(() => {
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
    mkdirSync(DATA_DIR, { recursive: true });
  });

  it("rolls back a failed inner command even when the outer caller handles its error", () => {
    runCommand({ kind: "outer", key: "one" }, () => {
      try {
        runCommand({ kind: "inner", key: "one" }, () => {
          insertMessage("nested", msg("partial", "must roll back"));
          throw new Error("inner failed");
        });
      } catch {}
      insertMessage("nested", msg("complete", "kept"));
      return "outer completed";
    });
    expect(readThread("nested", "/nonexistent").messages.map(message => message.id)).toEqual(["complete"]);
    expect(commandReceipt("inner", "one")).toBeNull();
    expect(commandReceipt("outer", "one")?.result).toBe("outer completed");
  });

  it("lets apply use the store's own transactional writes and keeps them atomic with the receipt", async () => {
    const { appendMessage } = await import("./message-db.ts");
    // appendMessage opens its own transaction; inside a command it must join
    // the command's transaction instead of failing with "nested transaction".
    runCommand({ kind: "digest.append", key: "t9:turn-1" }, () => {
      appendMessage("t9", msg("d1", "[digest] one"));
      return "ok";
    });
    expect(readThread("t9", "/nonexistent").messages.map((m) => m.text)).toEqual(["[digest] one"]);
    expect(commandReceipt("digest.append", "t9:turn-1")).not.toBeNull();
    expect(() =>
      runCommand({ kind: "digest.append", key: "t9:turn-2" }, () => {
        appendMessage("t9", msg("d2", "[digest] two"));
        throw new Error("late failure");
      }),
    ).toThrow("late failure");
    expect(readThread("t9", "/nonexistent").messages.map((m) => m.text)).toEqual(["[digest] one"]);
    expect(commandReceipt("digest.append", "t9:turn-2")).toBeNull();
  });
});
