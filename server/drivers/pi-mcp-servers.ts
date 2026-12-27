// The MCP servers a pi turn mounts, each gated by the turn's tool scope like every other engine's.
import { behindDoor } from "../mcp-door-wrap.ts";
import { canUseMcpServer, parseToolScope } from "../../shared/tool-scope.ts";
import { COMPUTER_READS } from "../mandate-requests.ts";
import { OWN_APPS_SERVER } from "../../shared/own-apps.ts";
import type { SendTurnInput } from "../contracts.ts";
import { appMountFor, customServerGate, gateServer, mcpStdioServer } from "../mcp-gate-config.ts";
import { remoteMcpSpec } from "../mcp-http.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { CALL_TOOL } from "../mcp-directory.ts";
import type { MenuOptions } from "../mcp-tool-menu.ts";
import { modelContextWindow } from "../model-context-window.ts";
import { conversationServerRank } from "../tool-usage.ts";
import { CHAT_TOOL_LIMIT } from "../../shared/tool-budget.ts";
import { agentsStartupMs } from "./chat-mcp-tools.ts";

const NODE_ENV_FLAG = { ELECTRON_RUN_AS_NODE: "1" };
/** Pi's own tools (read, bash, edit, write, grep, find, ls) and ask_user, beside the MCP tools in one request. */
const PI_OWN_TOOLS = 8;
/** Cap non-core MCP schemas listed directly on Pi (~6k tokens) so idle servers stay behind mcp_search_tools. */
export const PI_LISTED_CHARS_MAX = 24_000;
/** The registered name of the extension's tool search call (server "mcp", tool call_tool). */
const SEARCH_CALL = `mcp_${CALL_TOOL}`;

/** How the extension lists a turn's MCP tools: Pi has no tool search of its own and its provider may refuse more than 128
 * tools, so past that or a tight share of the context the extension searches the rest. */
export function piToolMenu(turn: SendTurnInput, contextWindow: number | undefined): MenuOptions {
  return {
    limit: CHAT_TOOL_LIMIT - PI_OWN_TOOLS,
    contextWindow: contextWindow ?? modelContextWindow(turn.model),
    maxChars: PI_LISTED_CHARS_MAX,
    rank: conversationServerRank(turn.botId, turn.threadId),
  };
}

/** A step's title: for the tool search's call, the tool it runs, as the extension names it. */
export function piToolTitle(name: unknown, args: unknown): string {
  const target = name === SEARCH_CALL && args && typeof args === "object" ? (args as { name?: unknown }).name : undefined;
  return String(typeof target === "string" && target ? target : name ?? "tool").slice(0, 80);
}

export function buildMcpServers(turn: SendTurnInput): Record<string, unknown> | null {
  const parsed = parseToolScope(turn.toolScope);
  if (!parsed.ok) throw new Error(parsed.error);
  const servers: Record<string, unknown> = {};
  if (turn.integrations?.composio) servers.composio = { ...turn.integrations.composio }; if (turn.integrations?.composioOwn) servers[OWN_APPS_SERVER] = { ...turn.integrations.composioOwn };
  if (turn.integrations?.localComputer) {
    const local = turn.integrations.localComputer;
    // Its tools other than the looks ask first (pi-mcp-extension.ts): a person who watches the turn, and in a turn
    // marked so the server. Security: there only a computer served by the harness proxy passes a route where the
    // mandate decides, so one mounted straight into pi is the one that has to ask.
    servers.computer = { command: local.command, args: local.args, env: local.env,
      ...(turn.watched || (turn.nativeAsks && !local.env?.DMZ_HARNESS_URL) ? { looks: [...COMPUTER_READS] } : {}) };
  }
  if (turn.integrations?.agents) servers.agents = { ...turn.integrations.agents };
  if (turn.integrations?.dweb) {
    servers.dweb = {
      command: process.execPath,
      args: [SPAWNED_PROXIES.dweb],
      env: { ...NODE_ENV_FLAG, DWEB_URL: turn.integrations.dweb.url },
    };
  }
  if (turn.integrations?.browser) servers.browser = { ...turn.integrations.browser };
  for (const name of ["data", "email"] as const) if (turn.integrations?.[name]) servers[name] = { ...turn.integrations[name] };
  for (const [name, server] of Object.entries(turn.integrations?.custom ?? {})) servers[name] = { ...server, scope: "custom" };
  for (const [name, server] of Object.entries(servers)) {
    if (parsed.scope !== undefined && !canUseMcpServer(parsed.scope, name)) { delete servers[name]; continue; }
    // pi registers every tool it is given and has no tool search of its own.
    const directory = remoteMcpSpec(server) !== undefined;
    const gated = gateServer({ name, server, toolScope: parsed.scope, threadId: turn.threadId, nodeEnv: NODE_ENV_FLAG, directory, ...customServerGate(name, name in (turn.integrations?.custom ?? {}), turn.integrations?.customResultBudgets), apps: appMountFor(name, turn) });
    const stdio = gated ?? mcpStdioServer(server, { nodeEnv: NODE_ENV_FLAG, ...(directory ? { directory: { name } } : {}) });
    if (!stdio) throw new Error("Pi MCP server configuration is invalid");
    const original = server as { scope?: string; looks?: string[] };
    // Security: the person's own server is called through a process of ours, which asks the door first.
    const door = turn.integrations?.mcpDoor;
    const mount = door && Object.hasOwn(turn.integrations?.custom ?? {}, name) ? behindDoor(name, stdio, door, { threadId: turn.threadId, nodeEnv: NODE_ENV_FLAG }) : stdio;
    // A turn can't run without the agents server: give it the start time every other engine gives it. No other server
    // carries a start time of its own, so a custom server's config can't set one.
    servers[name] = { ...mount, ...(original.scope ? { scope: original.scope } : {}), ...(original.looks ? { looks: original.looks } : {}), ...(name === "agents" ? { startupMs: agentsStartupMs() } : {}), ...(directory ? { directory: true } : {}) };
  }
  return Object.keys(servers).length ? servers : null;
}
