// The events a flow takes from inside DmzBot, as its source declares them: what a bot may return, and what the server
// itself makes. One entry of the registry for each origin.
import type { FlowDocument, FlowNode } from "../../shared/event-channel.ts";
import { defuse } from "../records-block.ts";
import type { ChannelLists, NamedField, Options, SignalEntry } from "./registry/contract.ts";
import { graphOf } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { insidePath } from "./registry/reading.ts";
import { findEntry } from "./registry/schema.ts";

/** Of the one text a bot may send with an event. */
export const MAX_SIGNAL_TEXT = 500;
/** Of what the first notice of a conversation says of them (`signalNotice`). */
export const MAX_SIGNAL_NOTICE_BYTES = 2_000;

export interface DeclaredSignal { type: string; entry: SignalEntry; options: Options }

export function declaredSignals(source: FlowNode, lists: ChannelLists = channelLists): DeclaredSignal[] {
  return Object.entries((source.internal ?? {}) as Record<string, Options>).map(([type, options]) => ({ type, options, entry: findEntry(lists, "signals", options.kind)! }));
}

/** One value a bot gives. `at`: the name it sends it by; `field`: the flow's own; `max`: letters of a text. */
export interface BotSignalField { at: string; field: string; kind: string; optional: boolean; values?: readonly string[]; max?: number }
export interface BotSignalType { type: string; fields: BotSignalField[] }

const known = new WeakMap<FlowDocument, BotSignalType[]>();

/** What the bot this flow wakes may return. Empty: it gets no tool for it, and is told nothing. */
export function botSignals(flow: FlowDocument, lists: ChannelLists = channelLists): BotSignalType[] {
  const kept = lists === channelLists ? known.get(flow) : undefined;
  if (kept) return kept;
  const { start, fields } = graphOf(flow, lists);
  const found = declaredSignals(start.node, lists).filter(({ entry }) => entry.by === "bot").map(({ type }): BotSignalType => ({
    type, fields: Object.entries(fields).flatMap(([name, field]) => fieldOf(name, field, type, lists)),
  }));
  if (lists === channelLists) known.set(flow, found);
  return found;
}

function fieldOf(name: string, field: NamedField, type: string, lists: ChannelLists): BotSignalField[] {
  const at = insidePath(field.path, type), kind = findEntry(lists, "kinds", field.kind);
  if (at === undefined || at.startsWith("@") || !kind) return [];
  const values = kind.constants?.(field)?.map(String);
  return [{ at, field: name, kind: field.kind, optional: field.optional === true, ...(values ? { values } : {}), ...(kind.keepable ? {} : { max: MAX_SIGNAL_TEXT }) }];
}

const valueText = (value: string): string => (/^[\w.:-]+$/.test(value) ? value : JSON.stringify(defuse(value)));
const signalField = ({ at, kind, values, max, optional }: BotSignalField): string =>
  `${at} (${[values ? `one of: ${values.map(valueText).join(", ")}` : kind, ...(max === undefined ? [] : [`up to ${max} characters`]), ...(optional ? ["optional"] : [])].join(", ")})`;
/** What the first notice of a conversation says of them, with the channel's instructions. */
export const signalNotice = (signals: readonly BotSignalType[]): string => ["Events you may return to this channel with channel_event, about this subject only:",
  ...signals.map(({ type, fields }) => `- ${type}: ${fields.map(signalField).join(", ") || "no fields"}`)].join("\n");

/** The type this flow gives to what the server makes, by the registry's name; null when it does not take it. */
export function serverSignal(flow: FlowDocument, entry: string, lists: ChannelLists = channelLists): Pick<DeclaredSignal, "type" | "options"> | null {
  const found = declaredSignals(graphOf(flow, lists).start.node, lists).find((one) => one.entry.name === entry && one.entry.by === "server");
  return found ? { type: found.type, options: found.options } : null;
}
