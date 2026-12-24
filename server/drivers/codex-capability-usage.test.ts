// What a Codex turn's calls count as, on the fake CLI: Codex names a call's server apart, so its driver does the counting.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { flushCapabilityUsage, last30, useCapabilityUsageFile } from "../capability-usage.ts";
import { useCodexTurns } from "../testing/codex-driver-turns.ts";
import { toolUsageOf, useToolUsageFile } from "../tool-usage.ts";

vi.mock("./codex-release.ts", async (importOriginal) => ({
  ...await importOriginal<typeof import("./codex-release.ts")>(),
  readLatestCodexRelease: async () => "0.156.1",
}));
const fx = useCodexTurns();
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-codex-usage-"));
  useCapabilityUsageFile(join(dir, "capability-usage.json"));
  useToolUsageFile(join(dir, "tool-usage.json"));
});
afterEach(async () => {
  await flushCapabilityUsage();
  rmSync(dir, { recursive: true, force: true });
});

it("counts a bridged call as the tool it ran, a refused one apart, and another server's use_tool as that server's", async () => {
  await fx.create({ mode: "mcp-bridged" });
  await fx.instance.adapter.sendTurn({ threadId: "t-bridged", botId: "bot-codex", text: "go",
    integrations: { custom: { crm: { command: process.execPath, args: ["fixture-crm"], env: {} } } } });
  await fx.recorder.until((event) => event.type === "turn.completed");
  expect(Object.keys(toolUsageOf("bot-codex").tools).sort()).toEqual(["agents:list_triggers", "agents:memory_update", "agents:show_widget", "agents:use_tool", "crm:use_tool"]);
  expect(last30("bot-codex")).toMatchObject({ calls: { automations: 1, memory: 1, "mcp:crm": 1 }, refused: { cards: 1 } });
  expect(last30("bot-codex").calls).not.toHaveProperty("cards");
  // Each step says which server ran it, so what a person's own server brought back is known to be outside content.
  expect(fx.recorder.events.flatMap((event) => (event.type === "item.started" && event.mcpServer ? [event.mcpServer] : []))).toEqual(["agents", "agents", "agents", "agents", "crm"]);
});
