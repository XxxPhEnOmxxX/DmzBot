// What a person writes on the web in a line of work they took over goes to who the line is with, by the messenger their
// last message came in, under the writer's name: they are told that a person answers now (spec 2026-12-27-84, section 12).
// Security invariant: whether it may leave the way out checks as it goes (messengers/gate.ts), as for a bot's answer.
import { messengerKeyOf } from "../messenger-lines.ts";
import { signedAs } from "../messengers/sign.ts";
import { serverLine, type LineLanguage } from "../server-lines.ts";
import type { Message } from "../store.ts";
import type { MessengerReplyDeps } from "./messenger-reply.ts";

export type MessengerOperatorDeps = Pick<MessengerReplyDeps, "store" | "conversationOf" | "personId" | "contact" | "enqueue"> & { language: LineLanguage };

export function createMessengerOperator({ store, conversationOf, personId, contact, enqueue, language }: MessengerOperatorDeps) {
  /** `message`: as it is in the conversation. Nothing leaves when who it is with wrote last on the web. */
  return function wrote(bot: string, threadId: string, { id, text, sender }: Message): void {
    const last = store.activePath(threadId).findLast((line) => line.role === "user" && !line.relayed && !line.peerAsk), key = messengerKeyOf(last?.sendId);
    const conversation = key === null ? null : conversationOf(key), person = last?.sender?.id === undefined ? null : personId(last.sender.id);
    if (conversation === null || (person === null && (last?.sender || !contact(threadId)))) return;
    const signed = signedAs(sender?.name ?? "") ?? serverLine(language(person ?? undefined), "server.messengers.someone");
    enqueue({ conversation, purpose: "reply", bot, ...(person === null ? {} : { person }), answering: key, signed, text, from: { thread: threadId, message: id } });
  };
}
