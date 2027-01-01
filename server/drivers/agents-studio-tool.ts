// The structure as the person sees it, behind one small tool (2026-12-27-91), so no turn carries its operations: a call
// with nothing answers how to use it, with them and with the groups. Who may do what is the server's to say, on every call
// (studio/requests.ts).
import type { Json } from "./agents-client.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";

export const STUDIO_TOOL = {
  name: "studio",
  description: "Find, pause and block bots, groups and tools of the structure. Call empty for how.",
  inputSchema: { type: "object", additionalProperties: false, properties: {
    look: { type: "string" }, reason: { type: "string" }, operations: { type: "array", items: { type: "object" } },
  } },
};

/** Answered, not listed: what a call with nothing hands over. */
export const STUDIO_OPERATIONS_SCHEMA = { type: "array", minItems: 1, maxItems: 1, items: { type: "object", additionalProperties: false, properties: {
  op: { type: "string", enum: ["pause", "set_bot_servers", "set_bot_app", "set_bot_skill", "set_bot_audience", "undo"] },
  node: { type: "string", description: "pause: the id of a bot or a group." }, paused: { type: "boolean" },
  bot: { type: "string", description: "set_bot_*: the bot's id." }, server: { type: "string" }, app: { type: "string" }, skill: { type: "string" },
  blocked: { type: "boolean", description: "set_bot_*: true takes it from this bot alone." },
  people: { type: "array", items: { type: "object" }, description: "set_bot_audience: [{id, level}], only lowering; level none, view or chat." },
  change: { type: "string", description: "undo: the id of a change, from look \"changes\"." },
}, required: ["op"] } };
const HOW = "look finds by name or by id, several apart by commas, and says what each has, what is above it and which tool does each change. Then send reason and one operation, always by id, never by name: when a name may be more than one, ask the person which. What takes away applies at once and the person can undo it; what gives back, or the server says needs a yes, waits on a card for the person. look \"changes\" lists the last changes of the structure, newest first; {op:\"undo\", change} takes one back, and waits on a card when it gives or takes access.";

export async function callStudio(args: Json, { botId, threadId, client, callId }: Pick<ToolCallContext, "botId" | "threadId" | "client"> & { callId?: string }): Promise<ToolCallResult> {
  const operations = Array.isArray(args.operations) ? args.operations : [], look = typeof args.look === "string" ? args.look.trim() : "";
  const { ok, body } = operations.length
    ? await client.apiResponse("/api/internal/studio", { method: "POST", body: JSON.stringify({ fromBotId: botId, fromThreadId: threadId, reason: args.reason, operations, ...(callId ? { callId } : {}) }) })
    : await client.apiResponse("/api/internal/studio" + (look ? `?look=${encodeURIComponent(look)}` : ""));
  if (!ok) return { text: `${String(body.error)}${body.candidates ? `\n\nIt may be: ${JSON.stringify(body.candidates)}` : ""}`, isError: true };
  if (!operations.length) return { text: JSON.stringify(look ? body : { how: HOW, operations: STUDIO_OPERATIONS_SCHEMA, ...body }) };
  if (body.state === "pending") return { text: `A confirmation card is visible. Nothing has been applied. The person confirms there; you are not resumed. Say what is waiting and end this turn.\n${String(body.detail)}` };
  if (body.already) return { text: `It was already so; nothing changed. ${String(body.detail)}` };
  return { text: `Done: ${String(body.detail)}${body.undoable ? " The person can undo it on the card in this conversation." : ""}` };
}
