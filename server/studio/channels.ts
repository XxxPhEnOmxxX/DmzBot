// The channels people talk to bots through, in the Studio's reading: each one a node, each link a line and each
// permission an item of its link (2026-12-27-84). Security invariant: who does not see a channel gets nothing of it, and
// a link to a bot out of the reader's sight is left out whole.
import { MESSENGER_PERMISSIONS, type MessengerGroupView, type MessengerTriggerView, type PermissionGaps } from "../../shared/messengers.ts";
import { nodeId, STUDIO_ROOT, type StudioAction, type StudioItem, type StudioLink, type StudioNode, type StudioPlace } from "../../shared/studio.ts";
import type { Messengers } from "../identity/messengers.ts";
import { may } from "../request-auth.ts";
import { action, type StudioViewer } from "./structure.ts";

export interface ChannelsDeps {
  messengers: Pick<Messengers, "channels" | "linksOf" | "linkFor" | "maySee" | "mayManage" | "policy">;
  /** How its connection is doing. */
  stateOf(channel: string): string;
  gaps(kind: string): PermissionGaps;
  /** The groups the channel is in; absent where the server has none. */
  groups?(channel: string): readonly MessengerGroupView[];
  /** What wakes the bot of a link; absent where the server has none. */
  triggers?: { viewsOf(link: string, reader: { id: string; manages: boolean }): readonly MessengerTriggerView[] };
  /** The id of the person a bot is of. */
  /** `reading`: what this answer already asked, so each person is looked up once in it. */
  ownerOf(botId: string, reading?: Map<string, unknown>): string | null;
  /** The id of who has this key. */
  personId(person: string): string;
}

export interface Channels {
  nodes: StudioNode[];
  places: StudioPlace[];
  items: StudioItem[];
  links: StudioLink[];
  /** What may be done with channels on the nodes other readers bring. */
  actions: Map<string, StudioAction[]>;
}

/** What may be done with a group, where it stands. */
const GROUP_OPERATIONS: Record<MessengerGroupView["state"], readonly string[]> = {
  pending: ["activate_messenger_group", "refuse_messenger_group"], active: ["change_messenger_group", "stop_messenger_group", "take_out_messenger_group", "refuse_messenger_group"], stopped: ["activate_messenger_group", "take_out_messenger_group", "refuse_messenger_group"], refused: ["activate_messenger_group"], out: [],
};

export function readChannels({ person, auth }: StudioViewer, { messengers, stateOf, gaps, groups, triggers, ownerOf, personId }: ChannelsDeps, present: ReadonlySet<string>): Channels {
  const me = personId(person), manages = may(auth, "connectors.manage"), own = may(auth, "connections.own");
  const out: Channels = { nodes: [], places: [], items: [], links: [], actions: new Map() };

  const add = action("add_channel", manages, "connectors.manage"), closed = messengers.policy() === "forbid";
  const reading = new Map<string, unknown>();
  for (const node of present) {
    if (node === STUDIO_ROOT) out.actions.set(node, [add, action("set_channel_policy", manages, "connectors.manage")]);
    else if (node.startsWith("unit:")) out.actions.set(node, [add]);
    else if (node.startsWith("bot:") && ownerOf(node.slice("bot:".length), reading) === me) out.actions.set(node, [action("add_channel", own && !closed, own ? "policy" : "connections.own")]);
  }

  for (const channel of messengers.channels()) {
    if (!messengers.maySee(me, channel.id)) continue;
    const node = nodeId("channel", channel.id), changes = messengers.mayManage(me, channel.id), lacks = channel.owner === null ? "connectors.manage" : "connections.own";
    const can = (...ops: string[]) => ops.map((op) => action(op, changes, lacks));
    const parent = channel.place.at === "company" ? STUDIO_ROOT : nodeId(channel.place.at, channel.place.id);
    out.nodes.push({ id: node, kind: "channel", name: channel.name, state: stateOf(channel.id), can: can("change_channel", "remove_channel", "link_bot") });
    out.places.push({ node, parent: present.has(parent) ? parent : STUDIO_ROOT });

    const missing = gaps(channel.kind);
    for (const link of messengers.linksOf(channel.id)) {
      const id = nodeId("channel-link", link.id), bot = "bot" in link.to ? link.to.bot : null, to = bot === null ? STUDIO_ROOT : nodeId("bot", bot);
      if (!present.has(to)) continue;
      const serves = bot === null || messengers.linkFor(channel.id, bot) !== null;
      out.links.push({ id, from: node, to, kind: bot === null ? "channel-own" : "channel", state: serves ? "active" : "stopped", can: can("change_link", "unlink_bot", ...(bot === null || !triggers ? [] : ["add_trigger"])) });
      for (const trigger of triggers?.viewsOf(link.id, { id: me, manages: changes }) ?? []) {
        out.items.push({
          id: `${id}/channel-trigger/${trigger.id}`, holder: id, family: "channel-trigger", name: trigger.name, state: trigger.state, meaning: "assigned", origin: { kind: "own" },
          can: [...["change_trigger", "take_trigger"].map((op) => action(op, trigger.can.change, changes ? "bot" : lacks)), ...can("turn_trigger", "remove_trigger")],
        });
      }
      for (const permission of MESSENGER_PERMISSIONS) {
        const gap = missing[permission];
        out.items.push({
          id: `${id}/channel-permission/${permission}`, holder: id, family: "channel-permission", name: permission, state: gap ? "unavailable" : link.permissions.includes(permission) ? "on" : "off",
          meaning: "assigned", origin: { kind: "own" }, can: gap && changes ? [action("change_link", false, gap)] : can("change_link"),
        });
      }
    }

    for (const group of groups?.(channel.id) ?? []) {
      const at = nodeId("channel-group", group.id), change = () => (group.state === "active" ? can("change_messenger_group") : []);
      out.nodes.push({ id: at, kind: "channel-group", name: group.name ?? "", state: group.state, can: can(...GROUP_OPERATIONS[group.state], ...(group.state === "active" && group.initiativePaused ? ["resume_messenger_initiative"] : [])) });
      out.places.push({ node: at, parent: node });
      if (group.mode !== null) out.items.push({ id: `${at}/group-mode`, holder: at, family: "group-mode", name: group.mode, state: group.state === "active" ? "on" : "off", meaning: "assigned", origin: { kind: "own" }, can: change() });
      for (const bot of group.bots) {
        const to = nodeId("bot", bot), line = nodeId("channel-group-bot", `${group.id}/${bot}`);
        if (!present.has(to)) continue;
        const serves = group.state === "active" && messengers.linkFor(channel.id, bot)?.permissions.includes("groups");
        out.links.push({ id: line, from: at, to, kind: "channel-group", state: serves ? "active" : "stopped", can: change() });
        for (const tool of group.tools) {
          // Who only sees the channel is told what each group is, and nothing of how it is set up.
          if (tool.bot === bot && changes) out.items.push({ id: `${line}/group-connection/${tool.connection}`, holder: line, family: "group-connection", name: tool.connection, state: tool.mark, meaning: "assigned", origin: { kind: "own" }, can: change() });
        }
      }
    }
  }
  return out;
}
