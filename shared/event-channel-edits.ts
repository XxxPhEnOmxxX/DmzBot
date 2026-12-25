// What a person or a bot changes in an entry channel, a step at a time (ADR 0020). The page applies it to show a draft
// and the server applies it again, to what it has saved, before it checks the whole flow: only the server's answer counts.
import { FLOW_FORMAT, type FlowDocument, type FlowLink, type FlowNode } from "./event-channel.ts";

/** Who fills a slot: bots by id, a department by its key, or a group by its id (ADR 0014). */
export type SlotFilling = { bots: readonly string[] } | { team: string } | { unit: string };

export interface ChannelContent {
  flow: FlowDocument;
  slots: Record<string, SlotFilling>;
  log: boolean;
  /** The group the channel belongs to; absent: the organisation's. It does not travel in the flow's file. */
  unit?: string;
}

export type ChannelEdit =
  | { add: FlowNode }
  /** An option set to null goes back to its default. */
  | { set: string; options: Record<string, unknown> }
  | { remove: string }
  /** A way out leads to one place, so linking it again moves it. */
  | { link: FlowLink }
  | { unlink: FlowLink }
  | { channel: { name?: string | undefined; perDay?: number | null | undefined; log?: boolean | undefined; unit?: string | null | undefined } }
  | { slot: string; to: SlotFilling | null };

/** An edit that does not fit what is there, by its place in the list. */
export interface EditRefusal {
  at: number;
  why: "node-exists" | "no-node" | "keeps-type" | "no-link";
  node: string;
  link?: FlowLink;
}

export const NEW_CHANNEL: ChannelContent = { flow: { format: FLOW_FORMAT, id: "channel", version: "1.0.0", name: "New channel", nodes: [], links: [] }, slots: {}, log: true };

const without = <T>(record: Record<string, T>, drop: (value: T, key: string) => boolean): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([key, value]) => !drop(value, key)));
const nodeOf = (from: string): string => from.split(".")[0]!;

/** Applies each in order and leaves out the ones that do not fit. The flow may come out unfinished: it is not checked here. */
export function editChannel(before: ChannelContent, edits: readonly ChannelEdit[]): { content: ChannelContent; refused: EditRefusal[] } {
  const refused: EditRefusal[] = [];
  let { flow, slots, log, unit } = before;
  for (const [at, edit] of edits.entries()) {
    const refuse = (why: EditRefusal["why"], node: string, link?: FlowLink) => { refused.push({ at, why, node, ...(link ? { link } : {}) }); };
    const has = (id: string): boolean => flow.nodes.some((node) => node.id === id) || (refuse("no-node", id), false);
    if ("add" in edit) {
      if (flow.nodes.some(({ id }) => id === edit.add.id)) refuse("node-exists", edit.add.id);
      else flow = { ...flow, nodes: [...flow.nodes, edit.add] };
    } else if ("set" in edit) {
      if (!has(edit.set)) continue;
      if ("id" in edit.options || "type" in edit.options) refuse("keeps-type", edit.set);
      else flow = { ...flow, nodes: flow.nodes.map((node) => (node.id === edit.set ? without({ ...node, ...edit.options }, (value) => value === null) as FlowNode : node)) };
    } else if ("remove" in edit) {
      if (has(edit.remove)) flow = { ...flow, nodes: flow.nodes.filter(({ id }) => id !== edit.remove), links: flow.links.filter(([from, to]) => nodeOf(from) !== edit.remove && to !== edit.remove) };
    } else if ("link" in edit) flow = { ...flow, links: [...flow.links.filter(([from]) => from !== edit.link[0]), edit.link] };
    else if ("unlink" in edit) {
      const links = flow.links.filter(([from, to]) => from !== edit.unlink[0] || to !== edit.unlink[1]);
      if (links.length === flow.links.length) refuse("no-link", nodeOf(edit.unlink[0]), edit.unlink);
      else flow = { ...flow, links };
    } else if ("slot" in edit) slots = edit.to ? { ...slots, [edit.slot]: edit.to } : without(slots, (_filling, key) => key === edit.slot);
    else {
      const { name, perDay, log: keeps, unit: owner } = edit.channel, { perDay: old, ...rest } = flow, limit = perDay === undefined ? old : perDay ?? undefined;
      flow = { ...rest, ...(name === undefined ? {} : { name }), ...(limit === undefined ? {} : { perDay: limit }) };
      log = keeps ?? log;
      if (owner !== undefined) unit = owner ?? undefined;
    }
  }
  return { content: { flow, slots, log, ...(unit === undefined ? {} : { unit }) }, refused };
}
