import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { authored, rowMetrics, toolNames } from "./metrics.ts";

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

describe("run metrics", () => {
  it("splits input into new, written and read tokens, and keeps the helper's jobs out of the turns", () => {
    const row = { botId: "b", input: 1000, cachedInput: 600, cacheWrite: 300, output: 50, costUsd: 0.2, steps: 2, start: { how: "cold" }, sections: { rules: [120, "d"] as [number, string] } };
    expect(rowMetrics([row, { botId: "b", input: 10, output: 1, costUsd: null, trigger: { kind: "helper" } }])).toEqual({
      turns: 1, steps: 2, tokens: { fresh: 110, written: 300, read: 600, output: 51 }, costUsd: 0.2, starts: ["cold"], sections: { rules: 120 },
    });
    expect(rowMetrics([{ botId: "b", input: 10, output: 1 }])).toEqual({ turns: 1, steps: 0, tokens: { fresh: 10, written: 0, read: 0, output: 1 }, costUsd: null });
  });

  it("counts what the server wrote about a session in the cost, and not as a turn of the bot", () => {
    const turn = { botId: "b", threadId: "t1", input: 10, output: 1, costUsd: 0.1, trigger: { kind: "bot" } };
    const state = { ...turn, threadId: "line-state-6f0c", costUsd: 0.2 };
    expect(rowMetrics([turn, state]).turns).toBe(1);
    expect(rowMetrics([turn, state]).tokens.fresh).toBe(20);
    expect(rowMetrics([turn, state]).costUsd).toBeCloseTo(0.3);
  });

  it("lists the tools in the order they started, one per span id", () => {
    const dir = tempDir("quality-metrics-");
    mkdirSync(join(dir, "usage", "spans"), { recursive: true });
    const span = (id: string, name: string, startedAt: number) => JSON.stringify({ id, kind: "tool", name, startedAt }) + "\n";
    appendFileSync(join(dir, "usage", "spans", "2026-12-21.jsonl"),
      span("2", "mcp__agents__use_tool", 20) + span("1", "mcp__agents__find_tool", 10) + span("2", "mcp__agents__use_tool", 20) + '{"id":"s","kind":"step","startedAt":1}\n');
    expect(toolNames(dir)).toEqual(["mcp__agents__find_tool", "mcp__agents__use_tool"]);
  });

  it("says which bot wrote each line and called each tool", () => {
    const keys = { "id-c": "chefe", "id-r": "redatora" };
    expect(authored("room", [
      { role: "user", text: "peça a frase" },
      { role: "bot", kind: "activity", from: { botId: "id-c" }, tool: { name: "mcp__agents__coordinate_bots" } },
      { role: "bot", from: { botId: "id-c" }, text: " @Redatora, a frase? " },
      { role: "bot", from: { botId: "id-r" }, kind: "text", text: "" },
    ], keys)).toEqual([
      { bot: "chefe", thread: "room", tool: "mcp__agents__coordinate_bots" },
      { bot: "chefe", thread: "room", text: "@Redatora, a frase?" },
    ]);
    // A bot's own chat does not name the author.
    expect(authored("chefe", [{ role: "bot", text: "ok" }], keys)).toEqual([{ bot: "chefe", thread: "chefe", text: "ok" }]);
  });
});
