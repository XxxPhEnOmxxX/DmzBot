// messenger: what a bot may do with the messenger conversation it answers (spec 2026-12-27-84, section 7). The server
// finds the conversation by the turn and decides whom it may go to (host/messenger-transfer.ts).
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const MESSENGER_TOOL = "messenger";

export async function callMessengerTool({ action, to, text }: Json, { client }: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await client.apiResponse("/api/internal/messenger", { method: "POST", body: JSON.stringify({ action, ...(to === undefined || to === null ? {} : { to }), ...(text === undefined || text === null ? {} : { text }) }) });
  return ok ? { text: String(body.text ?? "") } : { text: String(body.error ?? "The messenger could not be reached. Try again shortly."), isError: true };
}

/** At most 700 bytes. It is listed only in a conversation of a messenger. */
export const MESSENGER_TOOL_DEFINITION = {
  name: MESSENGER_TOOL,
  description: "The messenger conversation you are answering. transfer: another bot of this channel (to: its name) answers from now on, starting with this message; use it when they ask for that bot or your instructions send this kind of request there. stop_messages: they asked not to be written to any more; only answers to what they write go out after it. speak: only in work a channel trigger began, say text in its group.",
  inputSchema: {
    type: "object",
    properties: { action: { type: "string", enum: ["transfer", "stop_messages", "speak"] }, to: { type: "string" }, text: { type: "string" } },
    required: ["action"],
  },
};
