// Which nodes of the reading a kept operation touched (2026-12-27-91), for the mark on the map. Every operation of the
// Studio says; one of channels, of messenger groups or of links between agents names none, as no tool does it through here.
import { STUDIO_ROOT } from "../../shared/studio.ts";
import type { StoredOperation } from "./changes.ts";
import { NONE } from "./operations.ts";

type NodesOf = (kept: StoredOperation) => string[];

const at = (kind: "bot" | "unit", id: unknown): string[] => (typeof id === "string" && id !== NONE ? [`${kind}:${id}`] : []);
const group: NodesOf = (kept) => at("unit", kept.group);
const bot: NodesOf = (kept) => at("bot", kept.bot);
const node: NodesOf = (kept) => (typeof kept.node === "string" ? [kept.node] : []);
const nothing: NodesOf = () => [];
const every = (of: NodesOf, ...operations: string[]) => Object.fromEntries(operations.map((op) => [op, of]));

const NODES: Readonly<Record<string, NodesOf>> = {
  create_group: (kept) => at("unit", kept.id),
  ...every(group, "change_group", "archive_group", "activate_unit", "add_person", "remove_person", "set_group_context", "undo_group_context", "set_group_defaults"),
  ...every((kept) => [...group(kept), ...bot(kept)], "set_group_work"),
  ...every((kept) => [...bot(kept), ...group(kept)], "set_coordinator", "move_bot"),
  set_reach: () => [STUDIO_ROOT],
  ...every(node, "arrange", "pause", "release_resource", "withdraw_resource"),
  ...every(bot, "set_bot_audience", "set_bot_servers", "set_bot_server_list", "set_bot_app", "set_bot_skill", "connect_bot", "disconnect_bot"),
  ...every(nothing,
    "create_agent_link", "change_agent_link", "pause_agent_link", "resume_agent_link", "end_agent_link",
    "add_channel", "change_channel", "remove_channel", "link_bot", "change_link", "unlink_bot", "set_channel_policy", "resume_link_starts", "release_starts", "set_channel_templates", "add_contact",
    "activate_messenger_group", "change_messenger_group", "stop_messenger_group", "refuse_messenger_group", "take_out_messenger_group", "resume_messenger_initiative", "resend_messenger_presentation", "add_messenger_group", "forget_messenger_group",
    "link_event_channel", "unlink_event_channel", "turn_event_channel", "fill_event_channel",
    "add_trigger", "change_trigger", "turn_trigger", "take_trigger", "remove_trigger", "restore_trigger", "revert_trigger"),
};

export const NODE_OPERATIONS: readonly string[] = Object.keys(NODES);
export const nodesOf: NodesOf = (kept) => (Object.hasOwn(NODES, kept.op) ? NODES[kept.op]!(kept) : []);
