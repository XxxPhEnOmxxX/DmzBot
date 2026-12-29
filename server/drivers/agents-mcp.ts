// The "agents" MCP server's answers (JSON-RPC 2.0, no MCP SDK), every tool routed through the harness. `env` is what the
// harness sets for it (see agents-proxy.ts): the stdio proxy an engine starts and the HTTP endpoint an engine reaches
// both answer through it.
import { resolveAgentsCall } from "../../shared/agents-tool-names.ts";
import { TOOL_SCHEMA_PROFILE_ENV } from "../tool-schema-profile.ts";
import { toolsForShareProfile, type ListedTool } from "../tool-list-budget.ts";
import { ownSchemasMayOpen } from "./own-schemas-open.ts";
import { TOOL_BRIDGE_ENV, createToolBridge } from "./agents-bridge.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { turnedOffRefusal } from "./agents-tool-groups.ts";
import { DEFER_TOOLS_ENV, withDeferMarks } from "./agents-claude-defer.ts";
import { callTool, capResult, toolCallContextFromEnv } from "./agents-call.ts";
import { sendToolReceipt } from "./agents-timing.ts";
import type { Json } from "./agents-client.ts";
import { capToolListResult, toolLimitFromEnv } from "../tool-count-limit.ts";
import { fitToolListForBudget, toolSchemaProfileFromEnv } from "../tool-schema-profile.ts";

/** What the agents server lists for `env`, before any tool limit. */
export function agentsToolList(env: NodeJS.ProcessEnv) {
  const profile = catalogProfileFromEnv(env);
  const only = env.DMZ_ONLY_TOOLS?.split(",");
  const available = only ? availableTools(profile).filter((tool) => only.includes(tool.name)) : availableTools(profile);
  const bridge = env[TOOL_BRIDGE_ENV] === "1" ? createToolBridge(available) : undefined;
  const listed = bridge ? bridge.listed : env[DEFER_TOOLS_ENV] === "1" && !only ? withDeferMarks(available, profile.chief && !profile.coordinator) : available;
  // A share of the session's tool budget fits only what is shown; calls are checked against `available` as they are.
  return { profile, available, bridge, listed: toolsForShareProfile(listed as readonly ListedTool[], env[TOOL_SCHEMA_PROFILE_ENV], (line) => console.warn(`[agents] ${line}`), ownSchemasMayOpen("agents")) as typeof listed };
}

/** The engine's own number for a call (Claude Code sends it), or the request's. */
function callIdOf(id: unknown, meta: unknown): string {
  const own = meta && typeof meta === "object" ? (meta as Record<string, unknown>)["claudecode/toolUseId"] : undefined;
  return typeof own === "string" && own ? own : String(id);
}

export function agentsMcp(env: NodeJS.ProcessEnv): (msg: Json) => Promise<Json | undefined> {
  const { profile, available, bridge, listed } = agentsToolList(env);
  /** What a tool this turn does not list answers: turned off, when only that kept it out. */
  const notListed = (name: string, tool: string) => {
    const refusal = turnedOffRefusal(name, tool, profile.toolsOff ?? []);
    return refusal && availableTools({ ...profile, toolsOff: [] }).some((one) => one.name === tool) ? refusal : `Unknown tool: ${name}`;
  };
  const limit = toolLimitFromEnv(env);
  const schemaProfile = toolSchemaProfileFromEnv(env);
  const context = toolCallContextFromEnv(env);
  const ok = (id: unknown, result: unknown): Json => ({ jsonrpc: "2.0", id, result } as Json);
  const rpcErr = (id: unknown, code: number, message: string): Json => ({ jsonrpc: "2.0", id, error: { code, message } } as Json);
  const textResult = (id: unknown, text: string, isError = false) => ok(id, { content: [{ type: "text", text }], isError });
  return async (msg) => {
    const id = msg.id;
    const method = msg.method as string | undefined;
    if (!method) return undefined;
    const params = (msg.params ?? {}) as Json;
    switch (method) {
      case "initialize":
        return ok(id, {
          protocolVersion: (params.protocolVersion as string) ?? "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "dmzbot-agents", version: "0.1.0" },
        });
      case "notifications/initialized":
      case "notifications/cancelled":
        return undefined;
      case "ping":
        return ok(id, {});
      case "tools/list":
        return ok(id, capToolListResult({ tools: fitToolListForBudget(listed as Array<{ name: string; inputSchema?: unknown }>, schemaProfile, (line) => console.warn(`[agents] ${line}`)) }, limit, (line) => console.warn(`[agents] ${line}`)));
      case "tools/call": {
        const called = { name: params.name as string, arguments: (params.arguments ?? {}) as Json };
        // Security: past the bridge a use_tool call is a direct call: same unknown-tool check, callTool and result bounds.
        const bridged = bridge ? await bridge.route(called.name, called.arguments) : undefined;
        if (bridged && "answer" in bridged) return textResult(id, bridged.answer.text, bridged.answer.isError);
        const { name, arguments: args } = bridged ?? called;
        // An alias runs only where the tool it names is listed: never a way to a tool this turn was not given.
        const runs = resolveAgentsCall(name, args).name;
        if (!available.some((t) => t.name === runs)) {
          // A name written into use_tool fails the call, not the protocol: the chat runtime ends a turn on a protocol error.
          const unknown = notListed(name, runs);
          return bridged ? textResult(id, unknown, true) : rpcErr(id, -32602, unknown);
        }
        const startedAt = Date.now();
        try {
          const { text, isError, passthrough } = await callTool(name, args, { ...context, callId: callIdOf(id, params._meta) });
          await sendToolReceipt(context, name, args, startedAt, { ok: !isError, error: text });
          if (passthrough) return ok(id, passthrough);
          return textResult(id, name === "tool_result_read" ? text : await capResult(text, context), isError);
        } catch (e) {
          await sendToolReceipt(context, name, args, startedAt, { ok: false, error: (e as Error).message });
          return textResult(id, await capResult((e as Error).message, context), true);
        }
      }
      default:
        return id !== undefined ? rpcErr(id, -32601, `Method not found: ${method}`) : undefined;
    }
  };
}
