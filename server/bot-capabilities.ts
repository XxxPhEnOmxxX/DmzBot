// What the Capabilities card shows for one bot: which capabilities it could have here, which are on, what each adds to a
// request on its AI and how much it was used.
import type { BotCapabilities, BotCapability } from "../shared/bot-capabilities.ts";
import { CAPABILITIES, CAPABILITY_IDS, type CapabilityId } from "../shared/capabilities.ts";
import { allowsTool, type ToolScope } from "../shared/tool-scope.ts";
import type { CapabilityUse } from "./capability-usage.ts";
import { createToolBridge, type BridgeTool } from "./drivers/agents-bridge.ts";
import { claudeUpFrontBytes, withDeferMarks } from "./drivers/agents-claude-defer.ts";
import { capabilitiesOff } from "./tool-groups.ts";
import { definitionListBytes, type ListedTool } from "./tool-list-budget.ts";

type Server = "agents" | "data" | "email";

export interface BotCapabilitiesInput {
  bot: { toolsOff?: readonly string[]; memoryEnabled?: boolean; chiefOfStaff?: boolean };
  scope?: ToolScope;
  /** What the bot's servers would list with nothing off. */
  tools: Readonly<Record<Server, readonly ListedTool[]>>;
  /** How the bot's AI is sent them: every definition; most as names Claude loads when needed; or most of the agents
   * server's as names behind the tool bridge. */
  loading: "whole" | "claude" | "bridge";
  /** Bytes the prompt loses without `id`. */
  promptBytes(id: CapabilityId): number;
  use: CapabilityUse;
}

export function botCapabilities({ bot, scope, tools, loading, promptBytes, use }: BotCapabilitiesInput): BotCapabilities {
  const off = new Set(capabilitiesOff(bot));
  const own = (id: CapabilityId) => {
    const { tools: names, servers = [] } = CAPABILITIES[id];
    return [
      { server: "agents" as Server, list: tools.agents.filter((tool) => names.includes(tool.name)) },
      ...servers.map((server) => ({ server: server as Server, list: tools[server] })),
    ];
  };
  const hidden = new Set(loading === "bridge" ? createToolBridge(tools.agents as readonly BridgeTool[]).hidden.map(({ name }) => name) : []);
  const toolBytes = (server: Server, list: readonly ListedTool[]) => {
    if (loading === "claude") return claudeUpFrontBytes(withDeferMarks(list, bot.chiefOfStaff === true), `mcp__${server}__`).total;
    const named = server === "agents" ? list.filter(({ name }) => hidden.has(name)) : [];
    return definitionListBytes(list.filter((tool) => !named.includes(tool))) + named.reduce((sum, { name }) => sum + Buffer.byteLength(`${name}, `), 0);
  };

  const capabilities = CAPABILITY_IDS.flatMap((id): BotCapability[] => {
    const servers = own(id), all = servers.flatMap(({ server, list }) => list.map(({ name }) => allowsTool(scope, { kind: "mcp", server, name })));
    if (!all.length && !off.has(id)) return [];
    const allowed = all.filter(Boolean).length, on = !off.has(id);
    const weakens = on ? [] : (CAPABILITIES[id].weakens ?? []).filter((one) => !off.has(one) && own(one).some(({ list }) => list.length));
    return [{
      id, on,
      ...(allowed < all.length ? { restricted: allowed ? "part" as const : "whole" as const } : {}),
      tokens: Math.round((promptBytes(id) + servers.reduce((sum, { server, list }) => sum + toolBytes(server, list), 0)) / 4),
      calls: use.calls[id] ?? 0, refused: use.refused[id] ?? 0,
      ...(weakens.length ? { weakens } : {}),
    }];
  });
  const mcpCalls = Object.fromEntries(Object.entries(use.calls).flatMap(([id, calls]) => id.startsWith("mcp:") && calls ? [[id.slice(4), calls]] : []));
  return { capabilities, mcpCalls, ...(use.since ? { since: use.since } : {}) };
}
