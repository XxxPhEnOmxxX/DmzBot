// What a bot asks a person who wrote by a messenger, asked and answered there (spec 2026-12-27-84, section 10): one
// question at a time, and the rest as a link to the web. The card is the question; this only carries it.
// Security invariants: a question goes only to where the last message its turn read came from; an answer counts for who
// wrote it, by what they may do from a messenger, and only to the question they had in front of them.
import type { StoreChange, Message, Store } from "../store.ts";
import { alreadyAnswered, messengerKeyOf } from "../messenger-lines.ts";
import { readAnswer, simpleAsk, type Answer } from "../messengers/answer-words.ts";
import type { Ask, Asks } from "../messengers/asks.ts";
import type { Received, ReceivedMessage } from "../messengers/intake.ts";
import type { Outcome, OutItem } from "../messengers/outbox.ts";
import { requestNeedsInput } from "../request-needs-input.ts";
import { isStopCommand } from "../room-holds.ts";
import { serverLine } from "../server-lines.ts";
import { liveCardKind } from "../../shared/live-approval.ts";

/** `key`: of the message the answer came in. */
export type CardAnswer = { person: string; threadId: string; requestId: string; key: string } & Answer;

export interface MessengerAsksDeps {
  asks: Asks;
  store: Pick<Store, "activePath" | "messagesFor"> & { botByThread(threadId: string): { id: string } | null | undefined };
  conversationOf(key: string): string | null;
  personId(key: string): string | null;
  /** For what was asked for in a group (messenger-group-asks.ts): who asked, and their direct conversation with the bot on
   * that channel; null when there is none, and it stays on the web. */
  aside?(thread: string, request: string): { conversation: string; person: string } | null;
  alreadyOut(thread: string, message: string): boolean;
  /** When that line of the web had left whole; null while it has not. */
  sentAt(thread: string, message: string): number | null;
  /** When the server took that message in, by its own clock; null when it has no trace of it. */
  receivedAt(key: string): number | null;
  /** The line of the web that a message of the bot in the messenger is. */
  answeredLine(conversation: string, key: string): string | null;
  enqueue(item: OutItem): string;
  onOutcome(listener: (outcome: Outcome) => void): () => void;
  /** Whether this person may answer that card from a messenger. */
  mayAnswer(person: string, threadId: string, requestId: string): boolean;
  /** Answers it as a tap on the web would. */
  answer(input: CardAnswer): Promise<{ ok: boolean; status?: number }>;
  publicUrl(): string | null;
  language(person: string): string | undefined;
}

const waits = (message: Message) => message.role === "bot" && (liveCardKind(message.card) !== null || requestNeedsInput(message));
/** Whether what the bot said since a person last wrote waits for them. What it asked before that may stay open for good. */
export const waitsNow = (path: readonly Message[]): boolean => path.slice(path.findLastIndex(({ role }) => role === "user") + 1).some(waits);

export function createMessengerAsks(deps: MessengerAsksDeps) {
  const { asks, store } = deps;
  const lineOf = ({ thread, message }: Pick<Ask, "thread" | "message">) => store.messagesFor(thread).find((line) => line.id === message);
  const guarded = (what: string, work: () => void): void => {
    try { work(); } catch (error) { console.error(`messengers: ${what} (${error instanceof Error ? error.name : "unknown"})`); }
  };

  /** The last line of a person's before that one, and whether a turn had already ended after it. */
  function readBefore(threadId: string, id: string): { line: Message | undefined; answered: boolean } {
    const path = store.activePath(threadId), end = path.findIndex((line) => line.id === id), read = path.slice(0, end < 0 ? path.length : end);
    const at = read.findLastIndex((line) => line.role === "user");
    return { line: read[at], answered: alreadyAnswered(read, at) };
  }
  /** The key of the message that a question is part of the answer to; null when its turn was begun by something else. */
  function answering(threadId: string, id: string): string | null {
    const { line, answered } = readBefore(threadId, id);
    if (lineOf({ thread: threadId, message: id })?.card?.groupRequest) return null;
    return answered ? null : messengerKeyOf(line?.sendId);
  }

  function fromWhom(threadId: string, message: Message): { conversation: string; person: string } | null {
    const line = readBefore(threadId, message.id).line;
    const key = line && !line.peerAsk && !line.relayed ? messengerKeyOf(line.sendId) : null;
    const conversation = key === null ? null : deps.conversationOf(key), person = line?.sender?.id === undefined ? null : deps.personId(line.sender.id);
    return conversation === null || person === null ? null : { conversation, person };
  }

  function onTheWeb({ thread, message, conversation, bot, person }: Omit<Ask, "request">): void {
    const link = deps.publicUrl(), language = deps.language(person);
    const text = link === null ? serverLine(language, "server.messengers.askWithoutLink") : serverLine(language, "server.messengers.askOnWeb", { link });
    deps.enqueue({ conversation, purpose: "question", bot, person, answering: answering(thread, message), text, from: { thread, message } });
  }

  /** Asks the one whose turn it is, unless it was. */
  function advance(conversation: string): void {
    for (let ask = asks.next(conversation); ask; ask = asks.next(conversation)) {
      const simple = simpleAsk(lineOf(ask)?.card);
      if (!simple) { asks.over(ask.thread, ask.request); continue; }
      if (deps.alreadyOut(ask.thread, ask.message)) return;
      const language = deps.language(ask.person), approval = simple.is === "approval";
      const choices = approval ? [serverLine(language, "server.messengers.askYes"), serverLine(language, "server.messengers.askNo")] : simple.options;
      deps.enqueue({
        conversation, purpose: "question", bot: ask.bot, person: ask.person, answering: answering(ask.thread, ask.message), text: approval ? serverLine(language, "server.messengers.askApproval", { what: simple.asks }) : simple.asks,
        ...(choices.length ? { choices } : {}), from: { thread: ask.thread, message: ask.message },
      });
      return;
    }
  }
  function over({ thread, request, conversation }: Ask): void {
    asks.over(thread, request);
    advance(conversation);
  }

  /** Once whoever wrote the card is done with it. */
  function raise(threadId: string, id: string): void {
    const message = lineOf({ thread: threadId, message: id }), bot = store.botByThread(threadId)?.id;
    if (!message || bot === undefined || !waits(message) || deps.alreadyOut(threadId, id)) return;
    const request = message.card?.requestId;
    const from = message.card?.groupRequest ? deps.aside?.(threadId, request ?? "") ?? null : fromWhom(threadId, message);
    if (!from) return;
    const ask = { thread: threadId, message: id, bot, ...from };
    if (request === undefined || !simpleAsk(message.card) || !deps.mayAnswer(from.person, threadId, request)) return onTheWeb(ask);
    // The conversation changed hands: what its last bot asked there is answered on the web.
    const current = asks.openIn(from.conversation);
    if (current && current.bot !== bot) asks.over(current.thread, current.request);
    asks.add({ ...ask, request });
    advance(from.conversation);
  }
  /** Whether `message` is said to this question, and not to another or before it was there. */
  function saidTo(ask: Ask, { key, replyTo, at }: ReceivedMessage): boolean {
    if (replyTo !== undefined) return deps.answeredLine(ask.conversation, replyTo) === ask.message;
    const sent = deps.sentAt(ask.thread, ask.message);
    if (sent === null) return false;
    // A service may date to the second. Security: the answer may be an authorisation, so what was already here before the
    // question left is never one, by our own clock and not the service's.
    const came = deps.receivedAt(key);
    return at >= sent - sent % 1000 && came !== null && came >= sent;
  }

  /** Null when it is no answer, and goes on as a message. */
  async function answered(item: Received, message: ReceivedMessage): Promise<true | null> {
    const ask = asks.openIn(item.conversation);
    if (!ask || ask.bot !== item.bot || !("person" in item.who) || item.who.person !== ask.person) return null;
    const simple = simpleAsk(lineOf(ask)?.card);
    if (!simple) { over(ask); return null; }
    // On the web too, "stop" is no answer to a question that takes any words.
    const anyWords = simple.is === "question" && !simple.options.length, answer = saidTo(ask, message) && !(anyWords && isStopCommand(message.text ?? "")) ? readAnswer(simple, message) : null;
    if (!answer) return null;
    const result = await deps.answer({ person: ask.person, threadId: ask.thread, requestId: ask.request, key: message.key, ...answer });
    // Someone answered it meanwhile, so this was said to nothing.
    if (!result.ok && !simpleAsk(lineOf(ask)?.card)) { over(ask); return null; }
    if (!result.ok) onTheWeb(ask);
    over(ask);
    return true;
  }

  const deaf = deps.onOutcome(({ state, thread, message, conversation }) => {
    if (state !== "failed" || thread === undefined) return;
    guarded("a question that did not leave was not put aside", () => {
      const ask = asks.openIn(conversation);
      if (ask && ask.thread === thread && ask.message === message) over(ask);
    });
  });
  let stopped = false;

  return {
    /** Every change of the store: a card came, or is settled, whoever settles it. */
    changed(change: StoreChange): void {
      if (stopped || (change.type !== "message" && change.type !== "message.patch")) return;
      const { threadId, message } = change;
      if (message.role !== "bot" || !(message.card || message.connector || message.secret || message.signIn)) return;
      setImmediate(() => {
        if (stopped) return;
        guarded("a question was not carried", () => {
          const now = lineOf({ thread: threadId, message: message.id });
          if (now && waits(now)) return raise(threadId, message.id);
          for (const ask of asks.all()) if (ask.thread === threadId && ask.message === message.id) over(ask);
        });
      });
    },

    /** What of this goes on as messages: null when every one of them was an answer. */
    async take(item: Received): Promise<Received | null> {
      const messages: ReceivedMessage[] = [];
      for (const message of item.messages) if (!await answered(item, message)) messages.push(message);
      if (messages.length === item.messages.length) return item;
      return messages.length || item.changes.length ? { ...item, messages } : null;
    },

    /** Whether these words are one of the answers offered by the question that this person has open there. */
    offers(conversation: string, person: string, text: string): boolean {
      const ask = asks.openIn(conversation), simple = ask?.person === person ? simpleAsk(lineOf(ask)?.card) : null;
      return simple?.is === "question" && simple.options.length > 0 && readAnswer(simple, { text, forwarded: false }) !== null;
    },

    /** What waited when the server stopped: settled meanwhile, it is over. */
    resume(): void {
      guarded("the questions were not taken up again", () => {
        for (const conversation of new Set(asks.all().map((ask) => ask.conversation))) advance(conversation);
      });
    },
    close(): void { stopped = true; deaf(); },
  };
}
export type MessengerAsks = ReturnType<typeof createMessengerAsks>;
