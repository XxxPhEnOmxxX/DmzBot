// The agents catalog's agent_link tool: the links between agents, made and undone in conversation. The server
// (server/agent-links/tool.ts) reads who is asking from the turn and decides.
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const LINK_TOOL_NAMES: ReadonlySet<string> = new Set(["agent_link"]);

export async function callLinkTool(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse("/api/internal/agent-links", { method: "POST", body: JSON.stringify(args) });
  return ok ? { text: String(body.text ?? "") } : { text: String(body.error ?? "The link could not be changed. Try again shortly."), isError: true };
}

export const LINK_TOOL_DEFINITIONS = [
  {
    name: "agent_link",
    description: "Links between agents of this install only: another server or install cannot be linked, so say that and ask for no address or invite. ask_removal: ask the administration to remove its link. use: googlecalendar,gmail,memory,write,send-pay,delete,file:<path>",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "invite", "accept", "refuse", "limit", "pause", "resume", "end", "ask_removal", "settings"] },
        with: { type: "string" },
        from_group: { type: "string" },
        all_bots: { type: "boolean" },
        link: { type: "string" },
        can: { type: "array", items: { type: "string", enum: ["ask", "work", "notify"] } },
        days: { type: "integer" },
        rounds: { type: "integer" },
        use: { type: "array", items: { type: "string" } },
        policy: { type: "string", enum: ["owners", "admin", "nobody"] },
      },
      required: ["action"],
    },
  },
];
