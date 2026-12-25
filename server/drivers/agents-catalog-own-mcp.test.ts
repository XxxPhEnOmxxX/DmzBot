// The classify actions of mcp_server ride only the turns of a bot that can use a server of the person's own: everyone
// else's tool list keeps its bytes (2026-12-13-13).
import { expect, it } from "vitest";

import { agentsServerEnv, type AgentsConversation } from "../agents-turn.ts";
import { availableTools, fullInputSchema } from "./agents-catalog.ts";
import { catalogProfileFromEnv } from "./agents-catalog-profile.ts";

const HOST: AgentsConversation["host"] = { skillAuthoring: true, sharedComputers: true, team: false, voiceNotes: true, x: false, research: false, imageGeneration: false, localVm: true };
const mcpServer = (host: Partial<AgentsConversation["host"]>) => {
  const env = agentsServerEnv({ threadId: "t", bot: { id: "kiwi" }, room: false, teamComputer: false, host: { ...HOST, ...host } }, { generation: "g", depth: 0, skillAuthoring: true }, () => "b", "http://127.0.0.1:9");
  return availableTools(catalogProfileFromEnv(env)).find((tool) => tool.name === "mcp_server")!;
};
const parts = (tool: ReturnType<typeof mcpServer>) => {
  const schema = tool.inputSchema as { properties: Record<string, { enum?: string[] }> };
  return { actions: schema.properties.action!.enum!.filter((action) => action === "tools" || action === "classify"), props: ["tool", "class"].filter((key) => key in schema.properties), told: tool.description.includes("classify") };
};

const NOTES = { notes: { command: "notes-mcp" } };

it("offers tools and classify only to a bot with an MCP server of its own to use", () => {
  expect(parts(mcpServer({}))).toEqual({ actions: [], props: [], told: false });
  expect(parts(mcpServer({ mcpServers: {} }))).toEqual({ actions: [], props: [], told: false });
  expect(parts(mcpServer({ mcpServers: { notes: { command: "notes-mcp", bot: "someone-else" } } }))).toEqual({ actions: [], props: [], told: false });
  expect(parts(mcpServer({ mcpServers: NOTES }))).toEqual({ actions: ["tools", "classify"], props: ["tool", "class"], told: true });
});

it("holds a call to the full schema whatever the list showed", () => {
  expect((fullInputSchema("mcp_server") as { properties: Record<string, unknown> }).properties).toHaveProperty("class");
});
