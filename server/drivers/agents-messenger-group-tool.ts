// group_connections: the connections marked for the messenger group a bot answers (spec 2026-12-27-96, section 5). The
// server makes each call itself and decides it by who asked (host/messenger-group-turns.ts).
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const MESSENGER_GROUP_TOOL = "group_connections";
/** All a bot is listed in a group. The rest is refused there by the server (host/messenger-group-reach.ts). */
export const IN_MESSENGER_GROUP: ReadonlySet<string> = new Set([MESSENGER_GROUP_TOOL, "skill_read", "skills_list", "memory_update"]);

export async function callMessengerGroupTool({ action, connection, tool, arguments: args }: Json, { client }: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await client.apiResponse("/api/internal/group-connections", { method: "POST", body: JSON.stringify({ action, connection, tool, arguments: args }) });
  return ok ? { text: String(body.text ?? "") } : { text: String(body.error ?? "The connections could not be reached. Try again shortly."), isError: true };
}

/** At most 700 bytes. It is listed only in a messenger's group. */
export const MESSENGER_GROUP_TOOL_DEFINITION = {
  name: MESSENGER_GROUP_TOOL,
  description: "The connections you may use in this group, for whoever called you. list: which there are, with their tools. call: use one (connection, tool, arguments). What changes something waits for the confirmation of who asked, sent to them outside the group. Say in the group only what the answer lets you say.",
  inputSchema: {
    type: "object",
    properties: { action: { type: "string", enum: ["list", "call"] }, connection: { type: "string" }, tool: { type: "string" }, arguments: { type: "object" } },
    required: ["action"],
  },
};
