// The questions a channel's bots leave with a person: each one open in a subject's conversation gets the time the channel
// gives it, and with nobody's answer by then it is withdrawn and becomes an event of the subject. The channels' file has
// the time and how far that went; the card in the conversation shows it, and a turn still waiting on it is stopped.
import { liveCardKind } from "../../shared/live-approval.ts";
import { openQuestions, personWrote, type PersonWait } from "../../shared/person-wait.ts";
import type { OptionCardData } from "../../shared/wire.ts";
import type { OpenQuestion } from "../event-channels/questions.ts";
import type { Emitted } from "../event-channels/signal-contract.ts";
import { serverSignal } from "../event-channels/signals.ts";
import type { Channel, EventChannels } from "../event-channels/store.ts";
import type { RoutineRun } from "../routines.ts";
import type { Message, Store, StoreChange } from "../store.ts";

const MINUTE_MS = 60_000;
/** The event could not be written: asked again then. */
const RETRY_MS = MINUTE_MS;
const OVER = new Set<RoutineRun["status"]>(["completed", "failed", "missed", "cancelled"]);
const NOBODY_ANSWERED = "Nobody answered its question in time", NOT_ASKED_ANY_MORE = "Its question was withdrawn: the subject went on without it";
const nameOf = (error: unknown): string => (error instanceof Error ? error.name : "error");
const keyOf = ({ thread, id }: Pick<OpenQuestion, "thread" | "id">): string => `${thread} ${id}`;

/** What the server lends for it. */
export interface QuestionHost {
  store: Pick<Store, "activePath" | "messagesFor" | "patchMessage" | "onChange">;
  /** The turn running in this conversation waits on this request. */
  waits(threadId: string, requestId: string): boolean;
  /** Stops a turn no run of the channel has: one a person started in the conversation. */
  stopTurn(botId: string, threadId: string): Promise<unknown>;
}

export interface UnansweredDeps extends QuestionHost {
  channels: Pick<EventChannels, "get" | "revisions" | "contentAt" | "conversations" | "questions" | "expire">;
  runs: { cancelRun(id: string, reason: string): Promise<unknown>; runById(id: string): Pick<RoutineRun, "status" | "asked" | "retried"> | undefined };
  /** Its event went in. */
  expired(question: OpenQuestion, emitted: Emitted): void;
  /** The last question of a conversation is gone, and no turn of the channel runs there. */
  free(threadId: string): void;
  /** `nextAt` may be earlier now. */
  changed(): void;
}

/** The turn a channel's run has, or last had, in a conversation. `left`: in it the bot gave the subject to another
 * destination, or closed it. */
interface Turn { run: string; bot: string; channel: string; subject: string; slot: string; left?: true }

/** Whether this channel withdraws what nobody answers. */
export function withdrawsQuestions(channels: Pick<EventChannels, "get">, id: string): boolean {
  const channel = channels.get(id);
  return channel !== null && serverSignal(channel.flow, "unanswered") !== null;
}

export function createUnanswered({ channels, runs, store, waits, stopTurn, expired, free, changed }: UnansweredDeps) {
  const { conversations, questions } = channels;
  const turns = new Map<string, Turn>();
  /** Those being settled now, so nothing else settles them too. */
  const settling = new Set<string>();
  let stopped = false, retryAt: number | null = null;

  const live = (run: string | null | undefined): boolean => { const found = run ? runs.runById(run) : undefined; return found !== undefined && !OVER.has(found.status); };
  const messageOf = ({ thread, id }: Pick<OpenQuestion, "thread" | "id">): Message | undefined => store.messagesFor(thread).find((message) => message.id === id);

  /** The wait in force when it was asked: a later change is for the questions after it. */
  function waitMs(channel: Channel, askedAt: number): number | null {
    const then = channels.revisions(channel.id).filter(({ at }) => at <= askedAt).reduce((last, { number }) => Math.max(last, number), 0);
    const flow = then === channel.revision ? channel.flow : channels.contentAt(channel.id, then)?.flow;
    const signal = flow && serverSignal(flow, "unanswered");
    return signal ? (signal.options.afterMinutes as number) * MINUTE_MS : null;
  }

  function register(thread: string, wait: PersonWait, bot: string, channel: Channel, subject: string): boolean {
    const after = waitMs(channel, wait.at), turn = turns.get(thread), slot = turn?.slot ?? conversations.slotOf(thread);
    if (after === null || slot === null) return false;
    questions.open({ thread, id: wait.messageId, channel: channel.id, subject, slot, bot, run: live(turn?.run) ? turn!.run : null, dueAt: wait.at + after });
    return true;
  }

  /** Makes the file say what the conversation shows: a new question gets its time, and one answered, by tap or in words,
   * leaves without an event. */
  function look(thread: string): void {
    const rows = questions.of(thread), about = conversations.about(thread), turn = turns.get(thread);
    const channel = about && channels.get(about.channel), subject = about?.subject ?? turn?.subject;
    const declared = channel && serverSignal(channel.flow, "unanswered") !== null, left = turn?.left === true && withdrawsQuestions(channels, turn.channel);
    if (!rows.length && !declared && !left) return;
    const open = openQuestions(store.activePath(thread)), asked = new Set(open.map(({ messageId }) => messageId)), kept = new Set(rows.map(({ id }) => id));
    let gone = false;
    for (const row of rows) {
      // One that shows as expired still owes its event.
      if (settling.has(keyOf(row)) || (asked.has(row.id) ? declared !== false : messageOf(row)?.card?.expired)) continue;
      gone = questions.drop(thread, row.id) || gone;
    }
    if (gone) leave(thread);
    const fresh = open.filter(({ messageId }) => !kept.has(messageId));
    if (!fresh.length) return;
    if (left) { for (const { messageId: id } of fresh) if (!settling.has(keyOf({ thread, id }))) void withdraw({ ...turn!, thread, id, dueAt: 0 }); return; }
    const bot = turn?.bot ?? (channel && conversations.of(channel.id).find((one) => one.thread === thread)?.bot);
    if (!declared || !channel || !subject || !bot) return;
    if (fresh.map((wait) => register(thread, wait, bot, channel, subject)).some(Boolean)) changed();
  }

  function leave(thread: string): void {
    if (!questions.of(thread).length && !live(turns.get(thread)?.run)) free(thread);
  }

  /** Ends the turn that waits on it. A cancelled run is no failure. */
  async function release({ thread, bot, run: asker }: OpenQuestion, card: OptionCardData | undefined, why: string): Promise<void> {
    const request = card?.requestId;
    if (request === undefined) return;
    const waiting = waits(thread, request);
    for (const id of new Set([asker, turns.get(thread)?.run])) {
      const run = id ? runs.runById(id) : undefined;
      if (!id || !run || OVER.has(run.status)) continue;
      const asks = run.asked && [run.asked, ...(run.asked.pending ?? [])].some(({ requestId }) => requestId === request);
      // A restart cut its turn while it waited on this, and it is to start over.
      const cut = id === asker && run.status === "queued" && run.retried === "restarted";
      if (asks || cut || (waiting && run.asked)) { await runs.cancelRun(id, why); return; }
    }
    if (waiting) await stopTurn(bot, thread);
  }

  /** Settles one alone, once. What fails stays in the file and is asked for again. */
  async function settle(question: OpenQuestion, work: () => Promise<void>): Promise<void> {
    const key = keyOf(question);
    settling.add(key);
    try { await work(); }
    catch (error) {
      console.error(`event channels: a question of ${question.channel} is still to be withdrawn (${nameOf(error)})`);
      retryAt = Date.now() + RETRY_MS;
      if (!stopped) changed();
    } finally { settling.delete(key); }
  }

  /** Out of the conversation with no event. */
  async function takeOut(question: OpenQuestion): Promise<void> {
    const message = messageOf(question);
    if (message?.card && liveCardKind(message.card) === "question") store.patchMessage(question.thread, question.id, { card: { ...message.card, answered: "unavailable", dismissed: true } });
    await release(question, message?.card, NOT_ASKED_ANY_MORE);
    if (stopped) return;
    questions.drop(question.thread, question.id);
    leave(question.thread);
  }

  const withdraw = (question: OpenQuestion): Promise<void> => settle(question, async () => {
    // It may come from a change the store is still telling of.
    await Promise.resolve();
    if (!stopped) await takeOut(question);
  });

  /** Its time is up, and the file says so already: a stop at any point from here on starts it over. */
  const expire = (question: OpenQuestion): Promise<void> => settle(question, async () => {
    const { thread, id } = question, message = messageOf(question);
    if (!message?.card?.expired) {
      const answered = !openQuestions(store.activePath(thread)).some(({ messageId }) => messageId === id);
      if (answered || !withdrawsQuestions(channels, question.channel)) { questions.drop(thread, id); leave(thread); return; }
      if (!conversations.about(thread)) return takeOut(question);
      store.patchMessage(thread, id, { card: { ...message!.card!, expired: true } });
    }
    await release(question, message?.card, NOBODY_ANSWERED);
    if (stopped) return;
    const emitted = channels.expire(question);
    // Withdrawn meanwhile, since its turn failed first or the subject went elsewhere; or a pause or a silence came in
    // between, and then it stays for when that ends.
    if (!emitted) return questions.withdrawn().some((one) => keyOf(one) === keyOf(question)) ? takeOut(question) : undefined;
    expired(question, emitted);
    leave(thread);
  });

  function safely(thread: string): void {
    if (stopped) return;
    try { look(thread); } catch (error) { console.error(`event channels: could not look at the questions of a conversation (${nameOf(error)})`); }
  }

  const forget = store.onChange((change: StoreChange) => {
    if (change.type === "message" ? change.message.kind === "options" || personWrote(change.message) : change.type === "message.patch" ? change.message.kind === "options" : change.type === "thread") safely((change as { threadId: string }).threadId);
    else if (change.type === "thread.deleted" && !stopped) {
      turns.delete(change.threadId);
      for (const { thread, id } of questions.of(change.threadId)) questions.drop(thread, id);
    }
  });

  /** The run does its work over, and asks again what it still needs. */
  function overAgain(thread: string, run: string): void {
    for (const one of questions.of(thread)) if (one.run === run && !settling.has(keyOf(one))) void withdraw(one);
  }

  return {
    /** What a stop left behind. */
    start(): void { for (const { thread } of conversations.live()) safely(thread); },
    /** Settles what is due and what was withdrawn. */
    pass(): void {
      if (stopped) return;
      if (retryAt !== null && retryAt <= Date.now()) retryAt = null;
      // Stopping the run of one tells of its end, which comes back here for the next.
      for (const one of questions.withdrawn()) if (!settling.has(keyOf(one))) void withdraw(one);
      for (const one of questions.take(Date.now())) if (!settling.has(keyOf(one))) void expire(one);
    },
    nextAt: (): number | null => { const next = questions.next(); return retryAt === null ? next : Math.min(retryAt, next ?? Infinity); },
    turnStarted(thread: string, turn: Turn): void { overAgain(thread, turn.run); turns.set(thread, turn); },
    /** A try failed and another comes. One a restart cut may have waited on the question: it has its time until the turn starts. */
    triesAgain({ id, threadId, retried }: Pick<RoutineRun, "id" | "threadId" | "retried">): void { if (threadId && retried !== undefined && retried !== "restarted") overAgain(threadId, id); },
    /** The bot of this subject's turn gave it away or closed it: what it still asks there is nobody's. */
    subjectLeft(channel: string, subject: string, slot: string | null): void {
      for (const turn of turns.values()) if (turn.channel === channel && turn.subject === subject && turn.slot !== slot && live(turn.run)) turn.left = true;
    },
    /** After all that the end of a turn brings, a card it leaves included. */
    turnOver(thread: string): void { if (turns.get(thread)?.left) turns.delete(thread); },
    /** The conversation ended: the subject is in another, or closed. */
    conversationEnded(thread: string): void {
      if (stopped) return;
      for (const one of questions.of(thread)) if (!settling.has(keyOf(one))) void withdraw(one);
      if (!live(turns.get(thread)?.run)) turns.delete(thread);
    },
    stop(): void { stopped = true; forget(); },
  };
}

export type Unanswered = ReturnType<typeof createUnanswered>;
