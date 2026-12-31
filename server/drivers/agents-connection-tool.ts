// The agents catalog's request_connection tool: a bot asks for what nobody connected to it. The server
// (server/host/connection-asks.ts) keeps the request and shows the card; nothing here or there connects.
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const REQUEST_CONNECTION_TOOL = "request_connection";

export async function callRequestConnectionTool(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse("/api/internal/connection-requests", { method: "POST", body: JSON.stringify({ item: args.item, reason: args.reason }) });
  return ok ? { text: String(body.text ?? "") } : { text: String(body.error ?? "The request could not be kept. Go on without it, and say what is missing."), isError: true };
}

export const REQUEST_CONNECTION_TOOL_DEFINITION = {
  name: REQUEST_CONNECTION_TOOL,
  description: "Ask for something not connected to you that the work needs. It only leaves the request for someone who can connect it: go on without it, and don't wait.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      item: { type: "string", maxLength: 200, description: "The id in parentheses in \"Not connected to you\", or the exact name of a company server or app." },
      reason: { type: "string", maxLength: 200, description: "What for, in one line the person reads." },
    },
    required: ["item", "reason"],
  },
};
