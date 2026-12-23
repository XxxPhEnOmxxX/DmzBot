// Counts a Codex turn's finished MCP calls. Codex reports a call's server apart from its tool, so its driver counts them;
// the steps it shows carry the bare tool name, which the server's own count leaves alone.
import { CATALOG_TOOL_NAMES } from "../agents-bridge-names.ts";
import { capabilityOfCall } from "../capability-usage.ts";
import { CALL_TOOL, directoryCallTarget } from "../mcp-directory.ts";
import { noteToolUse } from "../tool-usage.ts";
import { bridgedCallTarget } from "./agents-bridge.ts";
import { toolDetailPreview } from "../tool-summary.ts";

/** `directories` are the mounts behind DmzBot's own tool search; `custom` names each of the bot's own servers by its mount. */
export function noteCodexToolUse(botId: string | undefined, item: any, directories: ReadonlySet<string>, custom: ReadonlyMap<string, string>): void {
  if (item?.type !== "mcpToolCall" || typeof item.server !== "string") return;
  const { server } = item;
  const bridged = server === "agents" ? bridgedCallTarget(item.tool, item.arguments) : undefined;
  const ran = bridged !== undefined && CATALOG_TOOL_NAMES.has(bridged) ? bridged
    : item.tool === CALL_TOOL && directories.has(server) ? directoryCallTarget(CALL_TOOL, item.arguments) : undefined;
  const tool = ran ?? item.tool;
  if (typeof tool !== "string") return;
  const name = custom.get(server), id = capabilityOfCall(server, tool);
  const failed = item.status === "failed" || item.status === "declined" || item.result?.isError === true;
  noteToolUse(botId, server, tool, Date.now(), { ok: !failed, output: failed ? toolDetailPreview(item.error ?? item.result) : undefined },
    name !== undefined ? `mcp:${name}` : id?.startsWith("mcp:") ? null : id);
}
