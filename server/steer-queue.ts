// Mid-turn sends wait here off the transcript (else they become the active leaf mid-turn) and survive Stop: stop-then-steer is the feature.

import { newId } from "./contracts.ts";
import { chatFollowups, rewriteChatFollowup, saveChatFollowup, settleChatFollowups, type FollowupPayload } from "./message-db.ts";
import { assertQueueRoom, drainCoalesceHead } from "./admission.ts";
import { spokenLineFields } from "./live-call-record.ts";
import { workOriginSchema, type WorkOrigin } from "./peer-provenance.ts";
import type { BotQueuedMessages, ResolvedSender, SteerQueueReason } from "../shared/wire.ts";
import type { BotRecord, Message } from "./store.ts";
import { compareWaiting, noteWorkWaiting, workWaitTold, type Waiting } from "./waiting-order.ts";
import type { UsageTrigger } from "./usage-ledger.ts";

export interface SteerStore {
  bot(id: string): BotRecord | null;
  projectBotForTask?(botId: string, threadId: string): BotRecord | null;
  appendMessage(threadId: string, message: Omit<Message, "id" | "at">): Message;
  patchMessage(threadId: string, messageId: string, patch: Partial<Message>): Message | null;
  messagesFor?(threadId: string): Message[];
}

interface QueueEntry {
  botId: string;
  items: Array<{
    messageId: string;
    text: string;
    prompt: string;
    replyToId?: string;
    sendId?: string;
    dataContext?: Message["dataContext"];
    reason?: SteerQueueReason;
    blockedBy?: "images";
    /** Queued by a bot running unattended: the drained turn inherits it (a queue is a delay, not a person at the keyboard). */
    unattended?: boolean;
    peerAsk?: Message["peerAsk"];
    origin?: WorkOrigin;
    sender?: ResolvedSender;
    trigger?: UsageTrigger;
    queuedAt: number;
    /** Its place in the wait (waiting-order.ts). */
    urgent?: boolean;
    dueAt?: number;
    via?: "call";
    callId?: string;
    fromApp?: Message["fromApp"];
    /** What the person pointed at or commented on, as the transcript row shows it. */
    pointedRefs?: Message["pointed"];
    /** What was selected on the Studio's map, by id: read again when the message runs. */
    studioFocus?: string[];
    reaction?: string;
    relay?: Message["relay"];
    /** Whoever operates the bot wrote it (work-lines/actions.ts). */
    operator?: Message["operator"];
    /** The person's row already in the transcript, steered into a turn that was stopped before it read it: it runs as
     * it is, never as a second copy. */
    rowId?: string;
    /** Bot ids picked from the @ list. */
    mentions?: string[];
  }>;
}

export type SteerQueueHead = Pick<QueueEntry["items"][number], "messageId" | "trigger" | "sender" | "peerAsk" | "origin" | "mentions">;

const queues = new Map<string, QueueEntry>();

export interface HeldSteerQueue {
  botId: string;
  threadId: string;
  items: QueueEntry["items"];
}

/** Placement hints stored beside a follow-up payload; rows from older builds do not carry them. */
type PlacedPayload = FollowupPayload & { first?: boolean; aheadOfOthers?: string };

/** What a queued direct message pointed at or commented on, for its line when a restart cut its dispatch short. */
export function queuedPointed(payload: FollowupPayload): Pick<Message, "pointed" | "studioFocus"> {
  return { ...(payload.pointedRefs?.length ? { pointed: payload.pointedRefs } : {}), ...(payload.studioFocus?.length ? { studioFocus: payload.studioFocus } : {}) };
}

/** What the bot reads of a selection on the map, for its sender, now. */
export type FocusLead = (person: string | undefined, ids: readonly string[]) => string;

/** What a waiting message says to the bot as it runs. */
export function queuedPrompt(item: Pick<QueueEntry["items"][number], "prompt" | "sender" | "studioFocus">, lead: FocusLead | undefined): string {
  return (item.studioFocus?.length ? lead?.(item.sender?.id, item.studioFocus) ?? "" : "") + item.prompt;
}

/** `first`: ahead of everything queued but the person's own messages sent before it; with `aheadOfOthers` (the person
 * whose request runs, where several people write), ahead of everyone else's too. Live enqueue and restore share this, so
 * the two orders cannot drift. */
function insertQueuedItem(entry: QueueEntry, item: QueueEntry["items"][number], first?: boolean, aheadOfOthers?: string): void {
  const ahead = first ? entry.items.findIndex((other) => other.peerAsk !== undefined || other.unattended === true || other.queuedAt > item.queuedAt
    || (aheadOfOthers !== undefined && other.sender?.id !== aheadOfOthers)) : -1;
  if (ahead < 0) entry.items.push(item);
  else entry.items.splice(ahead, 0, item);
}

export function restoreSteeredMessages(): void {
  queues.clear();
  for (const row of chatFollowups("bot")) {
    if (row.status !== "pending") continue;
    const entry = queues.get(row.threadId) ?? { botId: row.ownerId, items: [] };
    if (entry.botId !== row.ownerId) throw new Error("queued task belongs to another bot");
    if (row.payload.reason === "capacity") workWaitTold(row.id);
    const { via, callId, origin: storedOrigin, first, aheadOfOthers, ...payload } = row.payload as PlacedPayload;
    const origin = workOriginSchema.safeParse(storedOrigin);
    insertQueuedItem(entry, {
      ...payload,
      ...spokenLineFields(via, callId),
      ...(origin.success ? { origin: origin.data } : {}),
      messageId: row.id,
      prompt: row.payload.prompt ?? row.payload.text,
      // A row from a build before queuedAt has no time of its own: it was written before anything this build queues,
      // and a fixed time keeps a later first insert behind it on every restart.
      queuedAt: row.payload.queuedAt ?? 0,
    }, first, aheadOfOthers);
    queues.set(row.threadId, entry);
  }
}
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) {
    try { listener(); }
    catch { console.warn("steer-queue: change listener failed"); }
  }
};

/** Public pending chips only: never expose provider prompts or reply context. `shownSender`: where several people write,
 * whose each chip is. */
export function queuedSteerSnapshot(ownsThread: (botId: string, threadId: string) => boolean, whyHeld: (threadId: string, reason: SteerQueueReason | undefined) => string | undefined = () => undefined,
  shownSender: (threadId: string, sender: ResolvedSender) => ResolvedSender | undefined = () => undefined): BotQueuedMessages {
  return Object.fromEntries([...queues]
    .filter(([threadId, entry]) => ownsThread(entry.botId, threadId))
    .map(([threadId, entry]) => [threadId, entry.items.filter((item) => !item.rowId).map((item) => ({
      queueId: item.messageId, text: item.text, ...(item.reason ? { reason: item.reason, why: whyHeld(threadId, item.reason) } : {}),
      ...(item.sender && shownSender(threadId, item.sender) ? { sender: shownSender(threadId, item.sender) } : {}),
    }))]));
}

export function onSteeredQueueChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export interface QueuedSteer {
  id: string;
  queuedAt: number;
}

export function queueSteeredMessage(
  botId: string,
  threadId: string,
  text: string,
  options: { operator?: Message["operator"]; urgent?: boolean; dueAt?: number; prompt?: string; replyToId?: string; sendId?: string; blockedBy?: "images"; dataContext?: Message["dataContext"]; reason?: SteerQueueReason; unattended?: boolean; peerAsk?: Message["peerAsk"]; origin?: WorkOrigin; sender?: ResolvedSender; trigger?: UsageTrigger; callId?: string; via?: "call"; reaction?: string; fromApp?: Message["fromApp"]; pointedRefs?: Message["pointed"]; studioFocus?: string[]; relay?: Message["relay"]; rowId?: string; first?: boolean; queuedAt?: number; mentions?: string[]; aheadOfOthers?: string } = {},
): QueuedSteer {
  const id = newId();
  const entry = queues.get(threadId) ?? { botId, items: [] };
  if (entry.botId !== botId) throw new Error("queued task belongs to another bot");
  // A line already in the transcript was accepted once: taking it back is never refused.
  if (!options.rowId) assertQueueRoom(entry.items.length);
  const item = {
    messageId: id,
    text,
    prompt: options.prompt ?? text,
    replyToId: options.replyToId,
    sendId: options.sendId,
    dataContext: options.dataContext,
    reason: options.reason,
    ...(options.blockedBy ? { blockedBy: options.blockedBy } : {}),
    unattended: options.unattended,
    peerAsk: options.peerAsk,
    ...(options.origin ? { origin: options.origin } : {}),
    sender: options.sender,
    trigger: options.trigger,
    queuedAt: options.queuedAt ?? Date.now(),
    ...(options.urgent ? { urgent: true } : {}),
    ...(options.dueAt !== undefined ? { dueAt: options.dueAt } : {}),
    ...spokenLineFields(options.via, options.callId),
    ...(options.fromApp ? { fromApp: options.fromApp } : {}),
    ...(options.pointedRefs?.length ? { pointedRefs: options.pointedRefs } : {}),
    ...(options.studioFocus?.length ? { studioFocus: options.studioFocus } : {}),
    ...(options.reaction ? { reaction: options.reaction } : {}),
    ...(options.relay ? { relay: options.relay } : {}),
    ...(options.operator ? { operator: options.operator } : {}),
    ...(options.rowId ? { rowId: options.rowId } : {}),
    ...(options.mentions?.length ? { mentions: options.mentions } : {}),
  };
  const placed: PlacedPayload = {
    ...item,
    ...(options.first ? { first: true } : {}),
    ...(options.aheadOfOthers !== undefined ? { aheadOfOthers: options.aheadOfOthers } : {}),
  };
  saveChatFollowup({ id, kind: "bot", ownerId: botId, threadId, payload: placed });
  insertQueuedItem(entry, item, options.first, options.aheadOfOthers);
  queues.set(threadId, entry);
  if (item.reason === "capacity") noteWorkWaiting(id, { thread: threadId, line: null });
  changed();
  return { id, queuedAt: item.queuedAt };
}

/** The waiting conversations, the one to start first ahead: each by the message it runs next. */
function inWaitingOrder(now = Date.now()): Array<[string, QueueEntry]> {
  const waiting = ({ items: [head] }: QueueEntry): Waiting => ({ urgent: head!.urgent, dueAt: head!.dueAt, since: head!.queuedAt, id: head!.messageId });
  return [...queues].filter(([, entry]) => entry.items.length > 0).sort(([, a], [, b]) => compareWaiting(waiting(a), waiting(b), now));
}

export function queuedThreadPosition(botId: string, threadId: string): number | null {
  let position = 0;
  for (const [candidate, entry] of inWaitingOrder()) {
    if (entry.botId !== botId || !entry.items.some((item) => item.reason === "capacity" || item.reason === "group-turn")) continue;
    position += 1;
    if (candidate === threadId) return position;
  }
  return null;
}

export function hasQueuedSteeredMessages(botId: string, threadId: string): boolean {
  const entry = queues.get(threadId);
  return entry?.botId === botId && entry.items.length > 0;
}

/** A message the person typed waits to run next, not a teammate's ask, an incident report, a relay or unattended work. */
export function hasQueuedPersonMessage(botId: string, threadId: string): boolean {
  const entry = queues.get(threadId);
  return entry?.botId === botId && entry.items.some((item) => !item.peerAsk && !item.unattended && !item.relay && !item.operator && !item.fromApp);
}

export function isSteeredMessageQueued(botId: string, threadId: string, queueId: string): boolean {
  const entry = queues.get(threadId);
  return entry?.botId === botId && entry.items.some((item) => item.messageId === queueId);
}

/** The line of a message that waited, in the conversation. */
function rowOf(store: Pick<SteerStore, "appendMessage" | "messagesFor">, threadId: string, item: QueueEntry["items"][number]): Message {
  const recorded = item.rowId ? store.messagesFor?.(threadId).find((message) => message.id === item.rowId) : undefined;
  return recorded ?? store.appendMessage(threadId, {
    role: "user",
    kind: "text",
    text: item.text,
    replyToId: item.replyToId,
    sendId: item.sendId,
    ...(item.dataContext ? { dataContext: item.dataContext } : {}),
    queueId: item.messageId,
    peerAsk: item.peerAsk,
    sender: item.sender,
    ...spokenLineFields(item.via, item.callId),
    ...(item.fromApp ? { fromApp: item.fromApp } : {}),
    ...queuedPointed(item),
    ...(item.relay ? { relay: item.relay } : {}),
    ...(item.operator ? { operator: item.operator, relayed: true } : {}),
    ...(item.reaction ? { reaction: item.reaction } : {}),
  });
}

/** What people wrote and still waits goes into the conversation with no turn: someone answers there in place of the bot.
 * Work of teammates, and what nobody typed, goes on waiting. Whether there was any. */
export function appendQueuedMessages(store: Pick<SteerStore, "appendMessage" | "messagesFor">, botId: string, threadId: string): boolean {
  const entry = queues.get(threadId);
  if (entry?.botId !== botId) return false;
  const said = entry.items.filter((item) => !item.peerAsk && !item.unattended);
  if (!said.length) return false;
  const rest = entry.items.filter((item) => !said.includes(item));
  if (rest.length) queues.set(threadId, { botId, items: rest }); else queues.delete(threadId);
  const ids = said.map((item) => item.messageId);
  settleChatFollowups(ids, "dispatching");
  for (const item of said) rowOf(store, threadId, item);
  settleChatFollowups(ids, null);
  changed();
  return true;
}

/** Changes in place what waits in a conversation under a send, for words taken back before the engine was given them. */
export function rewriteQueuedMessages(threadId: string, rewrite: (sendId: string, text: string) => string): void {
  for (const item of queues.get(threadId)?.items ?? []) {
    if (item.sendId === undefined) continue;
    const text = rewrite(item.sendId, item.text), prompt = rewrite(item.sendId, item.prompt);
    if (text === item.text && prompt === item.prompt) continue;
    Object.assign(item, { text, prompt });
    rewriteChatFollowup(item.messageId, text, prompt);
    changed();
  }
}

/** Takes out of a conversation's queue what `pick` wants, for it to go on elsewhere. */
export function takeQueuedMessages<T>(botId: string, threadId: string, pick: (item: { sendId?: string; text: string }) => T | null): T[] {
  const entry = queues.get(threadId);
  if (entry?.botId !== botId) return [];
  const taken: T[] = [], ids: string[] = [], items = entry.items.filter((item) => {
    const wanted = pick(item);
    if (wanted === null) return true;
    taken.push(wanted);
    ids.push(item.messageId);
    return false;
  });
  if (!taken.length) return taken;
  if (items.length) queues.set(threadId, { botId, items });
  else queues.delete(threadId);
  settleChatFollowups(ids, "cancelled");
  changed();
  return taken;
}

/** The conversation is over: nothing waits to be said in it. */
export function dropQueuedMessages(threadId: string): void {
  const entry = queues.get(threadId);
  if (!entry) return;
  queues.delete(threadId);
  settleChatFollowups(entry.items.map((item) => item.messageId), "cancelled");
  changed();
}

/** Entries leave the map before running, so racing settles never fire one queue twice; one coalesced group drains per settle. */
export function drainSteeredMessages(
  store: SteerStore,
  run: (
    botId: string,
    threadId: string,
    prompt: string,
    userMessage: Message,
    excludeIds: string[],
    unattended: boolean,
    head: Omit<SteerQueueHead, "messageId">,
  ) => void | Promise<void>,
  isBlocked?: (botId: string, threadId: string, head: SteerQueueHead) => boolean,
  lead?: FocusLead,
  /** What keeps two waiting messages in separate turns, beyond who sent them; "" for nothing. */
  apart?: (botId: string, sendId: string | undefined) => string,
): void {
  for (const [threadId, entry] of inWaitingOrder()) {
    // A drain nested in this one took it.
    if (queues.get(threadId) !== entry) continue;
    const bot = store.projectBotForTask
      ? store.projectBotForTask(entry.botId, threadId)
      : store.bot(entry.botId);
    if (!bot) {
      settleChatFollowups(entry.items.map((item) => item.messageId), "cancelled");
      queues.delete(threadId);
      changed();
      continue;
    }
    if (bot.busy || isBlocked?.(entry.botId, threadId, entry.items[0])) continue;
    // isBlocked can re-enter this drain; if a nested drain took this entry, it is stale.
    if (queues.get(threadId) !== entry) continue;
    const group = drainCoalesceHead(entry.items, (item) => `${coalesceIdentity(item)}\n${apart?.(entry.botId, item.sendId) ?? ""}`, (item) => item.queuedAt);
    const ids = group.map((item) => item.messageId);
    settleChatFollowups(ids, "dispatching");
    const rest = entry.items.slice(group.length);
    if (rest.length > 0) queues.set(threadId, { botId: entry.botId, items: rest });
    else queues.delete(threadId);
    changed();
    const appended: Message[] = [];
    for (const item of group) {
      appended.push(rowOf(store, threadId, item));
    }
    const last = appended.at(-1);
    if (!last) continue;
    // A blank line keeps each message its own Markdown block; otherwise a trailing attachment tag merges into the next and stops being an image.
    const prompt = group.map((item) => queuedPrompt(item, lead)).join("\n\n");
    const mentions = group.flatMap((item) => item.mentions ?? []);
    let running: void | Promise<void>;
    try {
      running = run(
        entry.botId,
        threadId,
        prompt,
        last,
        appended.map((message) => message.id),
        // One unattended line makes the turn unattended: a person's words in the group cannot re-attend a bot's own.
        group.some((item) => item.unattended === true),
        { trigger: group[0].trigger, sender: group[0].sender, peerAsk: group[0].peerAsk, origin: group[0].origin, ...(mentions.length ? { mentions } : {}) },
      );
    } catch (error) { console.warn("steer-queue: queued dispatch threw", error); running = Promise.reject(error); }
    void Promise.resolve(running).then(
      () => settleChatFollowups(ids, null),
      () => settleChatFollowups(ids, "interrupted"),
    ).catch((error) => console.warn("steer-queue: could not settle durable follow-up", error));
  }
}

/** Who sent it, provenance included: a bot's own work never merges with a person's texts, nor a spoken line with a typed one. */
function coalesceIdentity(item: QueueEntry["items"][number]): string {
  if (item.peerAsk?.incident) return "incident";
  if (item.peerAsk) return `peer:${item.peerAsk.botId}:${item.unattended === true ? "unattended" : "attended"}:${JSON.stringify(item.origin ?? null)}`;
  if (item.unattended === true) return "unattended";
  if (item.operator) return `operator:${item.operator}:${item.sender?.id ?? item.sender?.name ?? ""}`;
  const person = item.sender ? `person:${item.sender.id ?? item.sender.name}` : "person:local";
  return item.via === "call" ? `call:${item.callId ?? ""}|${person}` : person;
}

export function queuedSteeredMessage(
  botId: string,
  threadId: string,
  sendId: string,
): { id: string; text: string; queuedAt: number; replyToId?: string; reason?: SteerQueueReason; blockedBy?: "images" } | null {
  const entry = queues.get(threadId);
  if (!entry || entry.botId !== botId) return null;
  const item = entry.items.find((candidate) => candidate.sendId === sendId);
  return item ? { id: item.messageId, text: item.text, queuedAt: item.queuedAt, replyToId: item.replyToId, ...(item.reason ? { reason: item.reason } : {}), ...(item.blockedBy ? { blockedBy: item.blockedBy } : {}) } : null;
}

/** Whose waiting line this is, or null when nothing waits under that id. */
export function queuedSteerSender(botId: string, threadId: string, queueId: string): { sender?: ResolvedSender } | null {
  const item = queues.get(threadId)?.botId === botId ? queues.get(threadId)!.items.find((candidate) => candidate.messageId === queueId) : undefined;
  if (!item) return null;
  return item.sender ? { sender: item.sender } : {};
}

export function cancelSteeredMessage(botId: string, messageId: string, expectedThreadId?: string): boolean {
  for (const [threadId, entry] of queues) {
    if (entry.botId !== botId || (expectedThreadId !== undefined && threadId !== expectedThreadId)) continue;
    const items = entry.items.filter((item) => item.messageId !== messageId);
    if (items.length === entry.items.length) continue;
    settleChatFollowups([messageId], "cancelled");
    if (items.length === 0) queues.delete(threadId);
    else queues.set(threadId, { botId: entry.botId, items });
    changed();
    return true;
  }
  return false;
}

/** The entry leaves first, so a racing settle cannot also dispatch these words; the caller must restore or settle it. */
export function holdSteeredQueue(botId: string, threadId: string, queueId: string): HeldSteerQueue | null {
  const entry = queues.get(threadId);
  if (!entry || entry.botId !== botId || !entry.items.some((item) => item.messageId === queueId)) return null;
  queues.delete(threadId);
  changed();
  return { botId, threadId, items: entry.items };
}

export function restoreHeldSteeredQueue(held: HeldSteerQueue): void {
  const existing = queues.get(held.threadId);
  if (existing && existing.botId !== held.botId) throw new Error("queued task belongs to another bot");
  queues.set(held.threadId, {
    botId: held.botId,
    items: existing ? [...held.items, ...existing.items] : held.items,
  });
  changed();
}

export function settleHeldSteeredQueue(held: HeldSteerQueue): void {
  settleChatFollowups(held.items.map((item) => item.messageId), null);
}

export function _queuedCount(threadId: string): number {
  return queues.get(threadId)?.items.length ?? 0;
}
