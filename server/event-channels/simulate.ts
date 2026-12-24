import type { FlowDocument } from "../../shared/event-channel.ts";
import type { ChannelTestInput } from "../../shared/event-channel-view.ts";
import { botEvent, insideNotice, serverEvent } from "./emit.ts";
import { decide, decideInside, type Effect, type InsideEvent, type Outcome, type Step, type SubjectState } from "./engine.ts";
import { type NoticeField, noticeFields } from "./notice-fields.ts";
import type { ChannelLists } from "./registry/contract.ts";
import { graphOf } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { insidePath, pathFor, TYPE_PLACE } from "./registry/reading.ts";
import { findEntry } from "./registry/schema.ts";
import type { Sample, SampleType } from "./sample.ts";
import type { SignalRefusal } from "./signal-contract.ts";
import { declaredSignals } from "./signals.ts";
import type { FieldReading } from "./source-fields.ts";
import { keeps, type SubjectOwner } from "./subjects.ts";

export interface TestedEvent {
  type: string | null;
  /** Each field of the flow: where it was looked for in this type, and what came of it. */
  fields: { name: string; path: string | null; reading: FieldReading }[];
  steps: readonly Step[];
  /** One from inside may also be refused, for its subject or for not being declared. */
  effect: Effect | { is: "ignored"; why: SignalRefusal };
  subject: { key: string; before: SubjectState["status"] | null; after: SubjectState["status"]; fresh: boolean } | null;
  /** What the bot would be told, when it would be woken. */
  notice: { slot: string; waitMs: number; fields: NoticeField[]; bytes: number } | null;
}

/** `types` is null when the sample has no such field. */
export interface SampledField { name: string; path: string | null; types: SampleType[] | null; present: number; of: number }

export type Tested = { read: true; events: TestedEvent[]; omitted: number } | { read: false };

const RELATIVE = /^@body\./;

interface Source { body: unknown; header(name: string): string | undefined }
type Inside = Extract<ChannelTestInput, { inside: string }>;
/** A subject as the events before left it. `slot`: whom they woke last, whose bot the next event from inside is from; `ruled`: where the rules sent it last; `owner`: whom an event from inside gave it to, and where they sent it by then. */
interface Followed { state: SubjectState; node: string; slot: string | null; ruled: string | null; owner: SubjectOwner | null }

/** Runs events through a flow in order, each seeing what the ones before did to its subject; one from inside is about the
 * subject of the one before it. It has no store and no runner, so it writes nothing, opens no conversation and calls no
 * engine. The values it answers with are the ones the caller gave it in this same call. */
function through(flow: FlowDocument, sources: readonly (Source | Inside | null)[], { now, lists = channelLists }: { now: number; lists?: ChannelLists }): Tested[] {
  const graph = graphOf(flow, lists), subjects = new Map<string, Followed>();
  let current: string | null = null;

  function tell({ event, subject, effect: said, steps }: Outcome, inside: InsideEvent | null): TestedEvent {
    const known = subject ? subjects.get(subject.key) : undefined, last = known?.state.last;
    let { slot, ruled, owner } = known && !subject!.fresh ? known : { slot: null, ruled: null, owner: null }, effect = said;
    if (effect.is === "wake") {
      if (!inside && owner && !keeps(owner, effect.slot)) owner = null;
      if (!inside) ruled = effect.slot;
      if (!inside && owner && owner.slot !== effect.slot) effect = { ...effect, node: owner.node, slot: owner.slot };
      if (inside && (effect.slot !== slot || (owner && owner.slot !== effect.slot))) owner = { node: effect.node, slot: effect.slot, ruled };
      slot = effect.slot;
    }
    if (subject) {
      if (subject.after.status === "closed") slot = ruled = owner = null;
      subjects.set(subject.key, { state: subject.after, node: subject.node, slot, ruled, owner });
    }
    // What could not be read, or stopped before its subject, is about none.
    current = subject?.key ?? (inside ? current : null);
    const fields = event && effect.is === "wake" ? (inside ? insideNotice(flow, effect.fields, inside, last, lists) : noticeFields(effect.fields, graph.fields, event.fields)) : null;
    const place = inside ? insidePath : pathFor;
    return {
      type: event?.type ?? null, effect, steps,
      fields: event ? Object.entries(event.fields).map(([name, reading]) => ({ name, path: place(graph.fields[name]!.path, event.type!) ?? null, reading })) : [],
      subject: subject && { key: subject.key, before: subject.before?.status ?? null, after: subject.after.status, fresh: subject.fresh },
      notice: fields && effect.is === "wake" ? { slot: effect.slot, waitMs: effect.waitMs, fields, bytes: Buffer.byteLength(JSON.stringify(fields)) } : null,
    };
  }

  function enter({ inside: type, fields = {} }: Inside, index: number): TestedEvent {
    const refused = (effect: TestedEvent["effect"]): TestedEvent => ({ type, effect, steps: [], fields: [], subject: null, notice: null });
    const declared = declaredSignals(graph.start.node, lists).find((one) => one.type === type), about = current === null ? undefined : subjects.get(current);
    if (!declared) return refused({ is: "ignored", why: "not-declared" });
    if (!about) return refused({ is: "ignored", why: "no-subject" });
    if (about.state.status === "closed") return refused({ is: "ignored", why: "closed" });
    const id = String(index), event = declared.entry.by === "bot" ? botEvent(flow, type, fields, id, now, lists) : serverEvent(flow, type, about.state.last, id, now, lists);
    if ("refused" in event) return refused(event.field === undefined ? { is: "ignored", why: event.refused } : { is: "unexpected", what: event.field });
    return tell(decideInside(flow, event, { node: about.node, key: current!, state: about.state }, now, lists), event);
  }

  return sources.map((source, index): Tested => {
    if (!source) return { read: false };
    if ("inside" in source) return { read: true, events: [enter(source, index)], omitted: 0 };
    const { outcomes, omitted } = decide(flow, source, { now, subject: (key) => subjects.get(key)?.state ?? null }, lists);
    return { read: true, events: outcomes.map((outcome) => tell(outcome, null)), omitted };
  });
}

/** Requests as an address would get them, and events from inside among them. */
export function simulate(flow: FlowDocument, requests: readonly ChannelTestInput[], { now, lists = channelLists }: { now: number; lists?: ChannelLists }): Tested[] {
  const { parse } = findEntry(lists, "body", (graphOf(flow, lists).start.node.body as string | undefined) ?? "json")!;
  return through(flow, requests.map((one) => {
    if ("inside" in one) return one;
    const { body, headers = {} } = one;
    const parsed = parse(body), named = new Map(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
    return parsed && { body: parsed.value, header: (name: string) => named.get(name.toLowerCase()) };
  }), { now, lists });
}

/** Items as a poll reads them. */
export const simulateItems = (flow: FlowDocument, items: readonly unknown[], { now }: { now: number }): Tested[] =>
  through(flow, items.map((item) => ({ body: item, header: () => undefined })), { now });

/** A flow's fields against what was collected, which has no value to run: where each is, and as what it came. */
export function checkSample(flow: FlowDocument, type: string | null, sample: Sample, lists: ChannelLists = channelLists): SampledField[] {
  const graph = graphOf(flow, lists), first = graph.next(graph.start.node.id);
  const list = first?.entry.itemsAt?.(first.node).replace(RELATIVE, "") ?? null;
  return Object.entries(graph.fields).map(([name, field]) => {
    const path = pathFor(field.path, type) ?? null;
    if (path === null) return { name, path, types: null, present: 0, of: 0 };
    if (path === TYPE_PLACE && type !== null) return { name, path, types: ["text"], present: sample.events, of: sample.events };
    const whole = list === null || path.startsWith("@"), place = JSON.stringify(whole ? undefined : [list]);
    const found = sample.fields.find((one) => one.path === path.replace(RELATIVE, "") && JSON.stringify(one.in) === place);
    return { name, path, types: found?.types ?? null, present: found?.present ?? 0, of: found?.of ?? sample.events };
  });
}
