// The channel_event tool: a bot tells the entry channel that woke it something about the subject it is on, and reads what
// came of it. Security: the call has nowhere to name a channel or a subject; both come from the run whose turn is calling.
import { z } from "zod";

import type { BotSignal, Emitted, SignalEffect, SignalRefusal } from "../event-channels/signal-contract.ts";
import { botSignals, type BotSignalType, MAX_SIGNAL_TEXT, signalNotice } from "../event-channels/signals.ts";
import type { EventChannels } from "../event-channels/store.ts";
import { defuse } from "../records-block.ts";
import type { TurnBehind } from "../host/channel-turns.ts";
import type { RoutineRun } from "../routines.ts";
import { PASS, type RouteHandler } from "./pass.ts";

export const CHANNEL_EVENT_PATH = "/api/internal/channel-event";

/** The bearer of the call, as the server minted it. */
export interface ChannelEventCaller { botId: string; threadId: string; generation: string; externalRuntime?: unknown }
/** The request the conversation's latest turn answers, as the server recorded it when that turn started. */
export interface TurnRequest { generations: ReadonlySet<string>; stopped?: boolean }
/** `over`: the run ended well, and a card its turn left open brought the work back. */
export interface ChannelRun { id: string; channel: string; subject: string; over: boolean }

type OwnRun = Pick<RoutineRun, "id" | "routineId" | "botId" | "threadId" | "webhookId" | "batchRef" | "subjectRef" | "status" | "endedBy">;
export interface OwnRunDeps {
  request(threadId: string): TurnRequest | undefined;
  runOf(generation: string): TurnBehind | undefined;
  run(id: string): OwnRun | undefined;
}

/** The automation run whose own turn is calling, or null. Security invariant: a run may wait for a colleague while a person
 * talks in its conversation, so its being open there proves nothing: the run has to be the one behind this very turn
 * (host/channel-turns.ts). A room's turn is behind none, and work handed on to another conversation is not the run's own.
 * Once the run is over, only what a card its turn left open resumed is still its own, and only if it ended well. */
export function ownRunOf({ botId, threadId, generation, externalRuntime }: ChannelEventCaller, { request, runOf, run }: OwnRunDeps): { run: OwnRun; over: boolean } | null {
  const turn = request(threadId), own = runOf(generation);
  if (externalRuntime || own === undefined || !turn || turn.stopped || !turn.generations.has(generation)) return null;
  const found = run(own.run), over = found?.status === "completed" && found.endedBy === undefined && own.resumed;
  if (!found || found.botId !== botId || found.threadId !== threadId || (found.status !== "running" && found.status !== "waiting" && !over)) return null;
  return { run: found, over };
}

/** The channel's run whose own turn is calling (`ownRunOf`), or null. */
export function channelRunOf(caller: ChannelEventCaller, deps: OwnRunDeps): ChannelRun | null {
  const own = ownRunOf(caller, deps);
  if (!own) return null;
  const { run: found, over } = own;
  return found.batchRef === undefined || found.webhookId === undefined || found.subjectRef === undefined ? null : { id: found.id, channel: found.webhookId, subject: found.subjectRef, over };
}

/** Whether a conversation lists the tool: a fact of its channel, the same on every turn there, also once its subject ended. */
export function listsChannelEvent(channels: { get(id: string): Pick<NonNullable<ReturnType<EventChannels["get"]>>, "flow"> | null; conversations: Pick<EventChannels["conversations"], "channelOf"> }, threadId: string): boolean {
  const opener = channels.conversations.channelOf(threadId), channel = opener === null ? null : channels.get(opener);
  return channel ? botSignals(channel.flow).length > 0 : false;
}

const body = z.strictObject({ id: z.uuid(), type: z.string().min(1).max(200), fields: z.record(z.string(), z.unknown()).optional() });

const NAME_MAX = 80;
const named = (name: string): string => JSON.stringify(defuse(name.slice(0, NAME_MAX)));
const END = "End your turn now.";

const STATES: Record<Extract<SignalEffect, { is: "state" }>["set"], string> = {
  closed: `The subject is closed. ${END}`,
  silenced: `The subject is silenced: its events wake nobody until it is opened again. ${END}`,
  open: "The subject is open: its events wake its bot again.",
  noted: "The channel noted it. Nobody was woken, and the subject stays with you.",
};
const IGNORED: Readonly<Record<string, string>> = {
  silenced: "Nothing changed: the subject is silenced, so its events wake nobody. It stays that way until it is opened again.",
};
/** One sentence for each outcome: a new one does not compile without it. */
const SAID: { [Is in Exclude<SignalEffect["is"], "refused">]: (effect: Extract<SignalEffect, { is: Is }>) => string } = {
  woke: ({ slot }) => `Passed to ${named(slot)}, which starts after your turn. ${END}`,
  held: ({ slot, until }) => `Held, not passed yet: a limit of the channel is reached. It goes to ${named(slot)} when there is room, not before ${new Date(until).toISOString()}. The channel's author was told; don't send it again. ${END}`,
  nobody: ({ slot }) => `Not passed: no bot of ${named(slot)} can answer. Nothing changed, and the subject is still yours.`,
  "would-wake": ({ slot }) => `It would have gone to ${named(slot)}, but this channel only watches: nobody was woken.`,
  state: ({ set }) => STATES[set],
  ignored: ({ why }) => IGNORED[why] ?? "Nothing changed: no rule of the channel takes this event as it is. The subject is still yours.",
  repeated: () => `The channel had already taken this event, and counted it once; what came of it is not known here. Don't say it was passed, and don't send it again. ${END}`,
};
const said = (effect: Exclude<SignalEffect, { is: "refused" }>): string => (SAID[effect.is] as (one: typeof effect) => string)(effect);

/** What `types` take, a line for each, as the channel's notice says it. */
const taken = (types: readonly BotSignalType[]): string => signalNotice(types).split("\n").slice(1).join("\n");

function refusal(why: SignalRefusal, field: string | undefined, type: string, types: readonly BotSignalType[]): string {
  const at = field === undefined ? "a field" : `the field ${named(field)}`, own = types.filter((one) => one.type === type);
  const takes = `It takes:\n${taken(own.length ? own : types)}`;
  switch (why) {
    case "channel-off": return `Not sent: the channel is paused or off, so it takes no events now. ${END}`;
    case "no-subject": return `Not sent: the channel no longer follows this subject. ${END}`;
    case "closed": return `Not sent: this subject is already closed. ${END}`;
    case "not-yours": return `Not sent: this subject is no longer yours. It was passed on, or a rule of the channel took it to another bot. ${END}`;
    case "not-declared": return `Not sent: this channel takes no event ${named(type)} from you. ${takes}`;
    case "unknown-field": return `Not sent: ${named(type)} does not take ${at}. ${takes}`;
    case "missing-field": return `Not sent: ${named(type)} needs ${at}. ${takes}`;
    case "bad-value": return `Not sent: the value of ${at} is not one it takes. ${takes}`;
    case "too-long": return `Not sent: ${at} is over ${MAX_SIGNAL_TEXT} characters. Shorten it and send it again; nothing is cut for you.`;
  }
}

export interface ChannelEventTurn {
  thread: string;
  /** `channelRunOf` this call. */
  run(): ChannelRun | null;
  /** Whether the turn is still running. */
  active(): boolean;
  readBody(): Promise<unknown>;
}

export function createChannelEvent({ channels, emit }: { channels: { get(id: string): Pick<NonNullable<ReturnType<EventChannels["get"]>>, "flow"> | null; conversations: Pick<EventChannels["conversations"], "single" | "about"> }; emit(signal: BotSignal): Pick<Emitted, "effect"> }) {
  return (turn: ChannelEventTurn): RouteHandler => async ({ res, path, method, json }) => {
    if (path !== CHANNEL_EVENT_PATH) return PASS;
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    const parsed = body.safeParse(await turn.readBody());
    if (!parsed.success) return json(res, 400, { error: "channel_event takes type, and fields as an object with the names the channel's notice lists. Nothing else." });
    // After the body, which may take a while to come: a turn that ended meanwhile sends nothing.
    const run = turn.active() ? turn.run() : null;
    if ((!run || run.over) && channels.conversations.single(turn.thread)) return json(res, 403, { error: "Not sent: this channel opens a conversation for each event, so an event can be returned only in the very turn that event started, and this is not it. Tell the person what you would have sent." });
    if (!run) return json(res, 403, { error: "Not sent: this turn is over, or is not one an event of the channel started, nor what a card that turn left open brought back. Only those may return an event; tell the person what you would have sent." });
    if (run.over) {
      const about = channels.conversations.about(turn.thread);
      if (about?.channel !== run.channel || about.subject !== run.subject) return json(res, 403, { error: `Not sent: this conversation is no longer the subject's. The subject was closed or passed on after your turn ended. ${END}` });
    }
    const { id, type, fields = {} } = parsed.data;
    try {
      // Security: the prefix keeps a bot from using up the id of an event the server makes.
      const { effect } = emit({ by: "bot", channel: run.channel, subject: run.subject, thread: turn.thread, run: run.id, id: `call:${run.id}:${id}`, type, fields });
      if (effect.is !== "refused") return json(res, 200, { text: said(effect) });
      const flow = channels.get(run.channel)?.flow;
      return json(res, 409, { error: refusal(effect.why, effect.field, type, flow ? botSignals(flow) : []) });
    } catch (error) {
      console.error(`event channels: could not take an event from a bot (${error instanceof Error ? error.name : "error"})`);
      return json(res, 500, { error: `The channel failed, so the event may or may not have been taken. Don't send it again: say what you were passing on. ${END}` });
    }
  };
}
