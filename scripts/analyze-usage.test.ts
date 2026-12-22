import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { analyzeUsage } from "./analyze-usage.mjs";

const dir = mkdtempSync(join(tmpdir(), "dmz-analyze-usage-"));
const at = "2026-12-20T10:00:00.000Z";
const T0 = Date.parse(at);
const row = (turnId: string, extra: Record<string, unknown> = {}) => ({
  at, botId: "bot-1", botName: "PRIVATE BOT NAME", threadId: "th", turnId, instanceId: "i", driverKind: "claudeAgent", model: "m",
  input: 1000, output: 100, cachedInput: 600, costUsd: 0.5, trigger: { kind: "owner" }, ...extra,
});
const step = (turnId: string, n: number, contextTokens: number, output: number) =>
  ({ kind: "step", id: `s${turnId}${n}`, threadId: "th", turnId, startedAt: T0 + n * 1000, contextTokens, tokens: { input: contextTokens, cachedInput: 0, output } });
const tool = (turnId: string, n: number, name: string, detail?: string, status = "ok") =>
  ({ kind: "tool", id: `t${turnId}${n}`, threadId: "th", turnId, name, ...(detail ? { detail } : {}), startedAt: T0 + n * 1000 + 500, status, timedBy: "engine" });

beforeAll(() => {
  mkdirSync(join(dir, "usage", "spans"), { recursive: true });
  writeFileSync(join(dir, "usage", "2026-12.jsonl"), [
    row("old"),
    row("a", { promptBytes: { stable: 30, volatile: 10 }, sections: { persona: [30, "aaaaaaaa"], memory: [10, "bbbbbbbb"] }, effort: "low", skills: ["dashboards"], start: { how: "cold", firstTokenMs: 100, sendToFirstTokenMs: 200 } }),
    row("b", { promptBytes: { stable: 30, volatile: 20 }, sections: { persona: [30, "aaaaaaaa"], memory: [20, "cccccccc"] }, start: { how: "warm", firstTokenMs: 300 } }),
    "not json",
  ].map((line) => typeof line === "string" ? line : JSON.stringify(line)).join("\n") + "\n");
  writeFileSync(join(dir, "usage", "spans", "2026-12-20.jsonl"), [
    step("a", 0, 1000, 50), tool("a", 0, "mcp__agents__skill_read", "dashboards"), step("a", 1, 3050, 20),
    tool("a", 1, "Bash", "PRIVATE COMMAND", "error"), step("a", 2, 3070, 5), tool("b", 0, "cat PRIVATE-FILE.txt"),
  ].map((line) => JSON.stringify(line)).join("\n") + "\n");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const snapshot = () => readdirSync(join(dir, "usage"), { recursive: true }).map((name) => `${String(name)}:${statSync(join(dir, "usage", String(name))).mtimeMs}`);

describe("analyze-usage", () => {
  it("adds up turns, sections, tool results, skills and starts", () => {
    const report = analyzeUsage(dir);
    expect(report.turns).toEqual({ all: 3, withSections: 2, input: 3000, output: 300, cachedInput: 1800, cacheWrite: 0, costUsd: 1.5 });
    expect(report.sections.persona).toEqual({ turns: 2, meanBytes: 30, versions: 1 });
    expect(report.sections.memory).toEqual({ turns: 2, meanBytes: 15, versions: 2 });
    // 3050 - 1000 - 50 tokens came in with skill_read; 3070 - 3050 - 20 with Bash.
    expect(report.tools["mcp__agents__skill_read"]).toEqual({ calls: 1, errors: 0, measured: 1, resultTokens: 2000, resultBytes: 8000 });
    expect(report.tools.Bash).toEqual({ calls: 1, errors: 1, measured: 1, resultTokens: 0, resultBytes: 0 });
    // Codex and ACP agents name a shell step after the command itself.
    expect(report.tools.other).toEqual({ calls: 1, errors: 0, measured: 0, resultTokens: 0, resultBytes: 0 });
    expect(report.skills).toEqual({ injected: { dashboards: 1 }, loaded: { dashboards: 1 } });
    expect(report.starts).toEqual({ cold: { turns: 1, medianFirstTokenMs: 100, medianSendToFirstTokenMs: 200 }, warm: { turns: 1, medianFirstTokenMs: 300 } });
    expect(report.efforts).toEqual({ low: 1 });
  });

  it("tells a new conversation from a continued one, with the cache each wrote and the sections that changed for the bot", () => {
    const data = mkdtempSync(join(tmpdir(), "dmz-analyze-cases-"));
    mkdirSync(join(data, "usage"));
    const turn = (minute: number, botId: string, threadId: string, kind: string, extra: Record<string, unknown> = {}) => ({
      ...row(`${botId}-${minute}`), at: new Date(T0 + minute * 60_000 + 30_000).toISOString(), startedAt: new Date(T0 + minute * 60_000).toISOString(),
      botId, threadId, trigger: { kind }, ...extra,
    });
    const prompt = (stable: string, plan?: string) => ({ sections: { persona: [30, stable], ...(plan ? { plan: [10, plan] } : {}) } });
    try {
      writeFileSync(join(data, "usage", "2026-12.jsonl"), [
        // Booked out of order: a teammate's turn can end before one that began earlier.
        turn(3, "b1", "PRIVATE THREAD", "bot", { ...prompt("s1", "p2"), cacheWrite: 700, start: { how: "cold" } }),
        turn(1, "b1", "t1", "user", { ...prompt("s1", "p1"), cacheWrite: 900, start: { how: "cold" } }),
        turn(2, "b1", "t1", "user", { ...prompt("s1", "p1"), cacheWrite: 40, start: { how: "warm" } }),
        turn(4, "b1", "t1", "bot", { ...prompt("s2"), cacheWrite: 800, start: { how: "cold" } }),
        // Another bot in the same room thread has its own conversation; its first turn has nothing to compare with.
        turn(5, "b2", "t1", "routine", prompt("other")),
        // A side job is not a turn, on the conversation's thread or on one made up for it.
        turn(0, "b1", "t1", "helper", { cacheWrite: 5 }),
        { ...turn(6, "b1", "status-reply-1", "bot"), turnId: undefined },
        // Booked before turns were traced: it only says the conversation already existed.
        { ...turn(0, "b3", "t3", "user"), turnId: undefined }, turn(7, "b3", "t3", "owner"),
      ].map((line) => JSON.stringify(line)).join("\n") + "\n");
      const report = analyzeUsage(data);
      expect(report.turns.cacheWrite).toBe(2445);
      expect(report.conversations).toEqual({
        new: {
          user: { turns: 1, input: 1000, cachedInput: 600, cacheWrite: 900, withCacheWrite: 1, starts: { cold: 1 } },
          bot: { turns: 1, input: 1000, cachedInput: 600, cacheWrite: 700, withCacheWrite: 1, starts: { cold: 1 } },
          routine: { turns: 1, input: 1000, cachedInput: 600, cacheWrite: 0, withCacheWrite: 0, starts: {} },
        },
        continued: {
          user: { turns: 1, input: 1000, cachedInput: 600, cacheWrite: 40, withCacheWrite: 1, starts: { warm: 1 } },
          bot: { turns: 1, input: 1000, cachedInput: 600, cacheWrite: 800, withCacheWrite: 1, starts: { cold: 1 } },
          owner: { turns: 1, input: 1000, cachedInput: 600, cacheWrite: 0, withCacheWrite: 0, starts: {} },
        },
      });
      expect(report.changedSections).toEqual({
        new: { compared: 1, sections: { plan: 1 } },
        continued: { compared: 2, sections: { persona: 1, plan: 1 } },
      });
      expect(JSON.stringify(report)).not.toContain("PRIVATE");
    } finally {
      rmSync(data, { recursive: true, force: true });
    }
  });

  it("prints no conversation text and writes nothing", () => {
    const before = snapshot();
    const out = execFileSync(process.execPath, [fileURLToPath(new URL("./analyze-usage.mjs", import.meta.url)), dir], { encoding: "utf8" });
    expect(JSON.parse(out).turns.all).toBe(3);
    expect(out).not.toContain("PRIVATE");
    expect(snapshot()).toEqual(before);
    expect(readFileSync(join(dir, "usage", "2026-12.jsonl"), "utf8")).toContain("not json");
  });
});
