// What a bot does to an entry channel, as its conversation shows it: a card that waits for a person, or a receipt with
// Undo for what applied at once. Security: whoever answers has to be able to make that change on the screen, now; the
// yes is held to what the channel's own file kept, never to the card, and only over the revision it was asked at.
import { isDeepStrictEqual } from "node:util";

import type { ChannelRequestCard } from "../../shared/channel-request.ts";
import type { ChannelLack } from "../../shared/event-channel-view.ts";
import type { OptionCardData } from "../../shared/wire.ts";
import { newId } from "../contracts.ts";
import { appendDecision, type DecisionRow } from "../decision-log.ts";
import { UNDO_STALE } from "../direct-apply.ts";
import { type CardNames, channelCard } from "../event-channels/card.ts";
import type { Channel } from "../event-channels/channels.ts";
import type { ChannelRequest, RequestedChange } from "../event-channels/request-rows.ts";
import { mcpToolOf, pollCallOf, type PollMcpTool, sharingWith } from "../event-channels/poll-call.ts";
import { type Asker, type ChannelRequests, type RequestOutcome, unlessForbidden } from "../event-channels/requests.ts";
import { withSteps } from "../event-channels/slot-steps.ts";
import type { EventChannels } from "../event-channels/store.ts";
import type { RequestAuth } from "../request-auth.ts";
import { conversationLanguage, serverLine, type ServerLineKey } from "../server-lines.ts";
import type { Store } from "../store.ts";
import { askerOf, type ChannelAsker, type ChannelViews } from "./event-channel-view.ts";
import type { EventChannelWake } from "./event-channel-wake.ts";

export interface EventChannelCardsDeps {
  dataDir: string;
  channels: EventChannels;
  requests: ChannelRequests;
  views: Pick<ChannelViews, "mayChange" | "mayPut">;
  names: CardNames;
  store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
  wake: Pick<EventChannelWake, "applied" | "turnedOn">;
  ready(channel: Pick<Channel, "id" | "flow" | "slots" | "unit">, author: string, to: "on" | "watching"): ChannelLack[];
  /** The bots of a group that would not take turns, when others would. */
  leftOut(channel: Pick<Channel, "id" | "flow" | "slots" | "unit">, author: string): ChannelLack[];
  /** A person let the channel call this tool of a server. */
  toolTaken(id: string, tool: PollMcpTool): void;
  /** Deletes what `erase` does, with the conversations of a history. */
  remove(id: string, what: "channel" | "history", erase: () => { cancelled: string[] } | null): Promise<void>;
  /** Hands the decision to the turn parked on this card; false when none took it. */
  parked(threadId: string, messageId: string, text: string): boolean;
}

type From = { botId: string; name: string; color: string };
/** `from`: who speaks, in a room. */
export interface ChannelTurn extends Asker { from?: From }
type Asks = RequestedChange | { pause: true };
type Undone = { claimed: false } | { claimed: true; state: "undone" | "already_undone" } | { claimed: true; state: "invalid"; error: string; status: number; stale?: true };
type Action = ChannelRequestCard["action"];
type Result = NonNullable<ChannelRequestCard["result"]>;

const TOOL = "event_flow";
const FORBIDDEN = "Only someone who can change this channel, and edit every bot in it, can answer this.";
const EXPIRED = "The channel changed, or this waited for more than 7 days, so nothing was applied. Read the channel again and ask again if it is still needed.";
const KEPT = "The person said no, so the channel is as it was. Don't ask again unless they want it.";

const actionOf = (asks: RequestedChange): Action => ("change" in asks ? "update" : "delete" in asks ? (asks.delete === "history" ? "delete-history" : "delete") : asks.turnOn);
const TITLES = {
  update: "server.eventChannels.card.update", collect: "server.eventChannels.card.collect", watch: "server.eventChannels.card.watch", on: "server.eventChannels.card.on",
  delete: "server.eventChannels.card.delete", "delete-history": "server.eventChannels.card.deleteHistory",
} as const satisfies Partial<Record<Action, ServerLineKey>>;
const titleOf = (threadId: string, action: Action, name: string): string =>
  serverLine(conversationLanguage(threadId), action in TITLES ? TITLES[action as keyof typeof TITLES] : "server.eventChannels.title", { name });

const DONE: Record<Action, string> = {
  create: "The channel was made. It is off.", update: "The change was applied.", collect: "The channel has an address and keeps only the shape of what arrives.",
  watch: "The channel is watching: it logs what it would do and wakes nobody.", on: "The channel is on.", resume: "The channel is running again.", pause: "The channel is paused.",
  delete: "The channel was deleted.", "delete-history": "The channel's history was deleted, with its conversations.",
};
const ADDRESS = " Its address is on the channel's page, under Automations, for a person to copy: you can't read it.";

export type EventChannelCards = ReturnType<typeof createEventChannelCards>;

export function createEventChannelCards({ dataDir, channels, requests, views, names, store, wake, ready, leftOut, toolTaken, remove, parked }: EventChannelCardsDeps) {
  const answering = new Set<string>();
  const find = (threadId: string, requestId: string) => store.messagesFor(threadId).find(({ card }) => card?.requestId === requestId && card.channelRequest);
  const log = (card: Pick<ChannelRequestCard, "threadId" | "requestId" | "botId">, summary: string, decision: DecisionRow["decision"], source: DecisionRow["source"]) =>
    appendDecision(dataDir, { threadId: card.threadId, requestId: card.requestId, botId: card.botId, tool: TOOL, summary, decision, source });

  /** After a change to a channel in use: `before` is what it did until then, or null when it was just turned on. */
  function tools(id: string, before: Pick<Channel, "flow" | "slots"> | null): void {
    const now = channels.get(id), tool = now && (now.state === "on" || now.state === "watching") ? mcpToolOf(now) : null;
    if (tool && !(before && isDeepStrictEqual(tool, mcpToolOf(before)))) toolTaken(id, tool);
  }

  /** Runs what changes a channel and sees to what it leaves behind: runs to stop, and what a channel just on owes. */
  async function carry(id: string, asks: Asks, act: () => RequestOutcome): Promise<RequestOutcome> {
    if ("delete" in asks) {
      let outcome!: RequestOutcome;
      await remove(id, asks.delete, () => { outcome = act(); return outcome.is === "done" ? outcome : null; });
      return outcome;
    }
    const before = "change" in asks ? channels.get(id) : null, outcome = act();
    if (outcome.is === "done") {
      tools(id, before);
      void wake.applied(outcome);
      if ("turnOn" in asks && asks.turnOn === "on") wake.turnedOn(id);
    }
    return outcome;
  }

  function append(turn: ChannelTurn, request: ChannelRequestCard, card: Pick<OptionCardData, "title" | "subtitle" | "options"> & Partial<OptionCardData>): void {
    store.appendMessage(turn.thread, { role: "bot", kind: "options", ...(turn.from ? { from: turn.from } : {}), card: { ...card, requestId: request.requestId, tool: TOOL, channelRequest: request } });
  }

  /** The card for what a person has to confirm. The one it takes the place of can no longer be answered. */
  function propose(turn: ChannelTurn, { id: requestId, asks, lines }: ChannelRequest, channel: Channel): void {
    const action = actionOf(asks), { name } = channel.flow, kind = Object.keys(asks)[0];
    for (const { id, card } of store.messagesFor(turn.thread)) {
      const older = card?.channelRequest;
      if (!card || !older?.confirm || older.channel !== channel.id || card.answered || card.dismissed || card.expired) continue;
      const same = older.action === "update" ? "change" : older.action.startsWith("delete") ? "delete" : "turnOn";
      if (same === kind) store.patchMessage(turn.thread, id, { card: { ...card, expired: true, options: [] } });
    }
    const title = titleOf(turn.thread, action, name), without = action === "on" ? leftOut(channel, turn.person) : [];
    const confirm = {
      ...channelCard({ asks, lines }, channel, names, { sharing: sharingWith(channels, channel.id), leftOut: without }),
      ...(without.length ? { leftOut: withSteps(channel.flow, without).map(({ code, slot = "", step, bot, need = "" }) => { const called = step ? step.name : slot; return { key: `eventChannels.lack.${code}`, values: { ...(called === undefined ? {} : { slot: called }), bot: bot ? names.who({ bots: [bot] }) : "", need }, ...(called === undefined ? { labels: { slot: step!.label } } : {}) }; }) } : {}),
    };
    append(turn, { requestId, botId: turn.bot, threadId: turn.thread, channel: channel.id, name, action, confirm },
      { title, subtitle: name, options: ["Confirm", "Cancel"], fixedOptions: true });
    log({ threadId: turn.thread, requestId, botId: turn.bot }, title, "card-shown", "no-grant");
  }

  function receipt(turn: ChannelTurn, channel: Pick<Channel, "id" | "flow">, action: Action, undo: ChannelRequestCard["undo"], touched: string): void {
    const { name } = channel.flow, request: ChannelRequestCard = { requestId: newId(), botId: turn.bot, threadId: turn.thread, channel: channel.id, name, action, ...(undo ? { undo } : {}) };
    append(turn, request, { title: titleOf(turn.thread, action, name), subtitle: touched || name, options: [], answered: "allow", autoApplied: true });
    log(request, `${action}: ${name}`, "auto-approved", "routine");
  }

  /** What a bot asked for: applied with its receipt, or on a card. `touched`: what the receipt says of it. */
  async function ask(turn: ChannelTurn, id: string, asks: Asks, act: () => RequestOutcome, touched = ""): Promise<RequestOutcome> {
    const before = channels.get(id), outcome = await carry(id, asks, act);
    if (!before) return outcome;
    if (outcome.is === "asks") propose(turn, outcome.request, before);
    if (outcome.is !== "done") return outcome;
    const { state } = before, was = state === "on" || state === "watching" ? { state } : {};
    if ("pause" in asks) receipt(turn, before, "pause", { revision: outcome.revision, ...was }, touched);
    else if ("change" in asks) receipt(turn, channels.get(id) ?? before, "update", { revision: outcome.revision }, touched);
    else if ("delete" in asks) receipt(turn, before, actionOf(asks), undefined, touched);
    else if (asks.turnOn !== "collect") receipt(turn, before, "resume", { revision: outcome.revision }, touched);
    return outcome;
  }

  /** `who` may do what `asked` holds, over the channel as it is. */
  function mayAnswer(who: ChannelAsker, channel: Channel, asks: RequestedChange | null): boolean {
    if (!views.mayChange(who, channel)) return false;
    if (!asks || !("change" in asks)) return true;
    const slots = Object.entries(asks.change.slots).filter(([slot, to]) => JSON.stringify(to) !== JSON.stringify(channel.slots[slot]));
    const { unit } = asks.change;
    return views.mayPut(who, [...(unit === channel.unit ? [] : [{ channel: { unit: unit ?? null } }]), ...slots.map(([slot, to]) => ({ slot, to }))], channel);
  }

  const worded = ({ requestId, result }: ChannelRequestCard): string => `DmzBot entry channel decision ${requestId}: ${result?.text ?? "not answered yet."}`;

  /** Hands the card's decision to a parked turn; true once that turn took it. */
  function resume(threadId: string, messageId: string, answer: (text: string) => boolean): boolean {
    const card = store.messagesFor(threadId).find(({ id }) => id === messageId)?.card, request = card?.channelRequest;
    if (!card || !request?.result || !answer(worded(request))) return false;
    if (!request.resumed) store.patchMessage(threadId, messageId, { card: { ...card, channelRequest: { ...request, resumed: true } } });
    return true;
  }

  /** Null when this person may not answer for the channel, and someone else still may. */
  async function resultOf(request: ChannelRequestCard, asks: RequestedChange | null, person: string, approved: boolean): Promise<Result | null> {
    if (!asks) return { state: "expired", text: EXPIRED };
    const channel = channels.get(request.channel), called = channel !== null && !pollCallOf(channel.flow);
    let outcome: RequestOutcome;
    try {
      outcome = await carry(request.channel, asks, () => requests.answer(request.requestId, person, approved));
    } catch (error) {
      console.error(`event channels: the answer to a card failed (${error instanceof Error ? error.name : "error"})`);
      // Deleted, but for a conversation that would not stop.
      if ("delete" in asks && channels.request(request.requestId) === null) return { state: "applied", text: "The person approved it. The history was deleted, but a conversation of it was still working and stayed." };
      return { state: "failed", text: "The person approved it, but it could not be saved. Read the channel before asking again." };
    }
    if (outcome.is === "declined") return { state: "denied", text: KEPT };
    const without = outcome.is === "done" && request.action === "on" && channel ? leftOut(channel, person) : [];
    if (outcome.is === "done") return { state: "applied", text: `The person approved it. ${DONE[request.action]}${without.length ? ` Left out of their group, until fixed: ${JSON.stringify(without)}.` : ""}${"turnOn" in asks && called ? ADDRESS : ""}` };
    if (outcome.is === "refused" && outcome.why === "forbidden") return null;
    channels.takeRequest(request.requestId);
    if (outcome.is === "refused" && outcome.unready?.length) return { state: "failed", text: `The person approved it, but it could not be applied. Missing: ${JSON.stringify(outcome.unready)}` };
    return { state: "expired", text: EXPIRED };
  }

  return {
    ask, receipt, resume,

    /** Null when no channel card has this id. */
    async respond({ threadId, requestId, behavior, auth }: { threadId: string; requestId: string; behavior: string; auth: RequestAuth }): Promise<{ status: number; body: Record<string, unknown> } | null> {
      const message = find(threadId, requestId), card = message?.card, request = card?.channelRequest;
      if (!message || !card || !request) return null;
      if (behavior !== "allow" && behavior !== "deny") return { status: 400, body: { error: "Answer with Confirm or Cancel." } };
      const settled = Boolean(card.answered || card.dismissed || card.expired);
      if (!settled) {
        const kept = channels.request(requestId), channel = channels.get(request.channel);
        // Security: whoever answers, not whoever asked. The card stays for who may.
        if (channel && !mayAnswer(auth, channel, behavior === "allow" ? kept?.asks ?? null : null)) return { status: 403, body: { error: FORBIDDEN } };
        if (answering.has(requestId)) return { status: 409, body: { error: "This change is already being applied." } };
        answering.add(requestId);
        try {
          const result = await resultOf(request, kept?.asks ?? null, askerOf(auth), behavior === "allow");
          if (!result) return { status: 403, body: { error: FORBIDDEN } };
          const closed = result.state === "applied" || result.state === "denied" ? { answered: behavior } : { expired: true, options: [], held: serverLine(conversationLanguage(threadId), "server.eventChannels.card.notApplied") };
          store.patchMessage(threadId, message.id, { card: { ...card, ...closed, channelRequest: { ...request, result } } });
          log(request, card.title, behavior === "allow" ? "user-approved" : "user-denied", "user");
        } finally { answering.delete(requestId); }
      }
      const now = find(threadId, requestId)?.card?.channelRequest;
      if (now?.result && !now.resumed) resume(threadId, message.id, (text) => parked(threadId, message.id, text));
      return { status: 200, body: { ok: true, outcome: now?.result?.state === "applied" ? "allowed-once" : "rejected", result: now?.result, alreadySettled: settled } };
    },

    /** Goes back from a change that applied at once, while the channel is still as it left it. */
    async undo({ threadId, requestId, person }: { threadId: string; requestId: string; person: string | undefined }): Promise<Undone> {
      const message = find(threadId, requestId), card = message?.card, request = card?.channelRequest;
      if (!message || !card?.autoApplied || !request?.undo) return { claimed: false };
      if (card.undone) return { claimed: true, state: "already_undone" };
      const { undo, action } = request, channel = channels.get(request.channel), who = { person: person ?? "" };
      const no = (error: string, status = 409, stale?: true): Undone => ({ claimed: true, state: "invalid", error, status, ...(stale ? { stale } : {}) });
      if (!channel || channel.revision !== undo.revision) return no(UNDO_STALE, 409, true);
      const before = action === "update" ? channels.contentAt(channel.id, undo.revision - 1) : null;
      if (!mayAnswer(who, channel, before && { change: before })) return no(FORBIDDEN, 403);
      const lacks = (content: Pick<Channel, "flow" | "slots" | "unit">, to: "on" | "watching") => ready({ id: channel.id, flow: content.flow, slots: content.slots, unit: content.unit }, who.person, to).length > 0;
      const LACKS = "The channel would lack something it needs to work, so this can't be undone here. Open the channel.";

      if (action === "create") {
        if (channel.state !== "draft" || channel.connected) return no(UNDO_STALE, 409, true);
        void wake.applied(channels.delete(channel.id, "channel"));
      } else if (action === "update") {
        if (!before) return no(UNDO_STALE, 409, true);
        if ((channel.state === "on" || channel.state === "watching") && lacks(before, channel.state)) return no(LACKS);
        if (unlessForbidden(() => channels.revise(channel.id, channel.revision, { ...before, by: who.person })) === "forbidden") return no(FORBIDDEN, 403);
        tools(channel.id, channel);
        void wake.applied({ cancelled: [] });
      } else if (action === "pause") {
        if (channel.state !== "paused" || channel.pausedReason !== null || !undo.state) return no(UNDO_STALE, 409, true);
        if (lacks(channel, undo.state)) return no(LACKS);
        void wake.applied(channels.setState(channel.id, undo.state, undefined, undo.state === "on" ? who.person : undefined));
        if (undo.state === "on") wake.turnedOn(channel.id);
        tools(channel.id, null);
      } else {
        if (channel.state !== "on" && channel.state !== "watching") return no(UNDO_STALE, 409, true);
        void wake.applied(channels.setState(channel.id, "paused"));
      }
      store.patchMessage(threadId, message.id, { card: { ...card, undone: true } });
      return { claimed: true, state: "undone" };
    },
  };
}
