import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CAPABILITIES, CAPABILITY_IDS } from "../shared/capabilities.ts";
import { capabilityOfCall, dropBot, flushCapabilityUsage, last30, noteCapabilityUse, useCapabilityUsageFile } from "./capability-usage.ts";
import { turnedOffText } from "./drivers/agents-tool-groups.ts";
import { noteToolStep, noteToolUse, toolUsageOf, useToolUsageFile } from "./tool-usage.ts";

const DAY = 24 * 60 * 60_000;
const NOON = Date.UTC(2026, 11, 22, 12);
let dir: string;
let file: string;
const saved = async () => { await flushCapabilityUsage(); return JSON.parse(readFileSync(file, "utf8")) as { since: string; bots: Record<string, unknown> }; };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-capability-usage-"));
  file = join(dir, "capability-usage.json");
  useCapabilityUsageFile(file);
  useToolUsageFile(join(dir, "tool-usage.json"));
});
afterEach(async () => {
  await flushCapabilityUsage();
  useCapabilityUsageFile(join(dir, "unused.json"));
  useToolUsageFile(join(dir, "unused-tools.json"));
  rmSync(dir, { recursive: true, force: true });
});

describe("daily use of each capability", () => {
  it("adds up calls by UTC day and keeps them across a restart", async () => {
    noteCapabilityUse("bot-1", "cards", NOON);
    noteCapabilityUse("bot-1", "cards", NOON + 1_000);
    noteCapabilityUse("bot-1", "cards", NOON - DAY);
    noteCapabilityUse("bot-1", "web", NOON);
    noteCapabilityUse("bot-2", "web", NOON);
    expect((await saved()).bots).toEqual({
      "bot-1": { cards: { calls: { "2026-12-22": 2, "2026-12-21": 1 } }, web: { calls: { "2026-12-22": 1 } } },
      "bot-2": { web: { calls: { "2026-12-22": 1 } } },
    });
    useCapabilityUsageFile(file);
    expect(last30("bot-1", NOON).calls).toEqual({ cards: 3, web: 1 });
    expect(last30("bot-3", NOON).calls).toEqual({});
  });

  it("counts today and the 29 days before it, and the 31st day leaves the file", async () => {
    noteCapabilityUse("bot-1", "cards", NOON - 30 * DAY);
    noteCapabilityUse("bot-1", "cards", NOON - 29 * DAY);
    noteCapabilityUse("bot-1", "voice", NOON - 30 * DAY);
    expect(last30("bot-1", NOON).calls).toEqual({ cards: 1 });
    noteCapabilityUse("bot-1", "cards", NOON);
    expect((await saved()).bots).toEqual({ "bot-1": { cards: { calls: { "2026-11-23": 1, "2026-12-22": 1 } } } });
  });

  it("says since when it counts until it has counted for 30 days", async () => {
    noteCapabilityUse("bot-1", "cards", NOON);
    expect(last30("bot-1", NOON + 5 * DAY).since).toBe("2026-12-22");
    expect(last30("never-used", NOON + 5 * DAY).since).toBe("2026-12-22");
    expect(last30("bot-1", NOON + 29 * DAY).since).toBeUndefined();
    expect((await saved()).since).toBe("2026-12-22");
  });

  it("holds bot, capability, day and number, and nothing a call carried", async () => {
    noteToolUse("bot-1", "agents", "message_person", NOON);
    noteToolStep("bot-1", "mcp__crm__secret_customer_tool", ["crm"], NOON);
    noteToolStep("bot-1", "cat /home/someone/private.txt", [], NOON);
    const text = JSON.stringify(await saved());
    expect(JSON.parse(text)).toEqual({ since: "2026-12-22", bots: { "bot-1": { teamwork: { calls: { "2026-12-22": 1 } }, "mcp:crm": { calls: { "2026-12-22": 1 } } } } });
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("writes nothing while a call is being counted", async () => {
    noteCapabilityUse("bot-1", "cards", NOON);
    expect(existsSync(file)).toBe(false);
    const writing = flushCapabilityUsage();
    expect(existsSync(file)).toBe(false);
    await writing;
    expect(existsSync(file)).toBe(true);
  });

  it("keeps a call counted while the file was being written", async () => {
    noteCapabilityUse("bot-1", "cards", NOON);
    const writing = flushCapabilityUsage();
    noteCapabilityUse("bot-1", "cards", NOON);
    await writing;
    expect((await saved()).bots).toEqual({ "bot-1": { cards: { calls: { "2026-12-22": 2 } } } });
  });

  it("keeps the 1,000 bots that used something last, and forgets a deleted one", async () => {
    for (let i = 0; i < 1_000; i += 1) noteCapabilityUse(`bot-${i}`, "cards", NOON);
    noteCapabilityUse("bot-0", "cards", NOON);
    noteCapabilityUse("one-more", "cards", NOON);
    dropBot("bot-2");
    const bots = Object.keys((await saved()).bots);
    expect(bots).toHaveLength(999);
    expect(bots).toEqual(expect.arrayContaining(["bot-0", "one-more"]));
    expect(bots).not.toContain("bot-1");
    expect(bots).not.toContain("bot-2");
  });

  it("keeps 50 MCP servers for a bot, says so once, and still counts the ones it has", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (let i = 0; i < 53; i += 1) noteCapabilityUse("bot-1", `mcp:server-${i}`, NOON);
    noteCapabilityUse("bot-1", "mcp:server-0", NOON);
    noteCapabilityUse("bot-1", "cards", NOON);
    const { calls } = last30("bot-1", NOON);
    expect(Object.keys(calls)).toHaveLength(51);
    expect(calls).toMatchObject({ "mcp:server-0": 2, cards: 1 });
    expect(calls).not.toHaveProperty("mcp:server-50");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]!.join(" ")).not.toContain("server-50");
    warn.mockRestore();
  });

  it("starts again from a broken file and drops what is not a count", () => {
    writeFileSync(file, "{ not json");
    useCapabilityUsageFile(file);
    noteCapabilityUse("bot-1", "cards", NOON);
    expect(last30("bot-1", NOON).calls).toEqual({ cards: 1 });
    writeFileSync(file, JSON.stringify({ since: "2026-12-01", bots: { "bot-1": { cards: { calls: { "2026-12-22": 2, someday: 4, "2026-12-21": "x" } }, meetings: { calls: { "2026-12-22": 1 } }, web: 3 }, "bot-2": null } }));
    useCapabilityUsageFile(file);
    expect(last30("bot-1", NOON)).toEqual({ since: "2026-12-01", calls: { cards: 2 }, refused: {} });
  });
});

describe("the capability a call belongs to", () => {
  it("places every catalog tool, server and Claude tool, and an alias with its tool", () => {
    for (const id of CAPABILITY_IDS) {
      for (const tool of CAPABILITIES[id].tools) expect(capabilityOfCall("agents", tool), tool).toBe(id);
      for (const server of CAPABILITIES[id].servers ?? []) expect(capabilityOfCall(server, "anything"), server).toBe(id);
      for (const native of CAPABILITIES[id].natives ?? []) expect(capabilityOfCall(undefined, native), native).toBe(id);
    }
    expect(capabilityOfCall("crm", "extract")).toBe("mcp:crm");
    expect(capabilityOfCall("agents", "create_trigger")).toBe("automations");
    expect(capabilityOfCall("agents", "session_read")).toBe("conversations");
    expect(capabilityOfCall("agents", "x_profile")).toBe("research");
    for (const [server, tool] of [["agents", "tool_result_read"], ["agents", "use_tool"], [undefined, "extract"], [undefined, "constructor"], ["browser", "open"]] as const) {
      expect(capabilityOfCall(server, tool), `${server} ${tool}`).toBeUndefined();
    }
  });

  it("counts a finished step once, as each engine spells it, Claude's own tools included", () => {
    noteToolStep("bot-1", "mcp__agents__list_triggers", [], NOON);
    noteToolStep("bot-1", "agents_show_widget", [], NOON);
    noteToolStep("bot-1", "mcp__data__query", [], NOON);
    noteToolStep("bot-1", "Bash", [], NOON);
    noteToolStep("bot-1", "WebSearch", [], NOON);
    noteToolStep("bot-1", "Agent", [], NOON);
    noteToolStep("bot-1", "mcp__agents__use_tool", [], NOON);
    noteToolStep("bot-1", "mcp__CRM__find", ["CRM"], NOON);
    noteToolStep(undefined, "Bash", [], NOON);
    expect(last30("bot-1", NOON).calls).toEqual({ automations: 1, cards: 1, data: 1, files: 1, web: 1, subagents: 1, "mcp:CRM": 1 });
    expect(Object.keys(toolUsageOf("bot-1").servers).sort()).toEqual(["CRM", "agents", "data"]);
  });

  it("counts a failed call as use, and one refused because its capability is off apart", async () => {
    const refusal = turnedOffText("list_triggers", ["automations"]);
    const step = (name: string, ok: boolean | undefined, output: string) => noteToolStep("bot-1", name, ["crm"], NOON, { ok, output });
    step("mcp__agents__list_triggers", true, "[]");
    step("mcp__agents__list_triggers", false, "the clock is broken");
    step("mcp__agents__list_triggers", false, refusal);
    step("mcp__agents__list_triggers", false, JSON.stringify([{ type: "text", text: refusal }], null, 2));
    step("mcp__agents__session_search", true, refusal);
    step("mcp__agents__show_widget", false, "<tool_use_error>Error: No such tool available: mcp__agents__show_widget</tool_use_error>");
    step("mcp__crm__find", false, refusal);
    expect(last30("bot-1", NOON)).toMatchObject({ calls: { automations: 2, conversations: 1, "mcp:crm": 1 }, refused: { automations: 2 } });
    expect(last30("bot-1", NOON).calls).not.toHaveProperty("cards");
    expect((await saved()).bots).toMatchObject({ "bot-1": { automations: { calls: { "2026-12-22": 2 }, refused: { "2026-12-22": 2 } } } });
    expect(toolUsageOf("bot-1").tools["agents:list_triggers"]!.count).toBe(4);
  });

  it("leaves a bare agents name to the driver that already counted it", () => {
    noteToolUse("bot-1", "agents", "memory_update", NOON);
    noteToolStep("bot-1", "memory_update", [], NOON);
    expect(last30("bot-1", NOON).calls).toEqual({ memory: 1 });
  });
});
