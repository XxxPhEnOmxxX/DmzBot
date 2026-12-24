import type { FlowDocument } from "../../shared/event-channel.ts";
import type { ChannelTestInput } from "../../shared/event-channel-view.ts";
import { decide, type Effect, type Step, type SubjectState } from "./engine.ts";
import { type NoticeField, noticeFields } from "./notice-fields.ts";
import type { ChannelLists } from "./registry/contract.ts";
import { graphOf } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { pathFor } from "./registry/reading.ts";
import { findEntry } from "./registry/schema.ts";
import type { Sample, SampleType } from "./sample.ts";
import type { FieldReading } from "./source-fields.ts";

export interface TestedEvent {
  type: string | null;
  /** Each field of the flow: where it was looked for in this type, and what came of it. */
  fields: { name: string; path: string | null; reading: FieldReading }[];
  steps: readonly Step[];
  effect: Effect;
  subject: { key: string; before: SubjectState["status"] | null; after: SubjectState["status"]; fresh: boolean } | null;
  /** What the bot would be told, when it would be woken. */
  notice: { slot: string; waitMs: number; fields: NoticeField[]; bytes: number } | null;
}

/** `types` is null when the sample has no such field. */
export interface SampledField { name: string; path: string | null; types: SampleType[] | null; present: number; of: number }

export type Tested = { read: true; events: TestedEvent[]; omitted: number } | { read: false };

const RELATIVE = /^@body\./;

interface Source { body: unknown; header(name: string): string | undefined }

/** Runs events through a flow in order, each seeing what the ones before did to its subject. It has no store and no
 * runner, so it writes nothing, opens no conversation and calls no engine. The values it answers with are the ones the
 * caller gave it in this same call. */
function through(flow: FlowDocument, sources: readonly (Source | null)[], { now, lists = channelLists }: { now: number; lists?: ChannelLists }): Tested[] {
  const graph = graphOf(flow, lists), subjects = new Map<string, SubjectState>();
  return sources.map((source): Tested => {
    if (!source) return { read: false };
    const { outcomes, omitted } = decide(flow, source, { now, subject: (key) => subjects.get(key) ?? null }, lists);
    const events = outcomes.map(({ event, subject, effect, steps }): TestedEvent => {
      if (subject) subjects.set(subject.key, subject.after);
      const fields = event && effect.is === "wake" ? noticeFields(effect.fields, graph.fields, event.fields) : null;
      return {
        type: event?.type ?? null, effect, steps,
        fields: event ? Object.entries(event.fields).map(([name, reading]) => ({ name, path: pathFor(graph.fields[name]!.path, event.type) ?? null, reading })) : [],
        subject: subject && { key: subject.key, before: subject.before?.status ?? null, after: subject.after.status, fresh: subject.fresh },
        notice: fields && effect.is === "wake" ? { slot: effect.slot, waitMs: effect.waitMs, fields, bytes: Buffer.byteLength(JSON.stringify(fields)) } : null,
      };
    });
    return { read: true, events, omitted };
  });
}

/** Requests as an address would get them. */
export function simulate(flow: FlowDocument, requests: readonly ChannelTestInput[], { now, lists = channelLists }: { now: number; lists?: ChannelLists }): Tested[] {
  const { parse } = findEntry(lists, "body", (graphOf(flow, lists).start.node.body as string | undefined) ?? "json")!;
  return through(flow, requests.map((one) => {
    if ("inside" in one) return null;
    const { body, headers = {} } = one;
    const parsed = parse(body), named = new Map(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
    return parsed && { body: parsed.value, header: (name) => named.get(name.toLowerCase()) };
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
    const whole = list === null || path.startsWith("@"), place = JSON.stringify(whole ? undefined : [list]);
    const found = sample.fields.find((one) => one.path === path.replace(RELATIVE, "") && JSON.stringify(one.in) === place);
    return { name, path, types: found?.types ?? null, present: found?.present ?? 0, of: found?.of ?? sample.events };
  });
}
