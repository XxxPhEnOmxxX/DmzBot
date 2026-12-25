// The groups (ADR 0014, item 4.2) behind one small tool, so no turn carries their schema (Q835): a call without
// operations answers with it and with the groups; a call with them is the plan the server already takes, so the card,
// the authority and the refusals are those of routes/internal-org.ts.
import type { Json } from "./agents-client.ts";
import { completedProposalResult } from "./agents-proposal-result.ts";
import type { ToolCallContext } from "./agents-call.ts";

export const GROUP_SETUP_TOOL = {
  name: "group_setup",
  description: "Your person's groups of people and bots. Call without operations for the groups and the operations schema, or with reason and operations to change them.",
  inputSchema: { type: "object", additionalProperties: false, properties: {
    reason: { type: "string", maxLength: 500 }, operations: { type: "array", maxItems: 40, items: { type: "object" } },
  } },
};

/** Answered, not listed: what a call without operations hands over. */
export const GROUP_OPERATIONS_SCHEMA = { type: "array", minItems: 1, maxItems: 40, items: { type: "object", additionalProperties: false, properties: {
  op: { type: "string", enum: ["create_group", "change_group", "archive_group", "add_person", "remove_person", "move_bot", "set_coordinator", "get_group_context", "set_group_context"] },
  group: { type: "string", description: "Group id or name; none takes a bot out." }, name: { type: "string" },
  parent: { type: "string", description: "Group to sit inside, or top." }, label: { type: "string" }, level: { type: "string", enum: ["view", "chat"] },
  person: { type: "string", description: "Email or id." }, role: { type: "string", enum: ["member", "responsible"] },
  bot: { type: "string", description: "Name or id; set_coordinator takes a bot of the group, or none." }, subgroups: { type: "boolean" },
  text: { type: "string", description: "set_group_context: the whole new context of the group; empty clears it." },
}, required: ["op"] } };
const HOW = "Send reason and operations, applied together. Giving access or archiving waits for the person's yes. A group's context is read by every bot in it and below: get_group_context first, then set_group_context, each alone in its call; the person confirms the whole text.";

export async function callGroupSetup(args: Json, context: Pick<ToolCallContext, "botId" | "threadId" | "client">): Promise<{ text: string; isError?: boolean }> {
  const { api } = context.client;
  const operations = Array.isArray(args.operations) ? args.operations : [];
  if (!operations.length) {
    const catalog = await api("/api/internal/team-setup-catalog");
    if (catalog.error) return { text: String(catalog.error), isError: true };
    return { text: JSON.stringify({ how: HOW, operations: GROUP_OPERATIONS_SCHEMA, groups: catalog.groups ?? [] }) };
  }
  const [first] = operations as Array<{ op?: unknown; group?: unknown } | null>;
  if (operations.length === 1 && first?.op === "get_group_context") {
    const read = await api(`/api/internal/team-setup-catalog?context_of=${encodeURIComponent(String(first.group ?? ""))}`);
    return read.error ? { text: String(read.error), isError: true } : { text: JSON.stringify(read) };
  }
  const result = await api("/api/internal/team-setup-requests", {
    method: "POST", body: JSON.stringify({ fromBotId: context.botId, fromThreadId: context.threadId, plan: { reason: args.reason, org: operations } }),
  });
  return completedProposalResult(result, "the requested group changes")
    ?? { text: `One confirmation card is visible: ${String(result.title)}. Nothing has been applied. The person confirms there; you are not resumed. Say what is waiting and end this turn.` };
}
