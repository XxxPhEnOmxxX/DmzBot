// Where a turn's answer goes: by the messenger the last message it read came by, or nowhere but the web when that one was
// written there (L5). Only the final text of an answer and the turn's files leave. A turn that failed says so in fixed words.
import { basename } from "node:path";

import { failedTurnCause } from "../../shared/failed-turn.ts";
import { lastNonReceipt } from "../../src/lib/receipts.ts";
import { alreadyAnswered, messengerKeyOf } from "../messenger-lines.ts";
import type { HandoffView } from "../coordinator.ts";
import type { OutFile } from "../messengers/convert.ts";
import type { OutItem } from "../messengers/outbox.ts";
import type { Message, Store } from "../store.ts";
import type { OwnStart } from "./messenger-own-start.ts";
import type { SettledTurn } from "./reply-voice-notes.ts";

export type SettledReply = Pick<SettledTurn, "threadId" | "turnId" | "stoppedByPerson" | "internal" | "ending"> & {
  bot: { id: string };
  /** What the server does by itself about a turn that failed: sends the message `again` to another AI, or `waits` to send
   * it once its own is signed in. Null: nothing more comes. */
  carriesOn?: Promise<"again" | "waits" | null>;
};

/** An answer that ended with the turn still going on. `read`: how many of the messages that came while it ran the engine
 * had read by then. `waiting`: how many it had not. */
export type EndedAnswer = Pick<SettledTurn, "threadId" | "turnId"> & { bot: { id: string }; read: number; waiting: number };

export interface MessengerReplyDeps {
  store: Pick<Store, "activePath">;
  /** The conversation a message came in by; null when none is known by that key. */
  conversationOf(key: string): string | null;
  /** The text as it may be said there (messenger-group-host.ts). */
  answeredInGroup?(conversation: string, text: string): string;
  /** The service's own id of the message this one answers, in a group. */
  quotesOf(key: string): string | undefined;
  personId(key: string): string | null;
  /** Whether someone linked to nobody writes in this conversation: what is said to them is for no person here. */
  contact(threadId: string): boolean;
  /** The bot that has the conversation; undefined for a group, which is no bot's own and is not passed on. */
  ownerOf(conversation: string): string | null | undefined;
  /** What this bot finished for a contact that another has now. `key`: of the message it goes back to. `failed`: some or all of it did not get done; with no text, told once however often it is said here. */
  finished(conversation: string, key: string, botId: string, text: string, failed: boolean): void;
  /** Whether some of what the turn now ending there had handed on did not get done. */
  undone(botId: string, threadId: string): boolean;
  /** Whether this line was handed to the way out before. */
  alreadyOut(threadId: string, messageId: string): boolean;
  /** Whether the bot said anything there from then on (messengers/trace.ts). */
  saidSince(conversation: string, at: number): boolean;
  /** Whether an answer was handed to the way out there from then on. */
  repliedSince(conversation: string, at: number): boolean;
  /** Null when it is no longer there. */
  file(path: string): { ref: string; bytes: number } | null;
  enqueue(item: OutItem): unknown;
  /** What leaves in place of what the model wrote there: undefined, its words; null, nothing (messenger-matter.ts). */
  instead?(threadId: string, botId: string): string | null | undefined;
  say(conversation: string, botId: string, what: "failed" | "stopped" | "waits", answering: string | null): void;
  /** What a turn the server woke says to someone (messenger-own-start.ts). Absent: none is woken. */
  own?: Pick<OwnStart, "woken" | "older" | "toContact">;
  now?(): number;
}

/** What one message of someone outside gives the right to: the notice and one result, for a day. */
const ANSWERS = 2, ANSWERED_FOR_MS = 24 * 60 * 60_000;

/** Whether the answers to the line at `at` are used up, the turn `turnId` aside. A turn is one, however much it said.
 * Security invariant: an age that cannot be told is past. */
function spent(read: readonly Message[], at: number, turnId: string | undefined, now: number): boolean {
  if (!(now - read[at]!.at <= ANSWERED_FOR_MS)) return true;
  const said = read.slice(at + 1).filter((line) => line.role === "bot" && line.kind === "text" && (line.text?.trim() || line.attachments?.length))
    .map((line) => line.sentInTurn ?? line.turnId ?? line.id);
  return new Set(said.filter((one) => turnId === undefined || one !== turnId)).size >= ANSWERS;
}

const KINDS = { image: "image", file: "document", audio: "audio" } as const;

/** Whether some of the work a turn handed on, oldest first, did not get done, nor by the same bot when asked again. */
export const undoneAmong = (work: readonly Pick<HandoffView, "botId" | "status" | "reply">[]): boolean => work.some(({ botId, status, reply }, at) =>
  reply !== "none" && (status === "failed" || status === "cancelled") && !work.slice(at + 1).some((later) => later.botId === botId && later.status === "completed"));

export const outFiles = (lines: readonly Message[], open: MessengerReplyDeps["file"]): OutFile[] => lines.flatMap((line) => line.attachments ?? []).flatMap((file) => {
  const found = open(file.path);
  return found ? [{ ...found, kind: KINDS[file.kind], name: ("name" in file ? file.name : undefined) ?? basename(file.path), mime: file.mime }] : [];
});

export function createMessengerReply(deps: MessengerReplyDeps) {
  /** Security invariant: a line only names the conversation it came by. Whether that one is still the person's, and the
   * bot's to answer, the way out checks as the answer leaves (messengers/gate.ts). */
  function asked(threadId: string, read: readonly Message[], turnId?: string): { conversation: string; person?: string; answering: string | null; key: string; spent?: true } | null {
    const at = read.findLastIndex((one) => one.role === "user"), line = read[at];
    const key = line && !line.peerAsk && !line.relayed ? messengerKeyOf(line.sendId) : null;
    const conversation = key === null ? null : deps.conversationOf(key), person = line?.sender?.id === undefined ? null : deps.personId(line.sender.id);
    if (conversation === null) return null;
    const to = { conversation, answering: alreadyAnswered(read, at) || deps.own?.older(threadId, line!.at) ? null : key, key: key! };
    if (person !== null) return { ...to, person };
    if (!deps.contact(threadId) || line?.sender) return null;
    // A group is no contact's own conversation.
    return deps.ownerOf(conversation) !== undefined && spent(read, at, turnId, deps.now?.() ?? Date.now()) ? { ...to, spent: true } : to;
  }

  /** The other messengers by which the person who is answered wrote what this answer also answers, each with the newest of
   * those messages. Security invariant: only a direct conversation of that same person with this bot, and only for what is
   * said in one: a group is read by others. */
  function alsoAsked(read: readonly Message[], from: NonNullable<ReturnType<typeof asked>>, botId: string, turnId: string): { conversation: string; key: string }[] {
    if (from.person === undefined || from.answering === null || deps.ownerOf(from.conversation) !== botId) return [];
    const found = new Map<string, string>();
    for (const line of read.slice(read.findLastIndex((one) => one.turnTerminal === true && one.turnId !== turnId) + 1)) {
      const key = line.role === "user" && !line.peerAsk && !line.relayed ? messengerKeyOf(line.sendId) : null, conversation = key === null ? null : deps.conversationOf(key);
      if (key === null || conversation === null || conversation === from.conversation || line.sender?.id === undefined || deps.personId(line.sender.id) !== from.person) continue;
      if (deps.ownerOf(conversation) === botId && !deps.repliedSince(conversation, line.at)) found.set(conversation, key);
    }
    return [...found].map(([conversation, key]) => ({ conversation, key }));
  }

  /** What the turn said and attached since an answer of it that already ended. */
  const ofTurn = (path: readonly Message[], turnId: string): Message[] =>
    path.slice(path.findLastIndex((line) => line.turnId === turnId && line.answerEnded === true) + 1).filter((line) => line.role === "bot" && (line.turnId === turnId || line.sentInTurn === turnId));
  /** Where the turn's last words are, -1 when it said none since an answer of it that already ended. */
  const lastText = (path: readonly Message[], turnId: string): number => {
    const at = path.findLastIndex((line) => line.role === "bot" && line.kind === "text" && line.turnId === turnId);
    return path[at]?.answerEnded ? -1 : at;
  };
  const filesOf = (lines: readonly Message[]): OutFile[] => outFiles(lines, deps.file);

  const anothers = (conversation: string, botId: string): boolean => { const owner = deps.ownerOf(conversation); return owner !== undefined && owner !== botId; };
  /** The bot answered them before it passed them on, so what ends now is the work it had handed on. */
  const passedOn = (from: NonNullable<ReturnType<typeof asked>>, botId: string) => from.person === undefined && from.answering === null && anothers(from.conversation, botId);
  /** Security invariant (2026-12-27-97, section 2): in a turn the server woke, what nobody there wrote to begin is no
   * answer, nor is what comes past the answers a contact's message gives the right to. It is something the bot starts, with
   * the rule of a start, and in a group it is nothing. */
  const started = (from: NonNullable<ReturnType<typeof asked>>, threadId: string): boolean => from.spent === true || (from.answering === null && deps.own?.woken(threadId) === true);
  /** A turn cut short and the request it belonged to both end, and either may come again after a restart. */
  const sayLost = (from: NonNullable<ReturnType<typeof asked>>, botId: string): void => { deps.finished(from.conversation, from.key, botId, "", true); };

  /** What a turn says there, once: the text of the line at `final`, and the files of `lines`. */
  function deliver(bot: { id: string }, threadId: string, from: NonNullable<ReturnType<typeof asked>>, final: Message | undefined, lines: readonly Message[], also: readonly { conversation: string; key: string }[]): void {
    const fixed = deps.instead?.(threadId, bot.id);
    if (fixed === null) return;
    const written = fixed ?? (final?.text?.trim() ? final.text : undefined), files = fixed === undefined ? filesOf(lines) : [], message = (final ?? lines.at(-1))?.id;
    if (message === undefined || (written === undefined && !files.length) || deps.alreadyOut(threadId, message)) return;
    const { key, spent: _spent, ...where } = from, quotes = deps.quotesOf(key);
    if (passedOn(from, bot.id)) {
      if (written !== undefined) deps.finished(where.conversation, key, bot.id, written, deps.undone(bot.id, threadId));
      return;
    }
    if (started(from, threadId)) {
      // To a person it goes as everything nobody asked for does (unasked); a group has no way to take it yet (96).
      if (from.person === undefined && deps.ownerOf(where.conversation) !== undefined) deps.own?.toContact({ conversation: where.conversation, bot: bot.id, threadId, message, ...(written === undefined ? {} : { text: written.trim() }), ...(files.length ? { files } : {}) });
      return;
    }
    const text = written === undefined ? undefined : (deps.answeredInGroup?.(where.conversation, written) ?? written).trim() || undefined;
    if (text === undefined && !files.length) return;
    deps.enqueue({ ...where, purpose: "reply", bot: bot.id, ...(quotes === undefined ? {} : { quotes }), ...(text === undefined ? {} : { text }), ...(files.length ? { files } : {}), from: { thread: threadId, message } });
    for (const { conversation, key: theirs } of also) {
      const quoted = deps.quotesOf(theirs);
      deps.enqueue({ ...where, conversation, answering: theirs, purpose: "reply", bot: bot.id, ...(quoted === undefined ? {} : { quotes: quoted }), ...(text === undefined ? {} : { text }), ...(files.length ? { files } : {}), from: { thread: threadId, message } });
    }
  }

  const conversationAt = (line: Message | undefined): string | null => { const key = messengerKeyOf(line?.sendId); return key === null ? null : deps.conversationOf(key); };

  const hand = {
    /** Sends an answer while newer messages wait for theirs, and returns its line, for the caller to mark `answerEnded`.
     * Security invariant: it goes to whoever wrote the last message it read. When that cannot be told, it goes only where
     * every message of the turn came by; otherwise null, and it stays on the web. */
    answerEnded({ bot, threadId, turnId, read, waiting }: EndedAnswer): string | null {
      if (!turnId) return null;
      const path = deps.store.activePath(threadId), final = lastText(path, turnId), line = path[final];
      if (!line) return null;
      const begun = Math.max(path.findIndex((one) => one.id === line.requestMessageId), path.findLastIndex((one) => one.turnTerminal === true));
      const joined = path.flatMap((one, at) => (at > begun && one.role === "user" && one.steered ? [at] : []));
      if (joined.length !== read + waiting) {
        const first = path.slice(0, joined[0] ?? final).findLast((one) => one.role === "user");
        if (new Set([first, ...joined.map((at) => path[at])].map(conversationAt)).size > 1) return null;
      }
      const unread = new Set(joined.slice(read)), before = path.slice(0, final).filter((_one, at) => !unread.has(at)), from = asked(threadId, before, turnId);
      if (from) deliver(bot, threadId, from, line, ofTurn(path.slice(0, final + 1), turnId), alsoAsked(before, from, bot.id, turnId));
      return line.id;
    },

    /** The voice note made of an answer, ready after it left: it goes where the answer went. */
    noteLanded({ bot, threadId, turnId, stoppedByPerson, internal, ending }: SettledReply, note: { path: string; mime: string }): void {
      if (!turnId || ending || stoppedByPerson || internal) return;
      const path = deps.store.activePath(threadId), final = path.findLastIndex((line) => line.role === "bot" && line.kind === "text" && line.turnId === turnId);
      const from = final < 0 ? null : asked(threadId, path.slice(0, final), turnId), found = from && deps.file(note.path);
      if (!from || !found || started(from, threadId) || deps.instead?.(threadId, bot.id) !== undefined) return;
      const { key: _key, spent: _spent, ...where } = from, files: OutFile[] = [{ ...found, kind: "audio", name: basename(note.path), mime: note.mime }];
      deps.enqueue({ ...where, purpose: "reply", bot: bot.id, files, from: { thread: threadId, message: path[final]!.id } });
    },

    turnSettled({ bot, threadId, turnId, stoppedByPerson, internal, ending, carriesOn }: SettledReply): void {
      if (!turnId) return;
      const path = deps.store.activePath(threadId);
      const final = lastText(path, turnId);
      const read = final < 0 ? path : path.slice(0, final), from = asked(threadId, read, turnId);
      if (!from) return;
      if (ending || stoppedByPerson) {
        // It goes on by itself, or gave way to a newer message, whose turn answers.
        const goesOn = ending?.stop?.handoffPath !== undefined || (ending?.interrupted === true && failedTurnCause(lastNonReceipt(path)?.tool?.name ?? "") === null);
        const end = (what: "failed" | "stopped" | "waits") => { if (passedOn(from, bot.id)) sayLost(from, bot.id); else if (!started(from, threadId)) deps.say(from.conversation, bot.id, what, from.answering); };
        if (stoppedByPerson) end("stopped");
        else if (!goesOn && (!internal || passedOn(from, bot.id))) {
          const say = (how: "again" | "waits" | null) => { if (how !== "again") end(how ?? "failed"); };
          if (carriesOn) void carriesOn.catch(() => null).then(say).catch((error: unknown) => console.error(`messengers: a notice was not handed over (${error instanceof Error ? error.name : "unknown"})`));
          else say(null);
        }
        return;
      }
      deliver(bot, threadId, from, path[final], ofTurn(path, turnId), alsoAsked(read, from, bot.id, turnId));
    },
  };
  return {
    ...hand,
    /** Who waits for the turn that runs there, and by which message; null when it answers nobody in a messenger. */
    answered(threadId: string): { conversation: string; person?: string; answering: string } | null {
      const { key: _key, spent: _spent, answering = null, ...where } = asked(threadId, deps.store.activePath(threadId)) ?? { key: "", conversation: "" };
      return answering === null ? null : { ...where, answering };
    },
    /** What a turn said last, when it answers nobody in a messenger and it ended well: nothing above takes it anywhere.
     * `wrote`: where the person it may be told to wrote from, when their last message came by a messenger. */
    unasked(threadId: string, turnId: string): { line: Message; wrote?: { conversation: string; person: string } } | null {
      const path = deps.store.activePath(threadId), final = path.findLastIndex((line) => line.role === "bot" && line.kind === "text" && line.turnId === turnId);
      if (final < 0) return null;
      const from = asked(threadId, path.slice(0, final), turnId);
      if (!from) return { line: path[final]! };
      if (from.person === undefined || !started(from, threadId) || deps.ownerOf(from.conversation) === undefined) return null;
      return { line: path[final]!, wrote: { conversation: from.conversation, person: from.person } };
    },
    /** Work this conversation had handed on is over, with no turn there to read what came of it. */
    workLost(bot: { id: string }, threadId: string): void {
      const from = asked(threadId, deps.store.activePath(threadId));
      if (from && from.person === undefined && anothers(from.conversation, bot.id)) sayLost(from, bot.id);
    },
    /** The answer of the last turn that ended in this conversation, when the server stopped before handing it over. */
    takeUp(bot: { id: string }, threadId: string): void {
      const path = deps.store.activePath(threadId), at = path.findLastIndex((line) => line.role === "bot" && line.kind === "text" && line.turnTerminal === true), final = path[at];
      if (!final?.turnId || final.turnSucceeded !== true) return;
      const from = asked(threadId, path.slice(0, at));
      if (from && !deps.saidSince(from.conversation, final.at)) hand.turnSettled({ bot, threadId, turnId: final.turnId, stoppedByPerson: false, internal: false });
    },
  };
}
