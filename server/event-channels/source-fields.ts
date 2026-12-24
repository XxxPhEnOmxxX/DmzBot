// An event as a flow's rules see it: its type, its id and its named fields, wherever that type keeps them.
import type { FlowNode } from "../../shared/event-channel.ts";
import type { ChannelLists, HeaderReader, NamedField } from "./registry/contract.ts";
import { channelLists } from "./registry/index.ts";
import { isoDate } from "./registry/kinds.ts";
import { valueAt } from "./registry/lookup.ts";
import { type FieldReading, pathFor, readValue, TYPE_PLACE, typeReading } from "./registry/reading.ts";

export type { FieldReading };
export interface Delivery { header: HeaderReader; body: unknown; /** The item of a split list the event is. */ item?: unknown }
export type EventReading =
  | { is: "event"; type: string | null; id: string; at: string | null; fields: Record<string, FieldReading>; /** Fields that may be missing and were, which read as null. */ absent?: readonly string[] }
  | { is: "other-type"; type: string }
  | { is: "unexpected"; what: "type" | "id" };

const HEADER = "@header.", BODY = "@body";

export function rawAt({ header, body, item }: Delivery, path: string): unknown {
  if (path.startsWith(HEADER)) return header(path.slice(HEADER.length));
  if (path === BODY) return body;
  if (path.startsWith(`${BODY}.`)) return valueAt(body, path.slice(BODY.length + 1));
  return valueAt(item === undefined ? body : item, path);
}

const plain = (raw: unknown): string | null => (typeof raw === "string" && raw ? raw : typeof raw === "number" ? String(raw) : null);

/** The event's type when it is one the flow takes; null for any other, which is never handed on. */
export function takenType(source: FlowNode, delivery: Delivery): string | null {
  const { type, types } = source.event as { type?: string; types?: string[] }, found = type === undefined ? null : plain(rawAt(delivery, type));
  return found !== null && types?.includes(found) ? found : null;
}

/** `only`: these fields and no time, for whoever compares many events and hands on few. */
export function readEvent(source: FlowNode, delivery: Delivery, lists: ChannelLists = channelLists, only?: ReadonlySet<string>): EventReading {
  const event = source.event as { type?: string; types?: string[]; id: string[] | Record<string, string[]>; at?: string };
  const type = event.type === undefined ? null : plain(rawAt(delivery, event.type));
  if (event.type !== undefined) {
    if (type === null) return { is: "unexpected", what: "type" };
    if (!event.types!.includes(type)) return { is: "other-type", type };
  }
  const idPaths = Array.isArray(event.id) ? event.id : (type !== null && Object.hasOwn(event.id, type) ? event.id[type] : event.id["*"]) ?? [];
  const parts = idPaths.map((path) => plain(rawAt(delivery, path)));
  if (!parts.length || parts.includes(null)) return { is: "unexpected", what: "id" };
  const absent: string[] = [], fields = Object.entries(source.fields as Record<string, NamedField>).filter(([name]) => !only || only.has(name)).map(([name, field]): [string, FieldReading] => {
    const path = pathFor(field.path, type);
    if (path === undefined) return [name, { is: "not-in-type" }];
    if (path === TYPE_PLACE) return [name, typeReading(lists, field, type)];
    const raw = rawAt(delivery, path);
    if (raw === undefined && field.optional) absent.push(name);
    return [name, raw === undefined ? { is: field.optional ? "null" : "missing" } : readValue(lists, field, raw)];
  });
  return {
    is: "event", type, id: parts.length === 1 ? parts[0]! : JSON.stringify(parts),
    at: event.at === undefined || only ? null : isoDate(rawAt(delivery, event.at)), fields: Object.fromEntries(fields), ...(absent.length ? { absent } : {}),
  };
}
