import { describe, expect, it } from "vitest";

import { CAPABILITIES, type CapabilityId } from "../shared/capabilities.ts";
import { botCapabilities, type BotCapabilitiesInput } from "./bot-capabilities.ts";
import { definitionListBytes, type ListedTool } from "./tool-list-budget.ts";

const tool = (name: string): ListedTool => ({ name, description: `Does ${name}. `.repeat(20), inputSchema: { type: "object", properties: { text: { type: "string" } } } });
const toolsOf = (...ids: CapabilityId[]) => ids.flatMap((id) => CAPABILITIES[id].tools.map(tool));
const input = (extra: Partial<BotCapabilitiesInput> = {}): BotCapabilitiesInput => ({
  bot: {}, tools: { agents: [tool("attach_file"), ...toolsOf("memory", "pages", "automations")], data: [], email: [] },
  loading: "whole", promptBytes: () => 0, use: { calls: {}, refused: {} }, ...extra,
});
const rows = (extra?: Partial<BotCapabilitiesInput>) => botCapabilities(input(extra)).capabilities;
const row = (id: CapabilityId, extra?: Partial<BotCapabilitiesInput>) => rows(extra).find((one) => one.id === id);

describe("a bot's capabilities", () => {
  it("lists what this bot could have, in the catalog's order, all on until someone turns one off", () => {
    expect(rows().map(({ id, on }) => [id, on])).toEqual([["memory", true], ["pages", true], ["automations", true]]);
    const mail = { agents: [], data: [tool("query")], email: [tool("read_mail")] };
    expect(rows({ tools: mail }).map(({ id }) => id)).toEqual(["data", "email"]);
  });

  it("keeps the line of one that is off, even where this server lost it, so it can come back", () => {
    expect(row("pages", { bot: { toolsOff: ["pages"] } })?.on).toBe(false);
    expect(row("email", { bot: { toolsOff: ["email"] } })?.on).toBe(false);
    expect(row("memory", { bot: { memoryEnabled: false } })?.on).toBe(false);
  });

  it("has no line for Claude's own tools, which nothing turns off yet, nor for a group that is gone", () => {
    const ids = rows({ bot: { toolsOff: ["files", "web", "subagents", "meetings", "pages"] } }).map(({ id }) => id);
    expect(ids).toEqual(["memory", "pages", "automations"]);
  });

  it("says when the advanced selection denies all of it or some, and leaves its own switch as it is", () => {
    const scope = { deny: ["mcp:agents:trigger", "mcp:agents:show_html", "mcp:agents:update_html", "mcp:agents:publish_page", "mcp:agents:unpublish_page", "mcp:agents:publish_app", "mcp:agents:check_app_hosting", "mcp:agents:share"] };
    expect(row("automations", { scope })).toMatchObject({ on: true, restricted: "part" });
    expect(row("pages", { scope })).toMatchObject({ on: true, restricted: "whole" });
    expect(row("memory", { scope })).toBeDefined();
    expect(row("memory", { scope })).not.toHaveProperty("restricted");
  });

  it("weighs the prompt and the definitions, the same on or off, and only the prompt and names where the AI loads tools as it needs them", () => {
    const promptBytes = (id: CapabilityId) => id === "automations" ? 3_200 : 0, definitions = definitionListBytes(toolsOf("automations"));
    const eager = row("automations", { promptBytes })!.tokens;
    expect(eager).toBe(Math.round((3_200 + definitions) / 4));
    expect(row("automations", { promptBytes, bot: { toolsOff: ["automations"] } })!.tokens).toBe(eager);
    const lazy = row("automations", { promptBytes, loading: "claude" })!.tokens;
    expect(lazy).toBeGreaterThan(800);
    expect(lazy).toBeLessThan(900);
    const mail = { agents: toolsOf("automations"), data: [], email: [tool("read_mail")] };
    expect(row("automations", { promptBytes, loading: "bridge", tools: mail })!.tokens).toBeLessThan(900);
    expect(row("email", { loading: "bridge", tools: mail })!.tokens, "the bridge holds the agents server alone").toBe(Math.round(definitionListBytes([tool("read_mail")]) / 4));
  });

  it("carries 30 days of use, the calls it refused, each MCP server's, and since when it counts", () => {
    const use = { since: "2026-12-20", calls: { pages: 12, "mcp:notes": 3 }, refused: { automations: 2 } } as const;
    const answer = botCapabilities(input({ use, bot: { toolsOff: ["automations"] } }));
    expect(answer.capabilities.map(({ id, calls, refused }) => [id, calls, refused])).toEqual([["memory", 0, 0], ["pages", 12, 0], ["automations", 0, 2]]);
    expect(answer.mcpCalls).toEqual({ notes: 3 });
    expect(answer.since).toBe("2026-12-20");
  });

  it("warns only while one is off and what it serves is on", () => {
    const tools = { agents: toolsOf("pages"), data: [tool("query")], email: [] };
    expect(row("data", { tools, bot: { toolsOff: ["data"] } })?.weakens).toEqual(["pages"]);
    expect(row("data", { tools, bot: { toolsOff: ["data", "pages"] } })).toBeDefined();
    expect(row("data", { tools, bot: { toolsOff: ["data", "pages"] } })).not.toHaveProperty("weakens");
    expect(row("data", { tools })).not.toHaveProperty("weakens");
  });
});
