import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const EVENT_CHANNEL_TOOL = "event_channel";

export async function callEventChannelTool(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse("/api/internal/event-channel", { method: "POST", body: JSON.stringify(args) });
  return ok ? { text: String(body.text ?? "") } : { text: String(body.error ?? "The channel could not be reached. Try again shortly."), isError: true };
}

/** At most 700 bytes: every bot carries it, so how a flow is written comes from action=guide, only when asked. */
export const EVENT_CHANNEL_TOOL_DEFINITION = {
  name: EVENT_CHANNEL_TOOL,
  description: "Set up an entry channel: another system's events (webhook or polling) wake bots by rules, one conversation per subject. For one simple event use trigger. Start with action=guide.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      action: { type: "string", enum: ["guide", "list", "read", "change", "test", "sample", "turn_on", "pause", "delete"] },
      topic: { type: "string" },
      channel_id: { type: "string" },
      revision: { type: "integer" },
      edits: { type: "array", items: {} },
      events: { type: "array", items: {} },
      mode: { type: "string", enum: ["collect", "watch", "on"] },
      what: { type: "string", enum: ["channel", "history"] },
    },
    required: ["action"],
  },
};
