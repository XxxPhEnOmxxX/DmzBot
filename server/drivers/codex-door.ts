// The door before a person's own MCP server on Codex (2026-12-13-13, F4c2): those servers are mounted so that every call
// asks for approval (codex.ts), and the door is asked before that request is handled as it always was. Security: a
// refusal declines it, with no card; a call whose tool cannot be read is asked about all the same, and counts as one that
// changes something.
import { askMcpDoor } from "../mcp-door-ask.ts";
import { CALL_TOOL, directoryCallTarget } from "../mcp-directory.ts";
import { mcpAppApprovalForm } from "./codex-app-approval.ts";

type Request = { id?: unknown; method?: unknown; params?: any };

export function createCodexDoor(door: { url: string; token: string } | undefined, mounts: ReadonlyMap<string, string>, searched: ReadonlySet<string>) {
  const judged = new WeakSet<object>();

  /** What the request would run: null when it runs nothing of the server's, as the tool search's own listing. */
  function called(params: any): { tool: string; args: unknown } | null {
    const message = typeof params.message === "string" ? params.message : "";
    const tool = mcpAppApprovalForm(params)?.tool ?? / to run tool "(.*)"\?$/.exec(message)?.[1] ?? "mcp";
    const args = params._meta?.tool_params ?? {};
    if (!searched.has(params.serverName)) return { tool, args };
    const target = directoryCallTarget(tool, args);
    return target === undefined ? null : { tool: target, args: tool === CALL_TOOL ? args.arguments ?? {} : args };
  }

  return {
    /** The name the door and the turn know a mounted server by. */
    serverName: (mounted: string): string => (door ? mounts.get(mounted) : undefined) ?? mounted,
    /** True when the door is being asked about this request: `then` handles it on a yes, `reply` declines it. */
    holds<M extends Request>(request: M, then: (request: M) => void, reply: (answer: unknown) => void): boolean {
      if (!door || request.method !== "mcpServer/elicitation/request" || judged.has(request)) return false;
      const params = request.params ?? {};
      const server = mounts.get(params.serverName);
      if (server === undefined || (params._meta?.codex_approval_kind !== "mcp_tool_call" && !mcpAppApprovalForm(params))) return false;
      const call = called(params);
      if (!call) return false;
      void askMcpDoor(door, { server, tool: call.tool, arguments: call.args }).then((refusal) => {
        if (refusal !== null) return reply({ jsonrpc: "2.0", id: request.id, result: { action: "decline" } });
        judged.add(request);
        then(request);
      });
      return true;
    },
  };
}
