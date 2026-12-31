// What a bot is without, asked of a call to an internal route: the capabilities turned off in the running turn and the
// bot's selection of tools, by the same readings that cut its list of tools (drivers/agents-tool-groups.ts and
// shared/tool-scope.ts). Security: the list is no lock, since any program in the bot's box can read the turn's bearer.
import { AGENTS_TOOL_ALIASES } from "../../shared/agents-tool-names.ts";
import type { CapabilityId } from "../../shared/capabilities.ts";
import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import { COMPUTER_TOOLS, serverTurnedOff, toolsOffNames } from "../drivers/agents-tool-groups.ts";
import type { RouteUse } from "../identity/internal-route-permissions.ts";
import { userError } from "../user-errors.ts";

export interface BotLimits {
  /** The capabilities the running turn goes without. */
  off: readonly CapabilityId[];
  /** The bot's selection of tools (`Bot.toolScope`), as it is saved. */
  scope: unknown;
  /** The bot has a computer, connected to it or shared by its group. */
  computer: boolean;
}

const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** The listed tools that make a call of this name. */
const toolsOf = (name: string): readonly string[] => Object.hasOwn(AGENTS_TOOL_ALIASES, name) ? AGENTS_TOOL_ALIASES[name]!.tools : [name];

/** The body of a 403 for a tool the bot does not have. */
export const botLimitRefusal = (tool: string) => ({ ...userError("serverError.agents.botLimit", { tool }), code: "bot_limit" as const });

/** The tool the bot goes without, for a call it may not make; null to let it through. The body is read only where the
 * answer hangs on it. `limits` null: they cannot be read, and the call is refused. */
export async function missingTool(use: RouteUse, limits: BotLimits | null, readBody: () => Promise<unknown>): Promise<string | null> {
  if ("none" in use) return null;
  if (!limits) return "server" in use ? use.server : "asks" in use ? use.asks : use.tools[0]!;
  const { off, scope } = limits;
  if ("asks" in use) return use.of.some((server) => allowsTool(scope, { kind: "mcp", server, name: use.asks })) ? null : use.asks;
  if ("server" in use) {
    const { server } = use;
    if (((server === "data" || server === "email") && serverTurnedOff(off, server)) || !canUseMcpServer(scope, server)) return server;
    if (scope === undefined) return null;
    const body = record(await readBody());
    if (body.method !== "tools/call") return null;
    const { name, arguments: args } = record(body.params);
    if (typeof name !== "string") return server;
    return allowsTool(scope, { kind: "mcp", server, name }, args ?? {}) ? null : name.slice(0, 100);
  }
  const without = limits.computer ? toolsOffNames(off) : new Set([...toolsOffNames(off), ...COMPUTER_TOOLS]);
  if (!without.size && scope === undefined) return null;
  const body = use.named ? record(await readBody()) : undefined;
  const said = body && use.named!(body);
  // A name the route does not serve is the route's to refuse: here it counts as naming none.
  const named = typeof said === "string" && !toolsOf(said).some((tool) => use.tools.some((one) => toolsOf(one).includes(tool))) ? undefined : said;
  if (named === null) return null;
  const has = (name: string): boolean => toolsOf(name).some((tool) => !without.has(tool))
    && allowsTool(scope, { kind: "mcp", server: "agents", name }, body);
  const asked = named === undefined ? use.tools : [named];
  return asked.some(has) ? null : asked[0]!;
}
