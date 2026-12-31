// messenger: what a bot may do with the messenger conversation it answers (spec 2026-12-27-84, section 7). The server
// finds the conversation by the turn and decides whom it may go to (host/messenger-transfer.ts).
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const MESSENGER_TOOL = "messenger";

export async function callMessengerTool({ action, to, text, quote, matter, done, owes, number, off, every_hours }: Json, { client }: ToolCallContext): Promise<ToolCallResult> {
  const given = Object.fromEntries(Object.entries({ to, text, quote, matter, done, owes, number, off, every_hours }).filter(([, value]) => value !== undefined && value !== null));
  const { ok, body } = await client.apiResponse("/api/internal/messenger", { method: "POST", body: JSON.stringify({ action, ...given }) });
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

/** The same tool where who writes is answered only about what was opened with them (spec 2026-12-27-97, section 4). */
export const MATTER_MESSENGER_TOOL_DEFINITION = {
  name: MESSENGER_TOOL,
  description: "What you do besides answering here. report: their answer goes to who had you write (text: in your words; quote: their sentence; matter: when several; done: concluded, quote copied exactly; owes: you promised something, false once settled). off_matter: they ask about anything else; they get a fixed answer and yours is not sent.",
  inputSchema: {
    type: "object",
    properties: { action: { type: "string", enum: ["report", "off_matter"] }, text: { type: "string", maxLength: 1200 }, quote: { type: "string", maxLength: 400 }, matter: { type: "string" }, done: { type: "boolean" }, owes: { type: "boolean" } },
    required: ["action"],
  },
};

const LEFT_ACTIONS = ["left_read", "left_ignore", "left_block", "left_settings"];
const LEFT_PROPERTIES = { number: { type: "integer" }, off: { type: "boolean" }, every_hours: { type: "integer", minimum: 1, maximum: 168 } };

/** For the owner of a personal bot with a channel of their own (spec 2026-12-27-97, section 7). */
export const LEFT_MESSENGER_TOOL_DEFINITION = {
  name: MESSENGER_TOOL,
  description: "Messages people you do not know left for your person on their own channel. left_read: lists them, numbered. left_ignore, left_block (number), only if your person asks. left_settings: off takes none; every_hours spaces the notices.",
  inputSchema: { type: "object", properties: { action: { type: "string", enum: LEFT_ACTIONS }, ...LEFT_PROPERTIES }, required: ["action"] },
};

/** The same, where that owner writes to their bot by a messenger. */
export const BOTH_MESSENGER_TOOL_DEFINITION = {
  name: MESSENGER_TOOL,
  description: "This messenger conversation. transfer (to): another bot answers from now on. stop_messages: they asked not to be written to. speak (text): in a triggered group. left_read: what strangers left for your person; left_ignore, left_block (number), left_settings (off, every_hours) only if they ask.",
  inputSchema: { type: "object", properties: { action: { type: "string", enum: ["transfer", "stop_messages", "speak", ...LEFT_ACTIONS] }, to: { type: "string" }, text: { type: "string" }, ...LEFT_PROPERTIES }, required: ["action"] },
};
