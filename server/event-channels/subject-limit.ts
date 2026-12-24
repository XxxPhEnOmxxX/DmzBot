// How many notices a day one subject may take to each bot: the limit that holds there, whichever step says it.
import type { FlowDocument, FlowNode } from "../../shared/event-channel.ts";
import { DEFAULT_INSIDE_PER_SUBJECT, DEFAULT_PER_SUBJECT } from "./registry/nodes/subject.ts";

export interface SubjectLimit {
  perDay: number;
  /** The step that sets it; null when no subject leads to that `wake` node. */
  by: string | null;
  /** Some way gets there without following a subject, and so without this limit. */
  open: boolean;
}

/** The strictest of the subject nodes that lead to that `wake` node. */
export function subjectLimit(flow: FlowDocument, wake: string): SubjectLimit {
  const types = new Map(flow.nodes.map(({ id, type }) => [id, type]));
  const leading = (stop: boolean) => {
    const before = new Set([wake]);
    for (const id of before) if (!stop || types.get(id) !== "subject") for (const [from, to] of flow.links) if (to === id) before.add(from.split(".")[0]!);
    return before;
  };
  const all = leading(false), limit: SubjectLimit = { perDay: Infinity, by: null, open: [...leading(true)].some((id) => types.get(id) === "source") };
  for (const { id, type, perDay } of flow.nodes) {
    const own = (perDay ?? DEFAULT_PER_SUBJECT) as number;
    if (type === "subject" && all.has(id) && own < limit.perDay) Object.assign(limit, { perDay: own, by: id });
  }
  return limit.by === null ? { ...limit, perDay: DEFAULT_PER_SUBJECT } : limit;
}

/** How many events from inside a day a subject that entered at this step takes. */
export const insideLimit = (flow: FlowDocument, subject: string | null): number =>
  (flow.nodes.find(({ id }) => id === subject)?.internalPerDay ?? DEFAULT_INSIDE_PER_SUBJECT) as number;

const wakesOf = (flow: FlowDocument) => flow.nodes.filter(({ type }) => type === "wake");
const slotsOf = (node: FlowNode) => (node.to as { slot: string }[]).map(({ slot }) => slot);

export interface LoosenedLimit { wake: string; before: SubjectLimit; after: SubjectLimit }

/** The bots a change lets a subject reach more often than before. A `wake` node is compared with itself, and a new one
 * with the strictest that reached any of its slots. */
export function loosenedLimits(before: FlowDocument, after: FlowDocument): LoosenedLimit[] {
  const old = wakesOf(before);
  return wakesOf(after).flatMap((wake): LoosenedLimit[] => {
    const same = old.filter(({ id }) => id === wake.id), slots = slotsOf(wake);
    const was = (same.length ? same : old.filter((one) => slotsOf(one).some((slot) => slots.includes(slot)))).map(({ id }) => subjectLimit(before, id));
    if (!was.length) return [];
    const strictest = was.reduce((one, other) => (other.perDay < one.perDay ? other : one)), known = { ...strictest, open: was.every(({ open }) => open) }, now = subjectLimit(after, wake.id);
    return (now.open && !known.open) || (now.by !== null && known.by !== null && now.perDay > known.perDay) ? [{ wake: wake.id, before: known, after: now }] : [];
  });
}
