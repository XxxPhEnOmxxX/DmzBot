// By which tool a bot does each operation of the Studio (2026-12-27-91), so that nothing the screen does is left without a
// tool or a written reason (ADR 0014, item 4.1). An operation is told by its family too: two may share a name.
// Security invariant: what is on a channel or on a group of a messenger is for the screen alone (N3, ADR 0035).
import type { FamilyName, OperationFamily } from "./apply.ts";

/** Where in the Studio a person does what no tool does. */
export type StudioScreen = "channels";
/** `narrows`: a bot only takes away with it; to give is for the screen. */
/** `own`: why that tool does it its own way, not through these operations. */
export type BotTool = { tool: string; only?: "narrows"; own?: string } | { none: "web-only"; where: StudioScreen };

const GROUPS: BotTool = { tool: "group_setup" }, STUDIO: BotTool = { tool: "studio" }, SERVERS: BotTool = { tool: "mcp_server" };
const LINKS: BotTool = { tool: "agent_link", own: "it keeps its own consents of both ends" };
const CHANNELS: BotTool = { none: "web-only", where: "channels" };

export const BOT_TOOLS: Readonly<Record<`${FamilyName}/${string}`, BotTool>> = {
  "groups/create_group": GROUPS,
  "groups/change_group": GROUPS,
  "groups/archive_group": GROUPS,
  "groups/activate_unit": GROUPS,
  "groups/add_person": GROUPS,
  "groups/remove_person": GROUPS,
  "groups/move_bot": GROUPS,
  "groups/set_coordinator": GROUPS,
  "groups/set_group_context": GROUPS,
  "groups/undo_group_context": GROUPS,
  "groups/set_group_defaults": GROUPS,
  "groups/set_group_work": GROUPS,
  "groups/set_reach": { tool: "app_settings" },
  "arrange/arrange": GROUPS,
  "resources/pause": STUDIO,
  "resources/set_bot_servers": STUDIO,
  "resources/set_bot_server_list": { tool: "propose_team_setup" },
  "resources/release_resource": SERVERS,
  "resources/withdraw_resource": SERVERS,
  "audience/set_bot_audience": STUDIO,
  "choices/set_bot_app": STUDIO,
  "choices/set_bot_skill": STUDIO,
  // A connection is asked for by a request (2026-12-27-89), whose yes is given only on the web.
  "connections/connect_bot": { tool: "app_settings", own: "a request whose yes is given only on the web" },
  "connections/disconnect_bot": { tool: "app_settings", own: "a request whose yes is given only on the web" },
  // By the conversation a bot does these with `agent_link`, not through these operations.
  "agent-links/create_agent_link": LINKS,
  "agent-links/change_agent_link": LINKS,
  "agent-links/pause_agent_link": LINKS,
  "agent-links/resume_agent_link": LINKS,
  "agent-links/end_agent_link": LINKS,
  "channels/add_channel": CHANNELS,
  "channels/change_channel": CHANNELS,
  "channels/remove_channel": CHANNELS,
  "channels/link_bot": CHANNELS,
  "channels/change_link": CHANNELS,
  "channels/unlink_bot": CHANNELS,
  "channels/set_channel_policy": CHANNELS,
  "channels/resume_link_starts": CHANNELS,
  "channels/release_starts": CHANNELS,
  "channels/set_channel_templates": CHANNELS,
  "channels/add_contact": CHANNELS,
  "messenger-groups/activate_messenger_group": CHANNELS,
  "messenger-groups/change_messenger_group": CHANNELS,
  "messenger-groups/stop_messenger_group": CHANNELS,
  "messenger-groups/refuse_messenger_group": CHANNELS,
  "messenger-groups/take_out_messenger_group": CHANNELS,
  "messenger-groups/resume_messenger_initiative": CHANNELS,
  "messenger-groups/resend_messenger_presentation": CHANNELS,
  "messenger-groups/forget_messenger_group": CHANNELS,
  "messenger-groups/add_messenger_group": CHANNELS,
  "event-channels/link_event_channel": CHANNELS,
  "event-channels/unlink_event_channel": CHANNELS,
  "event-channels/turn_event_channel": CHANNELS,
  "event-channels/fill_event_channel": CHANNELS,
  "triggers/add_trigger": CHANNELS,
  "triggers/change_trigger": CHANNELS,
  "triggers/turn_trigger": CHANNELS,
  "triggers/take_trigger": CHANNELS,
  "triggers/remove_trigger": CHANNELS,
  "triggers/restore_trigger": CHANNELS,
  "triggers/revert_trigger": CHANNELS,
};

export function botToolOf(family: FamilyName, op: string): BotTool | null {
  const key = `${family}/${op}` as const;
  return Object.hasOwn(BOT_TOOLS, key) ? BOT_TOOLS[key]! : null;
}

/** By the name a tool sends, which says no family: of two that share one, the first. */
export function botToolNamed(op: string): BotTool | null {
  const key = (Object.keys(BOT_TOOLS) as (keyof typeof BOT_TOOLS)[]).find((one) => one.slice(one.indexOf("/") + 1) === op);
  return key ? BOT_TOOLS[key]! : null;
}

/** What an action on a node is done by; null for one that is no operation, as where a bot may be dropped. */
export function botToolFor(nodeKind: string, op: string): BotTool | null {
  const families: readonly FamilyName[] = nodeKind.startsWith("channel") ? ["channels", "messenger-groups", "triggers"] : ["groups", "arrange", "resources", "choices", "channels", "event-channels"];
  for (const family of families) {
    const found = botToolOf(family, op);
    if (found) return found;
  }
  return null;
}

/** The operations with no line in the table, and the lines of no operation. */
export function uncovered(families: readonly OperationFamily[]): { missing: string[]; unknown: string[] } {
  const every = families.flatMap(({ name, operations }) => Object.keys(operations).map((op) => `${name}/${op}`));
  return { missing: every.filter((key) => !Object.hasOwn(BOT_TOOLS, key)), unknown: Object.keys(BOT_TOOLS).filter((key) => !every.includes(key)) };
}
