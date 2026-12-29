// What a person writes on the web in a line of work they took over goes to who the line is with, by the messenger their
// last message came in, under the writer's name: they are told that a person answers now (spec 2026-12-27-84, section 12).
// Security invariant: whether it may leave the way out checks as it goes (messengers/gate.ts), as for a bot's answer.
import type { LineOut } from "../../shared/work-lines.ts";
import { messengerKeyOf } from "../messenger-lines.ts";
import { signedAs } from "../messengers/sign.ts";
import type { LeftAs } from "../messengers/trace.ts";
import { serverLine, type LineLanguage } from "../server-lines.ts";
import type { Message } from "../store.ts";
import { isReply } from "./line-reply.ts";
import type { MessengerReplyDeps } from "./messenger-reply.ts";

export type MessengerOperatorDeps = Pick<MessengerReplyDeps, "store" | "conversationOf" | "personId" | "contact" | "enqueue"> & {
  /** The group this conversation is with; null when it is not one's. */
  groupOf(threadId: string): string | null;
  language: LineLanguage; leftAs(thread: string, message: string): LeftAs | null };

/** What left is remembered for this long (messengers/outbox.ts). */
const REMEMBERED_MS = 30 * 86_400_000;

export function createMessengerOperator({ store, conversationOf, personId, contact, groupOf, enqueue, language, leftAs }: MessengerOperatorDeps) {
  /** Where they wrote from last, of these lines. */
  function wayTo(threadId: string, lines: readonly Message[]): { conversation: string; person: string | null; key: string | null } | "web" | null {
    const last = lines.findLast((line) => line.role === "user" && !line.relayed && !line.peerAsk), key = messengerKeyOf(last?.sendId), group = groupOf(threadId);
    // Everyone there reads it, whoever called last, and nobody writes there from the web.
    if (group !== null) return { conversation: group, person: null, key };
    if (last && key === null) return "web";
    const conversation = key === null ? null : conversationOf(key), person = last?.sender?.id === undefined ? null : personId(last.sender.id);
    return conversation === null || (person === null && (last?.sender || !contact(threadId))) ? null : { conversation, person, key };
  }

  /** `message`: as it is in the conversation. Nothing leaves when who it is with wrote last on the web. */
  function wrote(bot: string, threadId: string, { id, text, sender }: Message): void {
    const to = wayTo(threadId, store.activePath(threadId));
    if (to === null || to === "web") return;
    const { conversation, person, key } = to;
    const signed = signedAs(sender?.name ?? "") ?? serverLine(language(person ?? undefined), "server.messengers.someone");
    enqueue({ conversation, purpose: "reply", bot, ...(person === null ? {} : { person }), answering: key, signed, text, from: { thread: threadId, message: id } });
  }

  /** Null: it is not known, or was never for them. */
  function outOf(threadId: string, message: Message): LineOut | null {
    if (message.operator !== "person") return null;
    const left = leftAs(threadId, message.id);
    if (left || !isReply(message) || Date.now() - message.at > REMEMBERED_MS) return left;
    const path = store.activePath(threadId), at = path.findIndex(({ id }) => id === message.id), to = wayTo(threadId, at < 0 ? path : path.slice(0, at));
    return to === "web" ? { is: "web" } : { is: "failed", why: to === null ? "nowhere" : "not-sent" };
  }
  return { wrote, outOf };
}
