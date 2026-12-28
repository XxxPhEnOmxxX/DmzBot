// demands: what stays open past a turn (ADR 0036), read and changed as the server lets whoever the turn is for
// (routes/internal-demands.ts). Security: no action of it gives a yes.
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const DEMANDS_TOOL = "demands";

export async function callDemandsTool(args: Json, { client }: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await client.apiResponse("/api/internal/demands", { method: "POST", body: JSON.stringify(Object.fromEntries(Object.entries(args).filter(([, value]) => value !== null && value !== undefined))) });
  return ok ? { text: String(body.text ?? "") } : { text: String(body.error ?? "What is open could not be reached. Try again shortly."), isError: true };
}

/** At most 1,500 bytes. */
export const DEMANDS_TOOL_DEFINITION = {
  name: DEMANDS_TOOL,
  description: "What stays open past this turn. Your answer closes what you were asked, unless you update it first. No id: what this turn was asked. open: something new; what the person said they will do (owes person) with their exact words as evidence. update: what is missing (need), who owes the next step, when to look again (check: you are woken then). close: evidence in a few words; a person's step only with their own words, copied exactly. same: what is asked now is the open id. take: one your group has with nobody. assign: to another bot. link: id is part of, depends on or is related to another. undo: your last change.",
  inputSchema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["list", "read", "open", "update", "close", "same", "assign", "take", "link", "undo"] },
      id: { type: "string" },
      title: { type: "string" },
      need: { type: "string" },
      owes: { type: "string", enum: ["bot", "person", "outside"] },
      check: { type: "string", description: '"tomorrow 9am" or ISO' },
      due: { type: "string", description: 'Same, or "none"' },
      urgent: { type: "boolean" },
      evidence: { type: "string" },
      to: { type: "string", description: 'assign: bot id. link: the other id. open: "group"' },
      kind: { type: "string", enum: ["part", "depends", "related"] },
    },
    required: ["action"],
  },
};
