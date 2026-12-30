// write_first: a person has the bot write to someone outside who is not in the conversation (spec 2026-12-27-97). The
// server decides whether it may, and shows the person whom and what before anything goes (host/messenger-order.ts).
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const WRITE_FIRST_TOOL = "write_first";
const FIELDS = ["to", "text", "matter", "channel", "at", "template", "close"] as const;

export async function callWriteFirstTool(args: Json, { client }: ToolCallContext): Promise<ToolCallResult> {
  const asked = Object.fromEntries(FIELDS.flatMap((field) => (args[field] === undefined || args[field] === null ? [] : [[field, args[field]]])));
  const { ok, body } = await client.apiResponse("/api/internal/write-first", { method: "POST", body: JSON.stringify(asked) });
  return ok ? { text: String(body.text ?? "") } : { text: String(body.error ?? "The message could not be prepared. Try again shortly."), isError: true };
}

/** At most 900 bytes. It is listed only where the way is open. */
export const WRITE_FIRST_TOOL_DEFINITION = {
  name: WRITE_FIRST_TOOL,
  description: "Write by a messenger to one person outside, when who you talk with asks you to. They see whom and the exact text first, and nothing goes without their yes. One person a call; never a list. If asked whether you are a robot, do not deny it. close: they say a matter is over (matter; to when told).",
  inputSchema: {
    type: "object",
    properties: {
      to: { type: "string", description: "Phone with + and country, and the name if known; or the name of someone who already talks with you" },
      text: { type: "string" },
      matter: { type: "string", description: "A short title of what it is about" },
      channel: { type: "string", description: "Only when told there is more than one" },
      at: { type: "string", description: "ISO 8601 with offset, to send later" },
      close: { type: "boolean" },
    },
    required: ["matter"],
  },
};

const { inputSchema } = WRITE_FIRST_TOOL_DEFINITION;
/** Where a channel takes approved templates. Which there are is said when one is needed, so the list here never changes. */
export const WRITE_FIRST_TEMPLATE_DEFINITION = {
  ...WRITE_FIRST_TOOL_DEFINITION,
  inputSchema: {
    ...inputSchema,
    properties: {
      ...inputSchema.properties,
      template: {
        type: "object",
        description: "Instead of text, where only an approved template reaches them: you are told which",
        properties: { name: { type: "string" }, language: { type: "string" }, fields: { type: "object", additionalProperties: { type: "string" } } },
        required: ["name"],
      },
    },
    required: ["matter"],
  },
};
