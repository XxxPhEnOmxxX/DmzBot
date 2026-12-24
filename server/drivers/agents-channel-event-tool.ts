import { randomUUID } from "node:crypto";

import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const CHANNEL_EVENT_TOOL = "channel_event";

/** The id is made here, once for each call: a send whose answer never came goes again with it, and counts once. */
export async function callChannelEventTool({ type, fields }: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const body = JSON.stringify({ id: randomUUID(), type, ...(fields === undefined || fields === null ? {} : { fields }) });
  const send = () => context.client.apiResponse("/api/internal/channel-event", { method: "POST", body });
  try {
    const { ok, body: said } = await send().catch(send);
    return ok ? { text: String(said.text ?? "") } : { text: String(said.error ?? "The channel could not be reached. Try again shortly."), isError: true };
  } catch {
    return { text: "The channel did not answer, so the event may or may not have been taken. Don't say it was: tell what you were passing on, and end your turn.", isError: true };
  }
}

/** At most 350 bytes. What a channel takes is told with its instructions (event-channel-prompt.ts), never here: a list
 * that named it would differ from channel to channel. */
export const CHANNEL_EVENT_TOOL_DEFINITION = {
  name: CHANNEL_EVENT_TOOL,
  description: "Return an event to the entry channel that woke you, about this subject. Its rules decide what happens, and you are told. Its notice lists the types and fields.",
  inputSchema: {
    type: "object",
    properties: { type: { type: "string" }, fields: { type: "object", additionalProperties: true } },
    required: ["type"],
  },
};
