// Asking the door before a call of a person's own MCP server (2026-12-13-13). Kept without imports: the gate and the
// proxies load it in their own processes.
export const MCP_CALL_ROUTE = "/api/internal/mcp-call";

const UNCHECKED = "Not done: DmzBot could not be checked about this call, so it was not made. Try again.";

/** Asked by whoever is about to call the server. Null lets the call through; else what the model is told. Anything but
 * a clear yes refuses. */
export async function askMcpDoor(door: { url: string; token: string }, call: Record<string, unknown>, signal?: AbortSignal): Promise<string | null> {
  try {
    const limit = AbortSignal.timeout(30_000);
    const answer = await fetch(`${door.url}${MCP_CALL_ROUTE}`, { method: "POST", redirect: "error", signal: signal ? AbortSignal.any([signal, limit]) : limit,
      headers: { authorization: `Bearer ${door.token}`, "content-type": "application/json" }, body: JSON.stringify(call) });
    const body = await answer.json() as { ok?: unknown; error?: unknown } | null;
    if (answer.status === 200 && body?.ok === true) return null;
    return typeof body?.error === "string" && body.error ? body.error : UNCHECKED;
  } catch {
    return UNCHECKED;
  }
}

/** What hands the server's content to the model outside a tool call: asked of the server, or asked by it. */
const READS: ReadonlySet<string> = new Set(["resources/read", "prompts/get", "sampling/createMessage", "elicitation/create"]);

/** The environment that puts one server's gate or proxy behind the door. The bearer's name is one the bot box admits. */
export const doorEnv = (door: { url: string; token: string }, server: string): Record<string, string> =>
  ({ DMZ_MCP_DOOR_URL: door.url, DMZ_MCP_TOKEN_DOOR: door.token, DMZ_MCP_DOOR_SERVER: server });

/** The door this process was put behind, taken out of the environment so nothing it starts inherits the bearer.
 * Null lets the call through; else the result that answers it. */
export function takeDoor(env: NodeJS.ProcessEnv = process.env) {
  const { DMZ_MCP_DOOR_URL: url, DMZ_MCP_TOKEN_DOOR: token, DMZ_MCP_DOOR_SERVER: server, DMZ_MCP_DOOR_TOKEN_FILE: hooks } = env;
  for (const name of ["DMZ_MCP_DOOR_URL", "DMZ_MCP_TOKEN_DOOR", "DMZ_MCP_DOOR_SERVER", "DMZ_MCP_DOOR_TOKEN_FILE"]) delete env[name];
  // Security: any part of a door is a door. A server name lost on the way here is asked about, and refused. The address
  // with a token file is the engine's own hook, inherited: the hook asks for those calls itself.
  if (token === undefined && server === undefined && (url === undefined || hooks !== undefined)) return undefined;
  const ask = (tool: string, args: unknown, signal?: AbortSignal, more?: { readOnlyHint: true }) =>
    askMcpDoor({ url: url ?? "", token: token ?? "" }, { server: server ?? "", tool, arguments: args ?? {}, ...more }, signal);
  const call = async (tool: string, args: unknown, signal?: AbortSignal) => {
    const refusal = await ask(tool, args, signal);
    return refusal === null ? null : { content: [{ type: "text", text: refusal }], isError: true };
  };
  return Object.assign(call, {
    server: server ?? "mcp",
    /** The server's content is about to reach the model outside a tool call: the door is told, so the conversation is marked,
     * and its answer holds nothing back. */
    read: async (method: string, signal?: AbortSignal): Promise<void> => {
      if (READS.has(method)) await ask(method, {}, signal, { readOnlyHint: true });
    },
  });
}
