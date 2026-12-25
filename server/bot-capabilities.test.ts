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

  it("says who turned one off and which are the bot's exceptions to its profile", () => {
    const seen = (bot: BotCapabilitiesInput["bot"], profileOff: CapabilityId[]) => Object.fromEntries(rows({ bot, profileOff }).map(({ id, on, offBy, exception }) => [id, { on, offBy, exception }]));
    expect(seen({ toolsOff: ["automations"] }, ["pages", "automations"])).toEqual({
      memory: { on: true }, pages: { on: false, offBy: "profile" }, automations: { on: false, offBy: "bot" } });
    expect(seen({ toolsOn: ["pages", "automations"], toolsOff: ["automations"] }, ["pages", "automations"])).toEqual({
      memory: { on: true }, pages: { on: true, exception: true }, automations: { on: false, offBy: "bot" } });
    expect(seen({ toolsOn: ["memory"] }, []), "an exception to nothing is none").toMatchObject({ memory: { on: true } });
  });

  it("carries the profile's whole list, so the card answers a click without asking again", () => {
    expect(botCapabilities(input({ bot: { capabilityProfile: "support", toolsOff: ["pages"] }, profileOff: ["pages", "voice"] })).profile).toEqual({ id: "support", off: ["pages", "voice"] });
    expect(botCapabilities(input())).not.toHaveProperty("profile");
  });

  it("has research off with either of its two switches", () => {
    const tools = { agents: toolsOf("research"), data: [], email: [] };
    expect(row("research", { tools })?.on).toBe(true);
    for (const bot of [{ xResearch: false }, { toolsOff: ["research"] }, { xResearch: false, toolsOff: ["research"] }]) expect(row("research", { tools, bot })?.on, JSON.stringify(bot)).toBe(false);
  });

  it("has a line for Claude's own tools on Claude alone, even while off, and none for a group that is gone", () => {
    const bot = { toolsOff: ["files", "meetings", "pages"] };
    expect(rows({ bot }).map(({ id }) => id)).toEqual(["memory", "pages", "automations"]);
    expect(rows({ bot, claude: true }).map(({ id, on }) => [id, on])).toEqual([["memory", true], ["pages", false], ["automations", true], ["files", false], ["web", true], ["subagents", true]]);
  });

  it("weighs Claude's own tools by what its request loses, and says when the advanced selection denies them", () => {
    expect(row("files", { claude: true })!.tokens).toBeGreaterThan(1_500);
    expect(row("subagents", { claude: true })!.tokens).toBeGreaterThan(1_200);
    expect(row("web", { claude: true })!.tokens, "only two names until it needs them").toBeLessThan(20);
    expect(row("web", { claude: true, scope: { deny: ["native:WebFetch"] } })).toMatchObject({ on: true, restricted: "part" });
    expect(row("subagents", { claude: true, scope: { allow: ["native:Read"] } })).toMatchObject({ restricted: "whole" });
  });

  it("says when the advanced selection denies all of it or some, and leaves its own switch as it is", () => {
    const scope = { deny: ["mcp:agents:trigger", "mcp:agents:show_html", "mcp:agents:update_html", "mcp:agents:publish_page", "mcp:agents:unpublish_page", "mcp:agents:page_links", "mcp:agents:publish_app", "mcp:agents:check_app_hosting", "mcp:agents:share"] };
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
});
