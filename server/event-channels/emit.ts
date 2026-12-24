// The one door for an event from inside DmzBot, whoever makes it (signal-contract.ts): what it may say, what the subject it
// is about still knows, and what came of it. The flow's rules and the store do the rest, as for any other event.
import type { FlowDocument, FlowScalar } from "../../shared/event-channel.ts";
import type { batchRows, RunFinish } from "./batches.ts";
import type { Channel } from "./channels.ts";
import type { SubjectConversations } from "./conversations.ts";
import { decideInside, type InsideEvent, keeps, type Outcome, type SubjectState } from "./engine.ts";
import { type NoticeField, noticeFields } from "./notice-fields.ts";
import type { OpenQuestion, questionRows } from "./questions.ts";
import type { FullWhy, receiptRows } from "./receipts.ts";
import type { ChannelLists } from "./registry/contract.ts";
import { type FlowGraph, graphOf } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { type FieldReading, readValue, TYPE_PLACE, typeReading } from "./registry/reading.ts";
import { findEntry } from "./registry/schema.ts";
import type { Seal } from "./seal.ts";
import type { BotSignal, Emitted, Signal, SignalEffect, SignalRefusal } from "./signal-contract.ts";
import { botSignals, declaredSignals, serverSignal } from "./signals.ts";
import type { subjectRows } from "./subjects.ts";
import type { TrailLine, trailRows } from "./trail.ts";

type Refused = { refused: SignalRefusal; field?: string };
type Readings = Record<string, FieldReading>;
type LastValues = SubjectState["last"];

/** Every field of the flow as an event from inside has it: the type of the event is always there, the rest only if given. */
const readingsOf = ({ fields }: FlowGraph, type: string, lists: ChannelLists, given: Readings): Readings =>
  Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.path["*"] === TYPE_PLACE ? typeReading(lists, field, type) : given[name] ?? { is: "not-in-type" }]));

/** What the subject last had, checked against the flow as it is now: a field may have become personal, or of another kind. */
function lastReadings({ fields }: FlowGraph, lists: ChannelLists, last: LastValues): Readings {
  return Object.fromEntries(Object.entries(last ?? {}).flatMap(([name, value]): [string, FieldReading][] => {
    const field = Object.hasOwn(fields, name) ? fields[name]! : null;
    if (!field || !keeps(field, lists)) return [];
    if (value === null) return [[name, { is: "null" }]];
    const now: FlowScalar | null = findEntry(lists, "kinds", field.kind)!.parse(value, field);
    return now === null ? [] : [[name, { is: "value", value: now }]];
  }));
}

/** What a bot wrote, or why it is not what this type takes. */
export function botEvent(flow: FlowDocument, type: string, given: Readonly<Record<string, unknown>>, id: string, now: number, lists: ChannelLists = channelLists): InsideEvent | Refused {
  const declared = botSignals(flow, lists).find((one) => one.type === type);
  if (!declared) return { refused: "not-declared" };
  const graph = graphOf(flow, lists), read: Readings = {}, absent: string[] = [], sent = { ...given };
  for (const name of Object.keys(sent)) if (!declared.fields.some(({ at }) => at === name)) return { refused: "unknown-field", field: name };
  for (const { at, field, optional, max } of declared.fields) {
    const raw = Object.hasOwn(sent, at) ? sent[at] : undefined;
    if (max !== undefined && typeof raw === "string" && [...raw].length > max) return { refused: "too-long", field: at };
    const reading: FieldReading = raw === undefined ? { is: "null" } : readValue(lists, graph.fields[field]!, raw);
    if (reading.is === "null" && !optional) return { refused: "missing-field", field: at };
    if (reading.is === "mismatch") return { refused: "bad-value", field: at };
    if (raw === undefined) absent.push(field);
    read[field] = reading;
  }
  return { type, id, at: new Date(now).toISOString(), fields: readingsOf(graph, type, lists, read), ...(absent.length ? { absent } : {}), server: false };
}

/** What the server makes, under the name the flow gives it. */
export function serverEvent(flow: FlowDocument, type: string, last: LastValues, id: string, now: number, lists: ChannelLists = channelLists): InsideEvent {
  const graph = graphOf(flow, lists);
  return { type, id, at: new Date(now).toISOString(), fields: readingsOf(graph, type, lists, lastReadings(graph, lists, last)), server: true };
}

/** What the notice of one tells. What the event did not bring is told as the subject last had it, marked so: a bot that
 * just got the subject would not know what it is about. No rule reads those of a bot's event. */
export function insideNotice(flow: FlowDocument, names: readonly string[], event: Pick<InsideEvent, "fields" | "absent" | "server">, last: LastValues, lists: ChannelLists = channelLists): NoticeField[] {
  const graph = graphOf(flow, lists);
  const brought = Object.fromEntries(Object.entries(event.fields).filter(([name]) => (event.server ? graph.fields[name]!.path["*"] === TYPE_PLACE : !event.absent?.includes(name))));
  return noticeFields(names, graph.fields, brought, lastReadings(graph, lists, last));
}

/** Where an event from inside stands. `from`: the destination whose turn, or question, it comes from. */
export interface Inside { signal: string; server: boolean; ref: string; from: string | null; last: LastValues }
/** What putting an outcome in the file came to. `held`: its notice waits for room. */
export interface Done { effect: TrailLine["effect"]; why: string | null; slot?: string; set?: Extract<SignalEffect, { is: "state" }>["set"]; held?: { until: number; why: FullWhy } }

interface DoorRows {
  channel(id: string): Channel | null;
  subjects: Pick<ReturnType<typeof subjectRows>, "read" | "entered" | "owner">;
  batches: Pick<ReturnType<typeof batchRows>, "ofRun" | "upcoming" | "endRun">;
  receipts: Pick<ReturnType<typeof receiptRows>, "known" | "repeated">;
  trail: Pick<ReturnType<typeof trailRows>, "add">;
  questions: ReturnType<typeof questionRows>;
  conversations: Pick<SubjectConversations, "about" | "slotOf">;
  seal(): Seal;
  now(): number;
  put(channel: Channel, outcome: Outcome, inside: Inside, cancelled: string[]): Done;
}

function effectOf({ effect, why, slot, set, held }: Done): SignalEffect {
  if (effect === "wake") return held ? { is: "held", slot: slot!, ...held } : { is: "woke", slot: slot! };
  if (effect === "would-wake") return { is: "would-wake", slot: slot! };
  if (effect === "state") return { is: "state", set: set! };
  return why === "nobody" ? { is: "nobody", slot: slot! } : { is: "ignored", why: why! };
}

/** Each runs inside the store's transaction. */
export function signalDoor({ channel: channelOf, subjects, batches, receipts, trail, questions, conversations, seal, now, put }: DoorRows) {
  /** The destination of the turn that calls, while the subject is still its own: not once it gave the subject away, nor once
   * a rule sent it elsewhere. Else null. */
  function callerOf({ channel, subject, thread, run }: BotSignal): string | null {
    const about = conversations.about(thread);
    if (about?.channel !== channel || (about.subject !== null && about.subject !== subject)) return null;
    const batch = batches.ofRun(run);
    if (batch && (batch.status !== "started" || batch.channel !== channel || batch.subject !== subject)) return null;
    // Without a batch its run is over, and the turn goes on from a card of its own: whoever calls the door saw to that.
    const slot = batch?.slot ?? conversations.slotOf(thread);
    const next = batches.upcoming(channel, subject), owner = subjects.owner(channel, subject);
    return (next !== null && next !== slot) || (owner && owner.slot !== slot) ? null : slot;
  }

  /** `asked`: for the server's, the destination it comes from. */
  function enter(signal: Signal, asked: string | null): Emitted {
    const refused = (why: SignalRefusal, field?: string): Emitted => ({ effect: { is: "refused", why, ...(field === undefined ? {} : { field }) }, cancelled: [] });
    const channel = channelOf(signal.channel), at = now(), ref = signal.subject;
    if (channel?.state !== "on" && channel?.state !== "watching") return refused("channel-off");
    const { flow } = channel, graph = graphOf(flow, channelLists);
    const given = signal.by === "bot" ? declaredSignals(graph.start.node).find((one) => one.type === signal.type && one.entry.by === "bot") : undefined;
    const type = signal.by === "bot" ? given?.type : serverSignal(flow, signal.entry)?.type, name = signal.by === "bot" ? given?.entry.name : signal.entry;
    if (type === undefined || name === undefined) return refused("not-declared");
    // Five parts, so none is ever the reference of an event from outside.
    const receipt = seal().ref("event", channel.id, "inside", name, ref, signal.id);
    if (receipts.known(channel.id, receipt, at)) {
      trail.add(channel, { at, effect: "ignored", why: "repeated", signal: name, subject: ref });
      return { effect: { is: "repeated" }, cancelled: [] };
    }
    const state = subjects.read(channel.id, ref, at), node = subjects.entered(channel.id, ref);
    if (!state || node === null || !graph.nodes.get(node)?.entry.subjectKey) return refused("no-subject");
    if (state.status === "closed") return refused("closed");
    const from = signal.by === "bot" ? callerOf(signal) : asked;
    if (signal.by === "bot" && from === null) return refused("not-yours");
    const event = signal.by === "bot" ? botEvent(flow, type, signal.fields, signal.id, at) : serverEvent(flow, type, state.last, signal.id, at);
    if ("refused" in event) return refused(event.refused, event.field);
    receipts.repeated(channel.id, receipt, at);
    const cancelled: string[] = [], done = put(channel, decideInside(flow, event, { node, key: ref, state }, at), { signal: name, server: event.server, ref, from, last: state.last }, cancelled);
    return { effect: effectOf(done), cancelled };
  }

  return {
    emit: (signal: Signal): Emitted => enter(signal, null),
    expire(asked: Pick<OpenQuestion, "thread" | "id">): Emitted | null {
      // Also null while a pause or a silence came in between: it stays, for when that ends.
      const found = questions.door.take(0).find((one) => one.thread === asked.thread && one.id === asked.id);
      if (!found) return null;
      questions.door.drop(found.thread, found.id);
      return enter({ by: "server", entry: "unanswered", channel: found.channel, subject: found.subject, id: JSON.stringify([found.thread, found.id]) }, found.slot);
    },
    /** Takes along the batch of a run that ended, and a question its failure or its stop left open. A failure goes back to the flow
     * unless only the server's own events woke that turn, which could go on for ever, or it had already given the subject
     * to another. */
    ended(run: string, how: RunFinish): { run: string; channel: string; slot: string; emitted: Emitted | null } | null {
      if (how !== "ended") questions.withdrawRun(run, how);
      const batch = batches.endRun(run);
      if (!batch) return null;
      const { channel, slot, subject, origin } = batch, owner = subject === null ? null : subjects.owner(channel, subject);
      const returns = how === "failed" && subject !== null && origin !== "server" && (owner === null || owner.slot === slot);
      const emitted = returns ? enter({ by: "server", entry: "failed", channel, subject, id: run }, slot) : null;
      return { run, channel, slot, emitted: emitted?.effect.is === "refused" ? null : emitted };
    },
  };
}
