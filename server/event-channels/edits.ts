// What a bot changes in a channel, a step at a time: the rest of the flow stays as it was, and one wrong edit leaves all
// of it as it was.
import { z } from "zod";

import { FLOW_FORMAT, type FlowDocument, type FlowNode, type FlowProblem } from "../../shared/event-channel.ts";
import type { ChannelRevision } from "./diff.ts";
import { validateFlow } from "./format.ts";

const MAX_EDITS = 200;
const link = z.tuple([z.string().max(200), z.string().max(200)]);
const filling = z.union([z.strictObject({ bots: z.array(z.string().min(1).max(200)).min(1).max(50) }), z.strictObject({ team: z.string().min(1).max(200) })]);
const edit = z.union([
  z.strictObject({ add: z.looseObject({ id: z.string(), type: z.string() }) }),
  z.strictObject({ set: z.string(), options: z.record(z.string(), z.unknown()) }),
  z.strictObject({ remove: z.string() }),
  z.strictObject({ link }),
  z.strictObject({ unlink: link }),
  z.strictObject({ channel: z.strictObject({ name: z.string().optional(), perDay: z.number().nullable().optional(), log: z.boolean().optional() }) }),
  z.strictObject({ slot: z.string().min(1).max(200), to: filling.nullable() }),
]);
/** An option set to null goes back to its default. A way out leads to one place, so linking it again moves it. */
export type ChannelEdit = z.infer<typeof edit>;

type Content = Pick<ChannelRevision, "flow" | "slots" | "log">;
export type Edited = { ok: true } & Content | { ok: false; problems: FlowProblem[] };

export const NEW_CHANNEL: Content = { flow: { format: FLOW_FORMAT, id: "channel", version: "1.0.0", name: "New channel", nodes: [], links: [] }, slots: {}, log: true };

const KINDS = "add, set, remove, link, unlink, channel or slot";
const without = <T>(record: Record<string, T>, drop: (value: T, key: string) => boolean): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([key, value]) => !drop(value, key)));
const nodeOf = (port: string): string => port.split(".")[0]!;

export function applyEdits(before: Content, edits: readonly unknown[]): Edited {
  const problems: FlowProblem[] = [];
  const wrong = (message: string, node?: string) => { problems.push({ code: "shape", ...(node === undefined ? {} : { node }), message }); };
  if (!edits.length || edits.length > MAX_EDITS) wrong(`Send from 1 to ${MAX_EDITS} edits.`);
  let flow: FlowDocument = before.flow, slots = before.slots, log = before.log;
  const has = (id: string): boolean => flow.nodes.some((node) => node.id === id) || (wrong(`There is no node "${id}".`, id), false);

  for (const [at, raw] of edits.slice(0, MAX_EDITS).entries()) {
    const read = edit.safeParse(raw);
    if (!read.success) { wrong(`Edit ${at + 1} is not one of ${KINDS}, or lacks something. See guide.`); continue; }
    const one = read.data;
    if ("add" in one) {
      if (flow.nodes.some((node) => node.id === one.add.id)) wrong(`There is already a node "${one.add.id}": use set.`, one.add.id);
      else flow = { ...flow, nodes: [...flow.nodes, one.add as FlowNode] };
    } else if ("set" in one) {
      if (!has(one.set)) continue;
      if ("id" in one.options || "type" in one.options) { wrong("A node keeps its id and type: remove it and add another.", one.set); continue; }
      flow = { ...flow, nodes: flow.nodes.map((node) => (node.id === one.set ? without({ ...node, ...one.options }, (value) => value === null) as FlowNode : node)) };
    } else if ("remove" in one) {
      if (has(one.remove)) flow = { ...flow, nodes: flow.nodes.filter(({ id }) => id !== one.remove), links: flow.links.filter(([from, to]) => nodeOf(from) !== one.remove && to !== one.remove) };
    } else if ("link" in one) flow = { ...flow, links: [...flow.links.filter(([from]) => from !== one.link[0]), one.link] };
    else if ("unlink" in one) {
      const links = flow.links.filter(([from, to]) => from !== one.unlink[0] || to !== one.unlink[1]);
      if (links.length === flow.links.length) wrong(`Nothing links "${one.unlink[0]}" to "${one.unlink[1]}".`, nodeOf(one.unlink[0]));
      flow = { ...flow, links };
    } else if ("slot" in one) slots = one.to ? { ...slots, [one.slot]: one.to } : without(slots, (_value, key) => key === one.slot);
    else {
      const { name, perDay, log: keeps } = one.channel, { perDay: old, ...rest } = flow, limit = perDay === undefined ? old : perDay ?? undefined;
      flow = { ...rest, ...(name === undefined ? {} : { name }), ...(limit === undefined ? {} : { perDay: limit }) };
      log = keeps ?? log;
    }
  }
  const checked = validateFlow(flow);
  if (!checked.ok) problems.push(...checked.problems);
  return problems.length ? { ok: false, problems } : { ok: true, flow, slots, log };
}
