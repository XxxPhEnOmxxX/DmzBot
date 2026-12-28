// Where a turn's answer goes: by the messenger the last message it read came by, or nowhere but the web when that one was
// written there (L5). Only the final text and the turn's files leave. A turn that failed says so in fixed words.
import { basename } from "node:path";

import { failedTurnCause } from "../../shared/failed-turn.ts";
import { lastNonReceipt } from "../../src/lib/receipts.ts";
import { messengerKeyOf } from "../messenger-lines.ts";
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
  /** Whether this line was handed to the way out before. */
  alreadyOut(threadId: string, messageId: string): boolean;
  /** Null when it is no longer there. */
  file(path: string): { ref: string; bytes: number } | null;
  enqueue(item: OutItem): unknown;
  say(conversation: string, botId: string, what: "failed" | "stopped" | "waits"): void;
}

const KINDS = { image: "image", file: "document", audio: "audio" } as const;

export function createMessengerReply(deps: MessengerReplyDeps) {
  /** Security invariant: a line only names the conversation it came by. Whether that one is still the person's, and the
   * bot's to answer, the way out checks as the answer leaves (messengers/gate.ts). */
  function asked(threadId: string, line: Message | undefined): { conversation: string; person?: string } | null {
    const key = line && !line.peerAsk && !line.relayed ? messengerKeyOf(line.sendId) : null;
    const conversation = key === null ? null : deps.conversationOf(key), person = line?.sender?.id === undefined ? null : deps.personId(line.sender.id);
    if (conversation === null) return null;
    return person !== null ? { conversation, person } : deps.contact(threadId) && !line?.sender ? { conversation } : null;
  }

  const filesOf = (lines: readonly Message[]): OutFile[] => lines.flatMap((line) => line.attachments ?? []).flatMap((file) => {
    const found = deps.file(file.path);
    return found ? [{ ...found, kind: KINDS[file.kind], name: ("name" in file ? file.name : undefined) ?? basename(file.path), mime: file.mime }] : [];
  });

  return {
    /** The voice note made of an answer, ready after it left: it goes where the answer went. */
    noteLanded({ bot, threadId, turnId, stoppedByPerson, internal, ending }: SettledReply, note: { path: string; mime: string }): void {
      if (!turnId || ending || stoppedByPerson || internal) return;
      const path = deps.store.activePath(threadId), final = path.findLastIndex((line) => line.role === "bot" && line.kind === "text" && line.turnId === turnId);
      const from = final < 0 ? null : asked(threadId, path.slice(0, final).findLast((line) => line.role === "user")), found = from && deps.file(note.path);
      if (!from || !found) return;
      const { conversation, person } = from, files: OutFile[] = [{ ...found, kind: "audio", name: basename(note.path), mime: note.mime }];
      deps.enqueue({ conversation, purpose: "reply", bot: bot.id, ...(person === undefined ? {} : { person }), files, from: { thread: threadId, message: path[final]!.id } });
    },

    turnSettled({ bot, threadId, turnId, stoppedByPerson, internal, ending, carriesOn }: SettledReply): void {
      if (!turnId) return;
      const path = deps.store.activePath(threadId);
      const final = path.findLastIndex((line) => line.role === "bot" && line.kind === "text" && line.turnId === turnId);
      const read = final < 0 ? path : path.slice(0, final), from = asked(threadId, read.findLast((line) => line.role === "user"));
      if (!from) return;
      if (ending || stoppedByPerson) {
        // It goes on by itself, or gave way to a newer message, whose turn answers.
        const goesOn = ending?.stop?.handoffPath !== undefined || (ending?.interrupted === true && failedTurnCause(lastNonReceipt(path)?.tool?.name ?? "") === null);
        if (stoppedByPerson) deps.say(from.conversation, bot.id, "stopped");
        else if (!internal && !goesOn) {
          const say = (how: "again" | "waits" | null) => { if (how !== "again") deps.say(from.conversation, bot.id, how ?? "failed"); };
          if (carriesOn) void carriesOn.catch(() => null).then(say).catch((error: unknown) => console.error(`messengers: a notice was not handed over (${error instanceof Error ? error.name : "unknown"})`));
          else say(null);
        }
        return;
      }
      const lines = path.filter((line) => line.role === "bot" && (line.turnId === turnId || line.sentInTurn === turnId));
      const text = path[final]?.text?.trim() ? path[final]!.text! : undefined, files = filesOf(lines), message = (path[final] ?? lines.at(-1))?.id;
      if (message === undefined || (text === undefined && !files.length) || deps.alreadyOut(threadId, message)) return;
      deps.enqueue({ conversation: from.conversation, purpose: "reply", bot: bot.id, ...(from.person === undefined ? {} : { person: from.person }), ...(text === undefined ? {} : { text }), ...(files.length ? { files } : {}), from: { thread: threadId, message } });
    },
  };
}
