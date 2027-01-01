// The history of the changes of the Studio, as one person may read it now (2026-12-27-88, T15, U6). Each row is told at
// reading time, from the ids `org_changes` keeps, with today's names.
// Security invariant: nothing leaves that the person's screen would not give them today. An operation is told only when
// they see every node it names and may read its kind of change; a change with none is not sent and not counted.
import type { Permission } from "../../shared/identity/permissions.ts";
import { nodeId } from "../../shared/studio.ts";
import type { StudioHistory, StudioHistoryRow } from "../../shared/studio-history.ts";
import { personKeyOf } from "../person-key.ts";
import type { ServerLineKey } from "../server-lines.ts";
import type { Change, Changes, StoredOperation } from "./changes.ts";

export const PAGE = 30;
/** How many changes are looked at in one turn of the reading. */
const BATCH = 200;

export interface HistoryReader {
  /** The person's id. */
  id: string;
  may(permission: Permission): boolean;
  /** What the screen shows them now, by node id, with its name. */
  seen: ReadonlyMap<string, string>;
  /** The key of who the lines are said to, when it is not the reader: what two people read is compared in one language. */
  spokenTo?: string;
  /** The groups they manage: those whose people they read. */
  manages: ReadonlySet<string>;
  /** `ended`: the link no longer is, so no screen can show it. */
  link(id: string): "seen" | "ended" | "hidden";
}

export interface HistoryDeps {
  changes: Pick<Changes, "page" | "find">;
  /** Whether the node is nowhere any more. */
  gone(node: string): boolean;
  personName(id: string): string | null;
  say(reader: HistoryReader): (key: ServerLineKey, params?: Record<string, string>) => string;
}

/** A node the line names, by the name of its slot in the line. */
type Named = Record<string, string>;
interface Told {
  line: ServerLineKey;
  /** By slot. */
  nodes?: Named;
  /** Words that are no node. */
  words?: Record<string, string>;
  /** Whether this person, the author or not, may read this kind of change. */
  may: boolean;
  /** This person answers for a group the operation touched, so a bot of it that is deleted keeps its place in the line. */
  answers?: boolean;
}
interface Asked {
  op: StoredOperation;
  change: Change;
  reader: HistoryReader;
  mine: boolean;
}
type Describe = (asked: Asked) => Told | null;

const text = (value: unknown): string => String(value);
const unit = (id: unknown) => nodeId("unit", text(id));
const bot = (id: unknown) => nodeId("bot", text(id));
const end = (value: unknown): string => {
  const { kind, id } = value as { kind: "group" | "bot" | "person"; id: string };
  return kind === "group" ? unit(id) : kind === "bot" ? bot(id) : nodeId("person", personKeyOf(id));
};

/** A change of the structure: who runs the company's, or answers for a group it touched. */
const answersFor = ({ reader }: Asked, ...groups: unknown[]) => groups.some((id) => typeof id === "string" && reader.manages.has(id));
const structure = (asked: Asked, ...groups: unknown[]) => asked.mine || asked.reader.may("org.manage") || answersFor(asked, ...groups);
const ofGroup = (line: ServerLineKey): Describe => (asked) => ({ line, nodes: { group: unit(asked.op.group) }, may: structure(asked, asked.op.group) });
/** What of a bot or a channel no role of the history reads but its author. */
const own = (line: ServerLineKey, nodes: (op: StoredOperation) => Named = () => ({})): Describe => ({ op, mine }) => ({ line, nodes: nodes(op), may: mine });
const ofBot = (line: ServerLineKey) => own(line, (op) => ({ bot: bot(op.bot) }));
const ofChannel = (line: ServerLineKey) => own(line, (op) => ({ channel: nodeId("channel", text(op.channel)) }));
const ofChannelGroup = (line: ServerLineKey) => own(line, (op) => ({ group: nodeId("channel-group", text(op.group)) }));
const ofEventChannel = (line: ServerLineKey) => own(line, (op) => ({ channel: nodeId("event-channel", text(op.channel)) }));
const ofTrigger = (line: ServerLineKey) => own(line, (op) => ({
  trigger: typeof op.link === "string" ? nodeId("channel-link", op.link) : nodeId("channel-trigger", text(op.trigger)),
}));

const people = (line: ServerLineKey): Describe => ({ op, reader }) => ({
  line, nodes: { group: unit(op.group) }, words: { person: text(op.person) }, may: reader.manages.has(text(op.group)),
});
const link = (line: ServerLineKey): Describe => ({ op, reader, mine }) => {
  const state = reader.link(text(op.link));
  return { line, nodes: { from: end(op.from), to: end(op.to) }, may: state === "seen" || (state === "ended" && (mine || reader.may("bots.manage"))) };
};
const resource = (one: ServerLineKey, every: ServerLineKey): Describe => ({ op, reader }) => {
  const target = text(op.node), everyone = !target.includes(":");
  const nodes: Named = everyone ? {} : { to: target };
  return { line: everyone ? every : one, nodes, words: { what: text(op.name) }, may: reader.may("connectors.manage") };
};

const TABLE: Readonly<Record<string, Describe>> = {
  create_group: (asked) => ({ line: "server.studio.history.groupCreated", nodes: { group: unit(asked.op.id) }, may: structure(asked, asked.op.id) }),
  change_group: (asked) => {
    const parent = asked.op.parent;
    const inside = typeof parent === "string" && parent !== "top" ? { parent: unit(parent) } : null;
    return {
      line: inside ? "server.studio.history.groupMoved" : "server.studio.history.groupChanged",
      nodes: { group: unit(asked.op.group), ...inside }, may: structure(asked, asked.op.group),
    };
  },
  archive_group: ofGroup("server.studio.history.groupArchived"),
  activate_unit: ofGroup("server.studio.history.groupActivated"),
  add_person: people("server.studio.history.personAdded"),
  remove_person: people("server.studio.history.personRemoved"),
  move_bot: (asked) => {
    const { op, change } = asked, out = op.group === "none";
    const from = change.undo?.find((one) => one.op === "move_bot" && one.bot === op.bot)?.group;
    return {
      line: out ? "server.studio.history.botOut" : "server.studio.history.botMoved",
      nodes: { bot: bot(op.bot), ...(out ? {} : { group: unit(op.group) }) }, may: structure(asked, op.group, from), answers: answersFor(asked, op.group, from),
    };
  },
  set_coordinator: (asked) => {
    const none = asked.op.bot === "none";
    return {
      line: none ? "server.studio.history.coordinatorCleared" : "server.studio.history.coordinatorSet",
      nodes: { group: unit(asked.op.group), ...(none ? {} : { bot: bot(asked.op.bot) }) }, may: structure(asked, asked.op.group), answers: answersFor(asked, asked.op.group),
    };
  },
  set_group_context: ofGroup("server.studio.history.contextChanged"),
  undo_group_context: ofGroup("server.studio.history.contextChanged"),
  set_group_defaults: ofGroup("server.studio.history.defaultsChanged"),
  set_group_work: ofGroup("server.studio.history.workChanged"),
  set_reach: (asked) => ({ line: "server.studio.history.reachChanged", may: structure(asked) }),
  arrange: own("server.studio.history.arranged", (op) => ({ node: text(op.node) })),
  pause: ({ op, mine }) => ({ line: op.paused ? "server.studio.history.paused" : "server.studio.history.resumed", nodes: { node: text(op.node) }, may: mine }),
  set_bot_servers: ofBot("server.studio.history.serversChanged"),
  set_bot_server_list: ofBot("server.studio.history.serversChanged"),
  set_bot_audience: ofBot("server.studio.history.audienceChanged"),
  set_bot_app: ofBot("server.studio.history.appsChanged"),
  set_bot_skill: ofBot("server.studio.history.skillsChanged"),
  connect_bot: ofBot("server.studio.history.connected"),
  disconnect_bot: ofBot("server.studio.history.disconnected"),
  release_resource: resource("server.studio.history.released", "server.studio.history.releasedAll"),
  withdraw_resource: resource("server.studio.history.withdrawn", "server.studio.history.withdrawnAll"),
  create_agent_link: link("server.studio.history.linkCreated"),
  change_agent_link: link("server.studio.history.linkChanged"),
  pause_agent_link: link("server.studio.history.linkPaused"),
  resume_agent_link: link("server.studio.history.linkResumed"),
  end_agent_link: link("server.studio.history.linkEnded"),
  add_channel: ofChannel("server.studio.history.channelAdded"),
  add_contact: ofChannel("server.studio.history.channelContactAdded"),
  change_channel: ofChannel("server.studio.history.channelChanged"),
  remove_channel: ofChannel("server.studio.history.channelRemoved"),
  link_bot: ofChannel("server.studio.history.channelBotLinked"),
  change_link: ofChannel("server.studio.history.channelBotChanged"),
  unlink_bot: ofChannel("server.studio.history.channelBotUnlinked"),
  resume_link_starts: ofChannel("server.studio.history.channelStartsResumed"),
  set_channel_policy: own("server.studio.history.channelPolicy"),
  set_channel_templates: ofChannel("server.studio.history.channelTemplates"),
  release_starts: own("server.studio.history.startsReleased"),
  add_messenger_group: ofChannel("server.studio.history.channelGroupAdded"),
  activate_messenger_group: ofChannelGroup("server.studio.history.channelGroupChanged"),
  change_messenger_group: ofChannelGroup("server.studio.history.channelGroupChanged"),
  stop_messenger_group: ofChannelGroup("server.studio.history.channelGroupChanged"),
  refuse_messenger_group: ofChannelGroup("server.studio.history.channelGroupChanged"),
  take_out_messenger_group: ofChannelGroup("server.studio.history.channelGroupChanged"),
  resume_messenger_initiative: ofChannelGroup("server.studio.history.channelGroupChanged"),
  resend_messenger_presentation: ofChannelGroup("server.studio.history.channelGroupChanged"),
  // The group is gone with it, and what was kept of it names no channel.
  forget_messenger_group: own("server.studio.history.channelGroupForgotten"),
  link_event_channel: ofEventChannel("server.studio.history.eventChannelChanged"),
  unlink_event_channel: ofEventChannel("server.studio.history.eventChannelChanged"),
  turn_event_channel: ofEventChannel("server.studio.history.eventChannelChanged"),
  fill_event_channel: ofEventChannel("server.studio.history.eventChannelChanged"),
  add_trigger: ofTrigger("server.studio.history.triggerChanged"),
  change_trigger: ofTrigger("server.studio.history.triggerChanged"),
  turn_trigger: ofTrigger("server.studio.history.triggerChanged"),
  take_trigger: ofTrigger("server.studio.history.triggerChanged"),
  remove_trigger: ofTrigger("server.studio.history.triggerChanged"),
  restore_trigger: ofTrigger("server.studio.history.triggerChanged"),
  revert_trigger: ofTrigger("server.studio.history.triggerChanged"),
};
export const DESCRIBED: ReadonlySet<string> = new Set(Object.keys(TABLE));

export function createHistory({ changes, gone, personName, say }: HistoryDeps) {
  /** The row as this person reads it, with the nodes it names; null when nothing of it is theirs to read. */
  function rowOf(reader: HistoryReader, change: Change): { row: StudioHistoryRow; nodes: ReadonlySet<string> } | null {
    const words = say(reader), mine = change.by === reader.id;
    const lines: string[] = [], nodes = new Set<string>();
    // `orphan`: a line names what is gone in a way that undoing it could only refuse: a deleted bot, or an archived group
    // a release would be given back to.
    let whole = true, orphan = false;
    for (const op of change.operations) {
      const told = Object.hasOwn(TABLE, op.op) ? TABLE[op.op]!({ op, change, reader, mine }) : null;
      const params: Record<string, string> = { ...told?.words };
      let readable = told?.may === true;
      for (const [slot, node] of Object.entries(told?.nodes ?? {})) {
        const name = reader.seen.get(node);
        if (name !== undefined) params[slot] = node.startsWith("unit:") ? `"${name}"` : name;
        else if (gone(node) && (mine || reader.may("org.manage") || (node.startsWith("bot:") && told?.answers === true))) {
          params[slot] = words(node.startsWith("unit:") ? "server.studio.history.goneGroup" : node.startsWith("bot:") ? "server.studio.history.goneBot" : "server.studio.history.goneOther");
        } else readable = false;
      }
      if (params.person !== undefined) params.person = personName(params.person) ?? words("server.studio.history.goneOther");
      if (!told || !readable) {
        whole = false;
        continue;
      }
      orphan ||= Object.values(told.nodes ?? {}).some((node) => (node.startsWith("bot:") || op.op === "withdraw_resource") && !reader.seen.has(node) && gone(node));
      lines.push(words(told.line, params));
      for (const node of Object.values(told.nodes ?? {})) nodes.add(node);
    }
    if (!lines.length) return null;
    /** Who did it, to who would see them on the screen. */
    const named = (id: string): string | null =>
      id === reader.id || reader.may("org.manage") || reader.seen.has(nodeId("person", personKeyOf(id))) ? personName(id) : null;
    const through = change.botId ? reader.seen.get(nodeId("bot", change.botId)) : undefined;
    const first = [...nodes].find((node) => reader.seen.has(node));
    return {
      nodes,
      row: {
        id: change.id, at: change.at, by: named(change.by), via: change.via, ...(through === undefined ? {} : { bot: through }), lines,
        ...(first === undefined ? {} : { node: first }),
        // What is undone is all of it: one who can't read a part is not offered the whole.
        undoable: whole && !orphan && change.undo !== null && change.touched.length > 0 && change.undoneAt === null,
        ...(change.undoneAt === null ? {} : { undone: { at: change.undoneAt, by: change.undoneBy === null ? null : named(change.undoneBy) } }),
      },
    };
  }

  return {
    /** Newest first. `before`: the `next` of the page before it. `node`: only what names it. `ids`: those changes alone,
     * in the order given, however old. */
    read(reader: HistoryReader, { node, before, ids }: { node?: string; before?: string; ids?: readonly string[] } = {}): StudioHistory {
      if (ids) {
        return { rows: ids.flatMap((id) => {
          const change = changes.find(id), found = change && rowOf(reader, change);
          return found ? [found.row] : [];
        }) };
      }
      if (node !== undefined && !reader.seen.has(node)) return { rows: [] };
      const rows: StudioHistoryRow[] = [];
      for (let from = before, batch = changes.page(from, BATCH); batch.length; from = batch.at(-1)!.id, batch = changes.page(from, BATCH)) {
        for (const change of batch) {
          const found = rowOf(reader, change);
          if (!found || (node !== undefined && !found.nodes.has(node))) continue;
          if (rows.length === PAGE) return { rows, next: rows.at(-1)!.id };
          rows.push(found.row);
        }
      }
      return { rows };
    },
  };
}
export type History = ReturnType<typeof createHistory>;
