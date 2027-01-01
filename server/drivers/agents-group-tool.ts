// The groups (ADR 0014, item 4.2) behind one small tool, so no turn carries their schema (Q835): a call without
// operations answers with it and with the groups; a call with them is the plan the server already takes, so the card,
// the authority and the refusals are those of routes/internal-org.ts.
import { CONNECTION_IDS } from "../../shared/connections.ts";
import type { Json } from "./agents-client.ts";
import { completedProposalResult } from "./agents-proposal-result.ts";
import { STUDIO_HINT } from "./agents-studio-tool.ts";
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
  op: { type: "string", enum: ["create_group", "change_group", "archive_group", "activate_unit", "add_person", "remove_person", "move_bot", "set_coordinator", "get_group_context", "set_group_context", "undo_group_context", "get_group_defaults", "set_group_defaults", "create_bot", "arrange"] },
  group: { type: "string", description: "Group id or name; none takes a bot out." }, name: { type: "string" },
  parent: { type: "string", description: "Group to sit inside, or top." }, label: { type: "string" }, level: { type: "string", enum: ["view", "chat"] },
  person: { type: "string", description: "Email or id." }, role: { type: "string", enum: ["member", "responsible"] },
  bot: { type: "string", description: "Name or id; set_coordinator takes a bot of the group, or none." }, subgroups: { type: "boolean" },
  text: { type: "string", description: "set_group_context: the whole new context of the group; empty clears it." },
  defaults: { type: "object", description: "set_group_defaults: all of what new bots of the group start with; {} clears it.", additionalProperties: false, properties: {
    modelSelection: { type: "object", additionalProperties: false, properties: { instanceId: { type: "string" }, model: { type: "string" }, effort: { type: "string" } }, required: ["instanceId", "model"] },
    approvalMode: { type: "string", enum: ["ask", "auto"] }, soul: { type: "string" }, capabilityProfile: { type: "string", enum: ["support", "analyst", "chief"] },
  } },
  node: { type: "string", description: "arrange: unit:<group id> or bot:<bot id>; parent is then company or unit:<group id>, where it already is." },
  after: { type: "string", description: "arrange: the node beside it to go right after; omit to go first." },
  side: { type: "string", enum: ["left", "right"], description: "arrange: side of the map, only directly under company." },
  title: { type: "string", description: "create_bot: its role." }, instructions: { type: "string", description: "create_bot: becomes its soul." },
  modelSelection: { type: "object", description: "create_bot: omit for the group's or the workspace default." },
  connections: { type: "array", items: { type: "string", enum: [...CONNECTION_IDS] }, description: "create_bot: what it is born connected to." },
  model: { type: "string", description: "create_bot: a bot template (new, or a ready bot's id), not the AI model." },
}, required: ["op"] } };
const HOW = "Send reason and operations, applied together. Giving access, archiving or activating waits for the person's yes. A new group is assembling: its bots take no work until activate_unit, so once it is ready propose that. A group's context is read by every bot in it and below: get_group_context first, then set_group_context; undo_group_context goes back to the text the last change replaced. Each goes alone in its call; the person confirms the whole text. Defaults work the same way: get_group_defaults, then set_group_defaults. create_bot (leads only; name, title, instructions, group) makes one bot in a group with its defaults, alone in its call, four a turn at most. arrange sets the order everyone sees on the map, moves nothing between groups, and goes alone in its call.";

const { properties } = GROUP_OPERATIONS_SCHEMA.items;
/** The same, where the server keeps whom a group's blocked work goes to (features.singleLine): its groups then carry `work`. */
const WITH_WORK = { ...GROUP_OPERATIONS_SCHEMA, items: { ...GROUP_OPERATIONS_SCHEMA.items, properties: { ...properties,
  op: { ...properties.op, enum: [...properties.op.enum, "set_group_work"] },
  pick: { type: "string", enum: ["load", "order", "type"], description: "set_group_work: who gets a demand with no owner: the least loaded, whoever waited longest, or the bots of its type." },
  types: { type: "array", description: "set_group_work: the bots of each type, all of them; [] clears it.", items: { type: "object", additionalProperties: false, properties: { type: { type: "string" }, bots: { type: "array", items: { type: "string" } } }, required: ["type", "bots"] } },
} } };
const WORK_HOW = " set_group_work names the group's resource bot (bot, in the group or below it), the one that can reach a person for what the others cannot settle, and that person (person; none is who answers for the group). A group without one uses the group above's; resource false means it has none, so tell the person.";

export async function callGroupSetup(args: Json, context: Pick<ToolCallContext, "botId" | "threadId" | "client" | "studio">,
  createBot: (args: Json, group: string) => Promise<{ text: string; isError?: boolean }>): Promise<{ text: string; isError?: boolean }> {
  const { api } = context.client;
  const operations = Array.isArray(args.operations) ? args.operations : [];
  if (!operations.length) {
    const catalog = await api("/api/internal/team-setup-catalog");
    if (catalog.error) return { text: String(catalog.error), isError: true };
    const groups = (catalog.groups ?? []) as Array<{ work?: unknown }>, work = groups.some((group) => group.work !== undefined);
    return { text: JSON.stringify({ how: [work ? HOW + WORK_HOW : HOW, ...(context.studio ? [STUDIO_HINT] : [])].join(" "), operations: work ? WITH_WORK : GROUP_OPERATIONS_SCHEMA, groups }) };
  }
  const [first] = operations as Array<{ op?: unknown; group?: unknown } | null>;
  if ((operations as Array<{ op?: unknown } | null>).some((one) => one?.op === "create_bot")) {
    const one = first as Json;
    if (operations.length !== 1 || !String(one.group ?? "").trim()) return { text: "create_bot goes alone in its call and needs the group.", isError: true };
    return createBot({ name: one.name, role: one.title, instructions: one.instructions, modelSelection: one.modelSelection, connections: one.connections, model: one.model }, String(one.group));
  }
  const reads = operations.length === 1 ? ({ get_group_context: "context_of", get_group_defaults: "defaults_of" } as Record<string, string>)[String(first?.op)] : undefined;
  if (reads) {
    const read = await api(`/api/internal/team-setup-catalog?${reads}=${encodeURIComponent(String(first!.group ?? ""))}`);
    return read.error ? { text: String(read.error), isError: true } : { text: JSON.stringify(read) };
  }
  const result = await api("/api/internal/team-setup-requests", {
    method: "POST", body: JSON.stringify({ fromBotId: context.botId, fromThreadId: context.threadId, plan: { reason: args.reason, org: operations } }),
  });
  return completedProposalResult(result, "the requested group changes")
    ?? { text: `One confirmation card is visible: ${String(result.title)}. Nothing has been applied. The person confirms there; you are not resumed. Say what is waiting and end this turn.` };
}
