// Which changes to a connected channel a person must confirm (Q514). Security: the server decides this from the two
// revisions and each entry's own classification. A model has no say, and an option nobody classified asks.
import { isDeepStrictEqual } from "node:util";

import { type ApprovalCase, type ApprovalLine, type FlowDocument, waysOut } from "../../shared/event-channel.ts";
import type { ChannelContent, SlotFilling } from "../../shared/event-channel-edits.ts";
import type { ApprovalHit, ChangeUse, ChannelEntry, ChannelLists, Options } from "./registry/contract.ts";
import { type FlowGraph, formOf, graphOf, type GraphNode, optionAt } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { DEFAULT_INSIDE_PER_SUBJECT } from "./registry/nodes/subject.ts";
import { findEntry, isRecord } from "./registry/schema.ts";
import { botSignals } from "./signals.ts";
import { loosenedLimits } from "./subject-limit.ts";

export const DEFAULT_PER_DAY = 500;

export interface ChannelRevision extends ChannelContent {
  /** It has an address with a secret, or its polling runs. A pause does not end it, or pausing first would skip the card. */
  connected: boolean;
}

export type ChannelChange = { to: ChannelRevision } | { delete: "channel" | "history" };

const insideOf = (node: Options): number => (node.internalPerDay as number | undefined) ?? DEFAULT_INSIDE_PER_SUBJECT;
/** How many events from inside a subject took at that step, or, for a step that was not there, at the strictest one. */
export function insideLimit(flow: FlowDocument, id: string): number | null {
  const steps = flow.nodes.filter(({ type }) => type === "subject"), same = steps.find((one) => one.id === id);
  return same ? insideOf(same) : steps.length ? Math.min(...steps.map(insideOf)) : null;
}

/** The nodes that lead to one of these, themselves included. */
function leadingTo(graph: FlowGraph, ends: (one: GraphNode) => boolean): Set<string> {
  const found = new Set([...graph.nodes].filter(([, one]) => ends(one)).map(([id]) => id));
  for (let size = -1; size !== found.size; ) {
    size = found.size;
    for (const { from, to } of graph.edges) if (found.has(to)) found.add(from);
  }
  return found;
}

export function wakesFrom(graph: FlowGraph, id: string): Set<string> {
  const seen = new Set([id]);
  for (const at of seen) for (const { from, to } of graph.edges) if (from === at) seen.add(to);
  return new Set([...seen].filter((one) => graph.nodes.get(one)?.entry.links.wakes));
}

function hitsOf(owner: ChannelEntry, option: string, before: unknown, after: unknown, use: ChangeUse): readonly ApprovalHit[] {
  if (isDeepStrictEqual(before, after)) return [];
  const approval = owner.approval?.[option];
  if (approval === undefined) return [{ case: "loosen" }];
  if (approval === "free") return [];
  if (approval === "guard") return use.guards ? [{ case: "loosen" }] : [];
  return typeof approval === "string" ? [{ case: approval }] : approval(before, after, use);
}

interface Compared { before: FlowGraph; after: FlowGraph; guards: ReadonlySet<string>; silences: ReadonlySet<string>; lists: ChannelLists }

function useIn({ before, after, guards, silences, lists }: Compared, id: string): ChangeUse {
  const guardedPorts = (from: string) => new Set(before.edges.filter((edge) => edge.from === from && guards.has(edge.to)).map(({ port }) => port));
  const reads = (graph: FlowGraph) => [...graph.nodes.values()].flatMap(({ node, entry }) => (entry.reads?.(node) ?? []).map((read) => ({ ...read, node: node.id })));
  const use: ChangeUse = {
    lists, guards: guards.has(id), silences: silences.has(id), guardedPorts: guardedPorts(id),
    types: before.types ? before.types.filter((type) => !after.types || after.types.includes(type)) : [null],
    inside: before.inside.filter((type) => after.inside.includes(type)),
    readingOf: (name) => [...new Set(reads(before).filter((read) => read.name === name).flatMap((read): ApprovalCase[] => {
      if (read.for === "destination") return ["destination"];
      if (read.for === "notice") return [];
      return (read.port === undefined ? guards.has(read.node) : guardedPorts(read.node).has(read.port)) ? ["loosen"] : [];
    }))],
    noticed: (name) => reads(after).some((read) => read.for === "notice" && read.name === name),
    sensitive: (name) => { const field = after.fields[name]; return Boolean(field && (field.personal || !findEntry(lists, "kinds", field.kind)?.keepable)); },
    nested(list, one, other, guarded) {
      const options = [one, other].filter(isRecord), key = ["type", "is", "mode", "kind"].find((name) => typeof options[0]?.[name] === "string");
      const entry = key && findEntry(lists, list, options[0]![key]);
      if (!entry || options.length < 2) return ["loosen"];
      const own: ChangeUse = { ...use, guards: guarded };
      return [...new Set(formOf(lists, entry, options[1]!).flatMap(({ field, owner }) => hitsOf(owner, field.name, optionAt(options[0]!, field.name), optionAt(options[1]!, field.name), own).map((hit) => hit.case)))];
    },
  };
  return use;
}

function nodeLines(compared: Compared, { node, entry }: GraphNode): ApprovalLine[] {
  const old = compared.before.nodes.get(node.id), before: Options = old?.node.type === node.type ? old.node : {}, use = useIn(compared, node.id);
  const lines = formOf(compared.lists, entry, node).flatMap(({ field, owner }) =>
    hitsOf(owner, field.name, optionAt(before, field.name), optionAt(node, field.name), use).map((hit): ApprovalLine => ({ case: hit.case, node: node.id, option: field.name, ...(hit.name === undefined ? {} : { name: hit.name }) })));
  if (before === old?.node) return lines;
  const rest = lines.filter((line) => line.case !== "destination");
  return rest.length === lines.length ? rest : [{ case: "destination", node: node.id }, ...rest];
}

/** Ways out that no longer lead where they did: to silencing or closing, or to the wakes that were approved. */
function linkLines({ before, after, guards }: Compared): ApprovalLine[] {
  return before.edges.flatMap(({ from, port, to }): ApprovalLine[] => {
    const old = before.nodes.get(from)!, now = after.nodes.get(from), guarded = guards.has(to), name = port ? { name: port } : {};
    if (now?.node.type !== old.node.type) return guarded ? [{ case: "loosen", node: from, ...name }] : [];
    // A port that is gone is its node's to judge.
    if (port && !waysOut(now.entry.links.ways, now.node)?.includes(port)) return [];
    const target = after.edges.find((edge) => edge.from === from && edge.port === port)?.to;
    if (target === to) return [];
    const wakes = wakesFrom(before, to), moved = target !== undefined && wakes.size > 0 && [...wakesFrom(after, target)].some((wake) => !wakes.has(wake));
    return [...(guarded ? [{ case: "loosen", node: from, ...name } as const] : []), ...(moved ? [{ case: "destination", node: from, ...name } as const] : [])];
  });
}

/** One line for each step that now sets a looser limit, or for the `wake` node that lost it. */
function limitLines(before: ChannelRevision, after: ChannelRevision): ApprovalLine[] {
  const lines = loosenedLimits(before.flow, after.flow).map(({ wake, before: was, after: now }): ApprovalLine =>
    (now.open && !was.open ? { case: "loosen", node: wake } : { case: "loosen", node: now.by!, option: "perDay" }));
  return lines.filter((line, at) => lines.findIndex((one) => isDeepStrictEqual(one, line)) === at);
}

/** Judged here and not by the step alone: one that takes the place of another brings no higher limit than was approved. */
function insideLines(before: ChannelRevision, after: ChannelRevision): ApprovalLine[] {
  return after.flow.nodes.filter((node) => node.type === "subject" && insideOf(node) > (insideLimit(before.flow, node.id) ?? DEFAULT_INSIDE_PER_SUBJECT))
    .map(({ id }) => ({ case: "loosen", node: id, option: "internalPerDay" }));
}

/** The text a bot may now send, with a new type, to who is woken: someone else's words, whoever writes them. */
function textLines({ before, after, lists }: Compared, flow: FlowDocument, said: readonly ApprovalLine[]): ApprovalLine[] {
  const noticed = new Set([...after.nodes.values()].flatMap(({ node, entry }) => (entry.reads?.(node) ?? []).filter((read) => read.for === "notice").map(({ name }) => name)));
  const texts = new Set(botSignals(flow, lists).filter(({ type }) => !before.inside.includes(type)).flatMap(({ fields }) => fields.flatMap(({ field, max }) => (max !== undefined && noticed.has(field) ? [field] : []))));
  return [...texts].filter((name) => !said.some((line) => line.case === "personal" && line.name === name)).map((field) => ({ case: "personal", node: after.start.node.id, option: "fields", name: field }));
}

const filling = (one: SlotFilling | undefined): unknown => (one && "bots" in one ? { bots: [...one.bots].sort() } : one);

export function approvalCases(before: ChannelRevision, change: ChannelChange, lists: ChannelLists = channelLists): ApprovalLine[] {
  if ("delete" in change) return before.connected ? [{ case: "delete", name: change.delete }] : [];
  const after = change.to;
  if (!before.connected && !after.connected) return [];
  const now = graphOf(after.flow, lists);
  if (!before.connected) {
    const nothing: FlowGraph = { ...now, nodes: new Map(), edges: [] };
    const compared: Compared = { before: nothing, after: now, guards: new Set(), silences: new Set(), lists };
    return [{ case: "connect" }, ...[...now.nodes.values()].flatMap((one) => nodeLines(compared, one)).filter((line) => line.case === "personal")];
  }
  const old = graphOf(before.flow, lists);
  const compared: Compared = {
    before: old, after: now, lists,
    guards: leadingTo(old, ({ node, entry }) => Boolean(entry.links.protects?.(node))),
    silences: leadingTo(old, ({ node, entry }) => entry.links.protects?.(node) === "silenced"),
  };
  const own = [...now.nodes.values()].flatMap((one) => nodeLines(compared, one)).filter(({ option }) => option !== "internalPerDay");
  return [
    ...own,
    ...textLines(compared, after.flow, own),
    ...insideLines(before, after),
    ...linkLines(compared),
    ...limitLines(before, after),
    ...Object.keys(after.slots).filter((slot) => !isDeepStrictEqual(filling(before.slots[slot]), filling(after.slots[slot]))).map((slot): ApprovalLine => ({ case: "destination", name: slot })),
    // Whose channel it is says who sees it: a yes, as for moving a destination.
    ...((before.unit ?? null) === (after.unit ?? null) ? [] : [{ case: "destination", option: "unit" } as const]),
    ...((after.flow.perDay ?? DEFAULT_PER_DAY) > (before.flow.perDay ?? DEFAULT_PER_DAY) ? [{ case: "loosen", option: "perDay" } as const] : []),
    ...(before.log && !after.log ? [{ case: "loosen", option: "log" } as const] : []),
  ];
}
