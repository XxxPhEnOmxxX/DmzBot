// The door a person's own MCP server is called through (2026-12-13-13, F4c1): how a call counts and what the
// conversation is told it read. Security: the server's own names and annotations are its word, never ours. They can
// only settle what nobody has classified, and a saved class always wins.
import type { ActionClass, ToolClass, ToolClasses } from "../shared/action-class.ts";
import { classOfOwnServerTool, type ClassOfCall } from "./action-class.ts";
import type { OutsideSource } from "./turn-taint.ts";

export const MCP_CALL_ROUTE = "/api/internal/mcp-call";

/** Null is reading. */
export const mcpCallClass = (server: string, tool: string, declared: ClassOfCall["declared"], saved: ToolClass | undefined): ActionClass | null =>
  saved ? (saved === "read" ? null : saved) : classOfOwnServerTool(server, tool, declared);

/** The class a person saved for this tool; with several servers mounted as one, any that does not read wins. */
export function savedToolClass(servers: Record<string, unknown> | undefined, names: readonly string[], tool: string): ToolClass | undefined {
  let found: ToolClass | undefined;
  for (const name of names) {
    const classes = servers && Object.hasOwn(servers, name) ? (servers[name] as { toolClasses?: ToolClasses }).toolClasses : undefined;
    const saved = classes && Object.hasOwn(classes, tool) ? classes[tool] : undefined;
    if (saved && (!found || found === "read")) found = saved;
  }
  return found;
}

const SHORT_NAME = /^[\p{L}\p{N} ._:&+-]{1,64}$/u;
export const mcpSource = (name: string): OutsideSource => (SHORT_NAME.test(name) ? { kind: "mcp", name } : { kind: "mcp" });

const UNCHECKED = "Not done: DmzBot could not be checked about this call, so it was not made. Try again.";

/** Asked by whoever is about to call the server. Null lets the call through; else what the model is told. Anything but
 * a clear yes refuses. */
export async function askMcpDoor(door: { url: string; token: string }, call: Record<string, unknown>, signal: AbortSignal): Promise<string | null> {
  try {
    const answer = await fetch(`${door.url}${MCP_CALL_ROUTE}`, { method: "POST", redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      headers: { authorization: `Bearer ${door.token}`, "content-type": "application/json" }, body: JSON.stringify(call) });
    const body = await answer.json() as { ok?: unknown; error?: unknown } | null;
    if (answer.status === 200 && body?.ok === true) return null;
    return typeof body?.error === "string" && body.error ? body.error : UNCHECKED;
  } catch {
    return UNCHECKED;
  }
}

/** The server a runtime's tool call runs on, from the name its grant knows it by (mcp__<server>__<tool>), for the event
 * that marks the conversation. Behind the door nothing is said: the door marks once it has judged the call, and a mark made
 * as the call starts would hold the very call that first reads. */
export function mcpServerOf(permissionTool: string | undefined, door: unknown): { mcpServer?: string } {
  const server = door ? undefined : /^mcp__(.+?)__/.exec(permissionTool ?? "")?.[1];
  return server ? { mcpServer: server } : {};
}
