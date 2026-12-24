// A checked flow as the engine and the comparison walk it: its nodes with their entries, and what follows each.
import { z } from "zod";

import type { FlowDocument, FlowNode, FormField } from "../../../shared/event-channel.ts";
import type { ChannelEntry, ChannelLists, NamedField, NodeEntry, Options } from "./contract.ts";
import { entryIssues, findEntry, isRecord, watchLists } from "./schema.ts";

export interface GraphNode { node: FlowNode; entry: NodeEntry }
export interface GraphEdge { from: string; port: string; to: string }

export interface FlowGraph {
  start: GraphNode;
  nodes: ReadonlyMap<string, GraphNode>;
  edges: readonly GraphEdge[];
  fields: Readonly<Record<string, NamedField>>;
  types: readonly string[] | null;
  /** The types it takes from inside. */
  inside: readonly string[];
  /** The entries the flow names, each with the options at every place that names it. */
  uses: ReadonlyMap<ChannelEntry, readonly Options[]>;
  next(from: string, port?: string): GraphNode | undefined;
}

const graphs = new WeakMap<ChannelLists, WeakMap<FlowDocument, FlowGraph>>();

/** Kept for as long as the document is, since most of an event's cost was building this: a checked flow is never edited in
 * place, and a new revision is a new document. */
export function graphOf(flow: FlowDocument, lists: ChannelLists): FlowGraph {
  let known = graphs.get(lists);
  if (!known) graphs.set(lists, known = new WeakMap());
  let graph = known.get(flow);
  if (!graph) known.set(flow, graph = buildGraph(flow, lists));
  return graph;
}

function buildGraph(flow: FlowDocument, lists: ChannelLists): FlowGraph {
  const { lists: watched, seen } = watchLists(lists);
  for (const node of flow.nodes) entryIssues(watched, "nodes", "type", node, { id: z.unknown() });
  const nodes = new Map(flow.nodes.map((node): [string, GraphNode] => [node.id, { node, entry: findEntry(lists, "nodes", node.type)! }]));
  const edges = flow.links.map(([from, to]): GraphEdge => { const [id, port = ""] = from.split("."); return { from: id!, port, to }; });
  const ways = new Map(edges.map(({ from, port, to }) => [`${from}.${port}`, nodes.get(to)]));
  const start = [...nodes.values()].find(({ entry }) => entry.links.start)!, { fields, types, inside } = start.entry.links.start!, option = inside?.(start.node);
  return { start, nodes, edges, fields: fields(start.node), types: types(start.node), inside: option ? Object.keys(optionAt(start.node, option) as object) : [], uses: seen, next: (from, port = "") => ways.get(`${from}.${port}`) };
}

export const optionAt = (options: Options, name: string): unknown => name.split(".").reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), options);

/** An entry's options and those of the entry its variant picks, each with the entry that declares it. */
export function formOf(lists: ChannelLists, entry: ChannelEntry, options: Options): { field: FormField; owner: ChannelEntry }[] {
  const next = entry.variant && findEntry(lists, entry.variant.list, options[entry.variant.key]);
  return [...entry.form.map((field) => ({ field, owner: entry })), ...(next ? formOf(lists, next, options) : [])];
}
