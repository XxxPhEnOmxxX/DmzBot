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
    expect(report.turns).toEqual({ all: 3, withSections: 2, input: 3000, output: 300, cachedInput: 1800, costUsd: 1.5 });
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

  it("prints no conversation text and writes nothing", () => {
    const before = snapshot();
    const out = execFileSync(process.execPath, [fileURLToPath(new URL("./analyze-usage.mjs", import.meta.url)), dir], { encoding: "utf8" });
    expect(JSON.parse(out).turns.all).toBe(3);
    expect(out).not.toContain("PRIVATE");
    expect(snapshot()).toEqual(before);
    expect(readFileSync(join(dir, "usage", "2026-12.jsonl"), "utf8")).toContain("not json");
  });
});
