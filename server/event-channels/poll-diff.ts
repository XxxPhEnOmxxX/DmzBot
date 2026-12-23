// What a poll read, as its flow compares it. An item the flow never sees changed makes no event, whatever else it says.
import type { FlowDocument, FlowNode } from "../../shared/event-channel.ts";
import { PollFailed } from "./poll-run.ts";
import type { NamedField } from "./registry/contract.ts";
import { graphOf } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { isoDate } from "./registry/kinds.ts";
import { rawAt, readEvent } from "./source-fields.ts";

export const MAX_POLL_ITEMS = 500;
const MAX_CURSOR = 1_000;

export interface PolledItem {
  /** What tells it from the others of the list, and what `compare` is now. The store keeps both as keyed references. */
  key: string;
  compared: string;
  item: unknown;
}

export interface Polled { items: PolledItem[]; cursor: string | number | null }

interface PollOptions { items: string; cursor?: string; compare: string[]; key?: string[]; [option: string]: unknown }

const noHeader = () => undefined;

/** The fields that tell items apart; null: the event's id does. */
function keyFields(flow: FlowDocument, poll: PollOptions): readonly string[] | null {
  if (poll.key) return poll.key;
  for (const { node, entry } of graphOf(flow, channelLists).nodes.values()) if (entry.subjectKey) return entry.subjectKey(node);
  return null;
}

/** Written like this, dates sort as text. */
const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

function newer(one: string | number, than: string | number): boolean {
  if (one === than) return false;
  if (typeof one === "number" || typeof than === "number") return one > than;
  if (one.length === than.length && PLAIN_DATE.test(one) && PLAIN_DATE.test(than)) return one > than;
  const [date, last] = [isoDate(one), isoDate(than)];
  if (date !== null && last !== null) return date > last;
  return /^\d+$/.test(one) && /^\d+$/.test(than) ? BigInt(one) > BigInt(than) : one > than;
}

function cursorOf(items: readonly unknown[], path: string, last: string | number | null): string | number | null {
  let found: string | number | null = null;
  for (const item of items) {
    const raw = rawAt({ body: item, header: noHeader }, path);
    if (raw === null) continue;
    if ((typeof raw !== "string" && typeof raw !== "number") || raw === "" || String(raw).length > MAX_CURSOR || (found !== null && typeof found !== typeof raw)) throw new PollFailed("cursor");
    if (found === null || newer(raw, found)) found = raw;
  }
  if (found === null) return last;
  return last !== null && typeof last === typeof found && !newer(found, last) ? last : found;
}

/** The items of an answer as the flow compares them. Throws PollFailed. */
export function readPoll(flow: FlowDocument, answer: unknown, last: string | number | null): Polled {
  const source: FlowNode = graphOf(flow, channelLists).start.node, poll = source.poll as PollOptions, by = keyFields(flow, poll);
  const list = rawAt({ body: answer, header: noHeader }, poll.items);
  if (!Array.isArray(list)) throw new PollFailed("no-items");
  if (list.length > MAX_POLL_ITEMS) throw new PollFailed("too-many-items");
  const seen = new Set<string>(), used = new Set([...by ?? [], ...poll.compare]);
  const items = list.flatMap((item): PolledItem[] => {
    const event = readEvent(source, { body: item, header: noHeader }, channelLists, used);
    if (event.is === "other-type") return [];
    if (event.is === "unexpected") throw new PollFailed("no-key");
    const key = by === null ? event.id : JSON.stringify(by.map((name) => {
      const reading = event.fields[name];
      if (reading?.is !== "value") throw new PollFailed("no-key");
      return reading.value;
    }));
    if (seen.has(key)) throw new PollFailed("same-key");
    seen.add(key);
    return [{ key, compared: JSON.stringify(poll.compare.map((name) => event.fields[name])), item }];
  });
  return { items, cursor: poll.cursor === undefined ? null : cursorOf(list, poll.cursor, last) };
}

/** Changes whenever what was kept of the last reading can no longer be compared with a new one. */
export function pollBasis(flow: FlowDocument): string {
  const source = graphOf(flow, channelLists).start.node, { everyMinutes: _pace, ...poll } = source.poll as PollOptions, by = keyFields(flow, poll as PollOptions);
  const event = source.event as { type?: string; types?: string[]; id: unknown }, fields = source.fields as Record<string, NamedField>;
  const used = [...new Set([...by ?? [], ...(poll as PollOptions).compare])];
  return JSON.stringify([poll, by ?? event.id, event.type, event.types, used.map((name) => [name, fields[name]])]);
}
