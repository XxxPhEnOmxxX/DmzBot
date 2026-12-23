import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const EVENT_CHANNEL_TOOL = "event_flow";

export async function callEventChannelTool(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse("/api/internal/event-channel", { method: "POST", body: JSON.stringify(args) });
  return ok ? { text: String(body.text ?? "") } : { text: String(body.error ?? "The channel could not be reached. Try again shortly."), isError: true };
}

/** At most 700 bytes, and 425 at its shortest: every bot carries it, and past that a full Antigravity session loses a
 * connected app's tool to it. So how a flow is written comes from action=guide, and what each action needs from the route. */
export const EVENT_CHANNEL_TOOL_DEFINITION = {
  name: EVENT_CHANNEL_TOOL,
  description: "Set up an entry channel: another system's events (webhook or polling) wake bots by rules, one conversation per subject. For one simple event use trigger. Start with action=guide. mode: collect, watch or on for turn_on; channel or history for delete.",
  inputSchema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["guide", "list", "read", "change", "test", "sample", "turn_on", "pause", "delete"] },
      topic: { type: "string" },
      channel_id: { type: "string" },
      revision: { type: "integer" },
      edits: { type: "array", items: {} },
      events: { type: "array", items: {} },
      mode: { type: "string" },
    },
  },
};
