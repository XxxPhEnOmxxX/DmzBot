// Where a turn's answer goes: by the messenger the last message it read came by, or nowhere but the web when that one was
// written there (L5). Only the final text and the turn's files leave. A turn that failed says so in fixed words.
import { basename } from "node:path";

import { failedTurnCause } from "../../shared/failed-turn.ts";
import { lastNonReceipt } from "../../src/lib/receipts.ts";
import { alreadyAnswered, messengerKeyOf } from "../messenger-lines.ts";
import type { OutFile } from "../messengers/convert.ts";
import type { OutItem } from "../messengers/outbox.ts";
import type { Message, Store } from "../store.ts";
import type { SettledTurn } from "./reply-voice-notes.ts";

export type SettledReply = Pick<SettledTurn, "threadId" | "turnId" | "stoppedByPerson" | "internal" | "ending"> & {
  bot: { id: string };
  /** What the server does by itself about a turn that failed: sends the message `again` to another AI, or `waits` to send
   * it once its own is signed in. Null: nothing more comes. */
  carriesOn?: Promise<"again" | "waits" | null>;
};

export interface MessengerReplyDeps {
  store: Pick<Store, "activePath">;
  /** The conversation a message came in by; null when none is known by that key. */
  conversationOf(key: string): string | null;
  personId(key: string): string | null;
  /** Whether someone linked to nobody writes in this conversation: what is said to them is for no person here. */
  contact(threadId: string): boolean;
  /** The bot that has the conversation. */
  ownerOf(conversation: string): string | null;
  /** What this bot finished for a contact that another has now. `key`: of the message it goes back to. */
  finished(conversation: string, key: string, botId: string, text: string): void;
  /** Whether this line was handed to the way out before. */
  alreadyOut(threadId: string, messageId: string): boolean;
  /** Whether the bot said anything there from then on (messengers/trace.ts). */
  saidSince(conversation: string, at: number): boolean;
  /** Null when it is no longer there. */
  file(path: string): { ref: string; bytes: number } | null;
  enqueue(item: OutItem): unknown;
  say(conversation: string, botId: string, what: "failed" | "stopped" | "waits", answering: string | null): void;
}

const KINDS = { image: "image", file: "document", audio: "audio" } as const;

export function createMessengerReply(deps: MessengerReplyDeps) {
  /** Security invariant: a line only names the conversation it came by. Whether that one is still the person's, and the
   * bot's to answer, the way out checks as the answer leaves (messengers/gate.ts). */
  function asked(threadId: string, read: readonly Message[]): { conversation: string; person?: string; answering: string | null; key: string } | null {
    const at = read.findLastIndex((one) => one.role === "user"), line = read[at];
    const key = line && !line.peerAsk && !line.relayed ? messengerKeyOf(line.sendId) : null;
    const conversation = key === null ? null : deps.conversationOf(key), person = line?.sender?.id === undefined ? null : deps.personId(line.sender.id);
    if (conversation === null) return null;
    const to = { conversation, answering: alreadyAnswered(read, at) ? null : key, key: key! };
    return person !== null ? { ...to, person } : deps.contact(threadId) && !line?.sender ? to : null;
  }

  const filesOf = (lines: readonly Message[]): OutFile[] => lines.flatMap((line) => line.attachments ?? []).flatMap((file) => {
    const found = deps.file(file.path);
    return found ? [{ ...found, kind: KINDS[file.kind], name: ("name" in file ? file.name : undefined) ?? basename(file.path), mime: file.mime }] : [];
  });

  const hand = {
    /** The voice note made of an answer, ready after it left: it goes where the answer went. */
    noteLanded({ bot, threadId, turnId, stoppedByPerson, internal, ending }: SettledReply, note: { path: string; mime: string }): void {
      if (!turnId || ending || stoppedByPerson || internal) return;
      const path = deps.store.activePath(threadId), final = path.findLastIndex((line) => line.role === "bot" && line.kind === "text" && line.turnId === turnId);
      const from = final < 0 ? null : asked(threadId, path.slice(0, final)), found = from && deps.file(note.path);
      if (!from || !found) return;
      const { key: _key, ...where } = from, files: OutFile[] = [{ ...found, kind: "audio", name: basename(note.path), mime: note.mime }];
      deps.enqueue({ ...where, purpose: "reply", bot: bot.id, files, from: { thread: threadId, message: path[final]!.id } });
    },

    turnSettled({ bot, threadId, turnId, stoppedByPerson, internal, ending, carriesOn }: SettledReply): void {
      if (!turnId) return;
      const path = deps.store.activePath(threadId);
      const final = path.findLastIndex((line) => line.role === "bot" && line.kind === "text" && line.turnId === turnId);
      const read = final < 0 ? path : path.slice(0, final), from = asked(threadId, read);
      if (!from) return;
      if (ending || stoppedByPerson) {
        // It goes on by itself, or gave way to a newer message, whose turn answers.
        const goesOn = ending?.stop?.handoffPath !== undefined || (ending?.interrupted === true && failedTurnCause(lastNonReceipt(path)?.tool?.name ?? "") === null);
        if (stoppedByPerson) deps.say(from.conversation, bot.id, "stopped", from.answering);
        else if (!internal && !goesOn) {
          const say = (how: "again" | "waits" | null) => { if (how !== "again") deps.say(from.conversation, bot.id, how ?? "failed", from.answering); };
          if (carriesOn) void carriesOn.catch(() => null).then(say).catch((error: unknown) => console.error(`messengers: a notice was not handed over (${error instanceof Error ? error.name : "unknown"})`));
          else say(null);
        }
        return;
      }
      const lines = path.filter((line) => line.role === "bot" && (line.turnId === turnId || line.sentInTurn === turnId));
      const text = path[final]?.text?.trim() ? path[final]!.text! : undefined, files = filesOf(lines), message = (path[final] ?? lines.at(-1))?.id;
      if (message === undefined || (text === undefined && !files.length) || deps.alreadyOut(threadId, message)) return;
      const { key, ...where } = from;
      // It answered them before it passed them on, so this is what the work it had handed on came to.
      if (where.person === undefined && where.answering === null && deps.ownerOf(where.conversation) !== bot.id) {
        if (text !== undefined) deps.finished(where.conversation, key, bot.id, text);
        return;
      }
      deps.enqueue({ ...where, purpose: "reply", bot: bot.id, ...(text === undefined ? {} : { text }), ...(files.length ? { files } : {}), from: { thread: threadId, message } });
    },
  };
  return {
    ...hand,
    /** The answer of the last turn that ended in this conversation, when the server stopped before handing it over. */
    takeUp(bot: { id: string }, threadId: string): void {
      const path = deps.store.activePath(threadId), at = path.findLastIndex((line) => line.role === "bot" && line.kind === "text" && line.turnTerminal === true), final = path[at];
      if (!final?.turnId || final.turnSucceeded !== true) return;
      const from = asked(threadId, path.slice(0, at));
      if (from && !deps.saidSince(from.conversation, final.at)) hand.turnSettled({ bot, threadId, turnId: final.turnId, stoppedByPerson: false, internal: false });
    },
  };
}
