// What a flow does with a request, and the way there. Pure: the test mode and a live channel run the same code. It names
// no type; silence, late events and the state of a subject are the core's, so no flow can leave them out.
import type { FlowDocument, FlowScalar } from "../../shared/event-channel.ts";
import type { ChannelLists, EventView, RuleCheck } from "./registry/contract.ts";
import { type FlowGraph, graphOf, type GraphNode } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { type Delivery, type FieldReading, readEvent } from "./source-fields.ts";

export const MAX_ITEMS = 100;
/** For each entry that remembers something of a subject. */
export const MAX_MEMORY_BYTES = 8 * 1024;

export interface SubjectState {
  status: "open" | "silenced" | "closed";
  /** The newest `order` applied. */
  order: FlowScalar | null;
  /** By entry name. */
  memory: Record<string, unknown>;
}

export type Effect =
  | { is: "wake"; node: string; slot: string; waitMs: number; fields: readonly string[] }
  | { is: "state"; node: string; set: "noted" | "silenced" | "open" | "closed" }
  | { is: "ignored"; why: "other-type" | "no-items" | "no-case" | "no-link" | "no-destination" | "silenced" | "late"; node?: string }
  | { is: "unexpected"; what: string; node?: string };

export interface Step { node: string; type: string; port?: string; checks?: readonly RuleCheck[] }

export interface Outcome {
  /** Null when the event itself could not be read or is of a type not taken. */
  event: { type: string | null; id: string; at: string | null; fields: Record<string, FieldReading> } | null;
  /** What to store of the subject; null when nothing of it changes. `fresh`: a new one opens, in a new conversation. */
  subject: { node: string; key: string; before: SubjectState | null; after: SubjectState; fresh: boolean } | null;
  effect: Effect;
  steps: readonly Step[];
}

export interface Known {
  now: number;
  /** The subject with this key as it is stored, or null. */
  subject(key: string): SubjectState | null;
}

/** `omitted`: the items past MAX_ITEMS, which did nothing. Whoever applies this must log how many and why. */
export interface Decision { outcomes: Outcome[]; omitted: number }

type Followed = { node: string; key: string; before: SubjectState | null; order: FlowScalar | null; memory: Record<string, unknown> };

const older = (one: FlowScalar | null, than: FlowScalar | null | undefined): boolean =>
  one !== null && than !== null && than !== undefined && typeof one === typeof than && one < than;

function remember(graph: FlowGraph, before: SubjectState | null, event: { fields: Record<string, FieldReading>; kept: readonly string[]; now: number }): Record<string, unknown> {
  const memory: Record<string, unknown> = {};
  for (const [{ name, memory: own }, uses] of graph.uses) {
    if (!own) continue;
    const last = before?.memory[name], next = own.update(last, { ...event, uses });
    const kept = Buffer.byteLength(JSON.stringify(next) ?? "") > MAX_MEMORY_BYTES ? last : next;
    if (kept !== undefined) memory[name] = kept;
  }
  return memory;
}

function statusAfter(effect: Effect, before: SubjectState | null): SubjectState["status"] {
  if (effect.is === "wake") return "open";
  if (effect.is === "state" && effect.set !== "noted") return effect.set;
  return before?.status ?? "open";
}

function follow(graph: FlowGraph, lists: ChannelLists, delivery: Delivery, known: Known, from: GraphNode | undefined, way: readonly Step[]): Outcome {
  const steps = [...way], read = readEvent(graph.start.node, delivery, lists);
  if (read.is === "other-type") return { event: null, subject: null, effect: { is: "ignored", why: "other-type" }, steps };
  if (read.is === "unexpected") return { event: null, subject: null, effect: { is: "unexpected", what: read.what }, steps };
  const { is: _event, ...event } = read;
  let subject: Followed | null = null, waitMs = 0;
  const view: EventView = {
    lists, now: known.now, reading: (name) => event.fields[name]!, field: (name) => graph.fields[name]!,
    memory: (entry) => ({ before: subject?.before?.memory[entry], after: subject?.memory[entry] }),
  };
  const walk = (): Effect => {
    let last = graph.start.node.id;
    for (let at = from; at; ) {
      const { node, entry } = at, { checks, ...move } = entry.run!(node, view);
      const port = move.move === "go" && move.port !== undefined ? { port: move.port } : {};
      steps.push({ node: node.id, type: node.type, ...port, ...(checks ? { checks } : {}) });
      last = node.id;
      switch (move.move) {
        case "no-case": return { is: "ignored", why: "no-case", node: node.id };
        case "no-destination": return { is: "ignored", why: "no-destination", node: node.id };
        case "unexpected": return { is: "unexpected", what: move.field, node: node.id };
        case "set": return { is: "state", node: node.id, set: move.set };
        case "wake": return subject?.before?.status === "silenced"
          ? { is: "ignored", why: "silenced", node: node.id }
          : { is: "wake", node: node.id, slot: move.slot, waitMs, fields: move.fields };
        case "follow": {
          const key = JSON.stringify(move.key), before = known.subject(key);
          if (older(move.order, before?.order)) return { is: "ignored", why: "late", node: node.id };
          subject = { node: node.id, key, before, order: move.order ?? before?.order ?? null, memory: remember(graph, before, { fields: event.fields, kept: move.keep, now: known.now }) };
          break;
        }
        case "pause": waitMs += move.ms; break;
        case "go": break;
      }
      at = graph.next(node.id, port.port);
    }
    return { is: "ignored", why: "no-link", node: last };
  };
  const effect = walk(), followed = subject as Followed | null;
  if (!followed || effect.is === "unexpected") return { event, subject: null, effect, steps };
  const { node, key, before, order, memory } = followed, after: SubjectState = { status: statusAfter(effect, before), order, memory };
  return { event, subject: { node, key, before, after, fresh: !before || (before.status === "closed" && after.status !== "closed") }, effect, steps };
}

export function decide(flow: FlowDocument, delivery: Delivery, known: Known, lists: ChannelLists = channelLists): Decision {
  const graph = graphOf(flow, lists), start = graph.start.node;
  const steps: Step[] = [{ node: start.id, type: start.type }];
  let at = graph.next(start.id), items: readonly unknown[] = [undefined];
  if (at?.entry.unpack) {
    const { node, entry } = at, found = entry.unpack!(node, delivery.body);
    steps.push({ node: node.id, type: node.type });
    if (!found?.length) {
      const effect: Effect = found ? { is: "ignored", why: "no-items", node: node.id } : { is: "unexpected", what: "items", node: node.id };
      return { outcomes: [{ event: null, subject: null, effect, steps }], omitted: 0 };
    }
    items = found;
    at = graph.next(node.id);
  }
  // Items of one body may be about the same subject, and each must see what the one before it did.
  const changed = new Map<string, SubjectState>();
  const outcomes = items.slice(0, MAX_ITEMS).map((item) => {
    const outcome = follow(graph, lists, { ...delivery, item }, { now: known.now, subject: (key) => changed.get(key) ?? known.subject(key) }, at, steps);
    if (outcome.subject) changed.set(outcome.subject.key, outcome.subject.after);
    return outcome;
  });
  return { outcomes, omitted: Math.max(0, items.length - MAX_ITEMS) };
}
