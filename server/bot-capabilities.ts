// What the Capabilities card shows for one bot: which capabilities it could have here, which are on, what each adds to a
// request on its AI and how much it was used.
import type { BotCapabilities, BotCapability } from "../shared/bot-capabilities.ts";
import { CAPABILITIES, CAPABILITY_IDS, type CapabilityId } from "../shared/capabilities.ts";
import { isCapabilityProfileId } from "../shared/capability-profiles.ts";
import { allowsTool, type ToolScope } from "../shared/tool-scope.ts";
import type { CapabilityUse } from "./capability-usage.ts";
import { createToolBridge, type BridgeTool } from "./drivers/agents-bridge.ts";
import { chiefLevel } from "./chief-level.ts";
import { claudeUpFrontBytes, withDeferMarks } from "./drivers/agents-claude-defer.ts";
import { capabilitiesWithout } from "./tool-groups.ts";
import { definitionListBytes, type ListedTool } from "./tool-list-budget.ts";

type Server = "agents" | "data" | "email";

/** What a request on Claude Code 2.1.357 loses without each family of its own tools. The web's are names until used. */
const NATIVE_BYTES: Partial<Record<CapabilityId, number>> = { files: 7_723, web: 21, subagents: 6_305 };

export interface BotCapabilitiesInput {
  bot: { toolsOff?: readonly string[]; memoryEnabled?: boolean; xResearch?: boolean; toolsOn?: readonly string[]; capabilityProfile?: string; defaultBot?: { person?: string } };
  /** What the bot's profile turns off, its exceptions included. */
  profileOff?: readonly CapabilityId[];
  scope?: ToolScope;
  /** What the bot's servers would list with nothing off. */
  tools: Readonly<Record<Server, readonly ListedTool[]>>;
  /** How the bot's AI is sent them: every definition; most as names Claude loads when needed; or most of the agents
   * server's as names behind the tool bridge. */
  loading: "whole" | "claude" | "bridge";
  /** The bot's AI is Claude, the one with tools of its own to turn off. */
  claude?: boolean;
  /** Bytes the prompt loses without `id`. */
  promptBytes(id: CapabilityId): number;
  use: CapabilityUse;
}

export function botCapabilities({ bot, profileOff = [], scope, tools, loading, claude = false, promptBytes, use }: BotCapabilitiesInput): BotCapabilities {
  const own = new Set(capabilitiesWithout(bot)), kept = new Set(profileOff.filter((id) => bot.toolsOn?.includes(id)));
  const off = new Set([...own, ...profileOff.filter((id) => !kept.has(id))]);
  const serversOf = (id: CapabilityId) => {
    const { tools: names, servers = [] } = CAPABILITIES[id];
    return [
      { server: "agents" as Server, list: tools.agents.filter((tool) => names.includes(tool.name)) },
      ...servers.map((server) => ({ server: server as Server, list: tools[server] })),
    ];
  };
  const hidden = new Set(loading === "bridge" ? createToolBridge(tools.agents as readonly BridgeTool[]).hidden.map(({ name }) => name) : []);
  const toolBytes = (server: Server, list: readonly ListedTool[]) => {
    if (loading === "claude") return claudeUpFrontBytes(withDeferMarks(list, chiefLevel(bot)), `mcp__${server}__`).total;
    const named = server === "agents" ? list.filter(({ name }) => hidden.has(name)) : [];
    return definitionListBytes(list.filter((tool) => !named.includes(tool))) + named.reduce((sum, { name }) => sum + Buffer.byteLength(`${name}, `), 0);
  };

  const capabilities = CAPABILITY_IDS.flatMap((id): BotCapability[] => {
    const { natives } = CAPABILITIES[id];
    if (natives && !claude) return [];
    const servers = serversOf(id), all = [
      ...servers.flatMap(({ server, list }) => list.map(({ name }) => allowsTool(scope, { kind: "mcp", server, name }))),
      ...(natives ?? []).map((name) => allowsTool(scope, { kind: "native", name })),
    ];
    if (!all.length && !off.has(id)) return [];
    const allowed = all.filter(Boolean).length, on = !off.has(id);
    return [{
      id, on, ...(on ? kept.has(id) ? { exception: true as const } : {} : { offBy: own.has(id) ? "bot" as const : "profile" as const }),
      ...(allowed < all.length ? { restricted: allowed ? "part" as const : "whole" as const } : {}),
      tokens: Math.round((promptBytes(id) + (NATIVE_BYTES[id] ?? 0) + servers.reduce((sum, { server, list }) => sum + toolBytes(server, list), 0)) / 4),
      calls: use.calls[id] ?? 0, refused: use.refused[id] ?? 0,
    }];
  });
  const mcpCalls = Object.fromEntries(Object.entries(use.calls).flatMap(([id, calls]) => id.startsWith("mcp:") && calls ? [[id.slice(4), calls]] : []));
  const profile = isCapabilityProfileId(bot.capabilityProfile) ? { profile: { id: bot.capabilityProfile, off: [...profileOff] } } : {};
  return { capabilities, mcpCalls, ...profile, ...(use.since ? { since: use.since } : {}) };
}
