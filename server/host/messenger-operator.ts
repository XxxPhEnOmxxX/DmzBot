// What a person writes on the web in a line of work they took over goes to who the line is with, by the messenger their
// last message came in, under the writer's name: they are told that a person answers now (spec 2026-12-27-84, section 12).
// Security invariant: whether it may leave the way out checks as it goes (messengers/gate.ts), as for a bot's answer.
import type { LineOut } from "../../shared/work-lines.ts";
import { contactBy } from "../messengers/contact-refs.ts";
import type { Blocks } from "../messengers/blocks.ts";
import type { MessengerDb } from "../messengers/db.ts";
import type { Gate } from "../messengers/gate.ts";
import type { OutItem } from "../messengers/outbox.ts";
import { permits, ruleOf } from "../messengers/start-rule.ts";
import type { StartLimits, Starts } from "../messengers/starts.ts";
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

/** What a person writes where no session is open is a start of theirs (spec 2026-12-27-97, section 6): the link's rule, its
 * limits and its record hold. `refused`: nothing was kept. */
export type OperatorStart = { ok: true; thread: string; send(message: Message): void } | { ok: false; why: "not-allowed" | "limit" | "asked" | "blocked" };

export interface OperatorStartDeps {
  store: Pick<MessengerDb, "db">;
  gate: Pick<Gate, "mayLeave">;
  blocks: Pick<Blocks, "standing">;
  enqueue(item: OutItem): string;
  limits: Pick<StartLimits, "mayStart">;
  start: Starts["start"];
  /** Where the contact talks with the bot, opened when there is none. */
  contactThread(channel: string, bot: string, contact: string): string;
  language: LineLanguage;
}

const DAY = 86_400_000;
const LIMITS: ReadonlySet<string> = new Set(["reminder", "insisting", "hours", "day-limit", "same-text", "restored"]);

export function createOperatorStart({ store: { db }, gate, blocks, enqueue, limits, start, contactThread, language }: OperatorStartDeps) {
  return function begin({ bot, source, ref }: { bot: string; source: string; ref: string | null }, person: string): OperatorStart {
    const no = (why: string): Extract<OperatorStart, { ok: false }> => ({ ok: false, why: why === "asked" || why === "blocked" ? why : LIMITS.has(why) ? "limit" as const : "not-allowed" as const });
    const contact = ref === null ? null : contactBy(db, source, ref);
    const conversation = contact === null ? undefined : db.prepare("SELECT id FROM conversations WHERE contact = ? AND channel = ? AND kind = 'direct' ORDER BY last_at DESC LIMIT 1").get(contact, source)?.id;
    if (contact === null || typeof conversation !== "string") return no("no-permission");
    const under = ({ sender }: Message) => signedAs(sender?.name ?? "") ?? serverLine(language(undefined), "server.messengers.someone");
    // They asked for no more and wrote since, within the day that gives (the caller refused it otherwise): an answer to
    // that, not a start.
    if (blocks.standing(source, contact).asked !== null) {
      const key = db.prepare("SELECT ref FROM inbox WHERE conversation = ? ORDER BY received_at DESC LIMIT 1").get(conversation)?.ref;
      if (typeof key !== "string") return no("asked");
      const leave = gate.mayLeave({ conversation, purpose: "reply", bot });
      if (!leave.ok && leave.why !== "asked") return no(leave.why);
      const thread = contactThread(source, bot, contact);
      return { ok: true, thread, send(message) { enqueue({ conversation, purpose: "reply", bot, answering: key, signed: under(message), text: message.text ?? "", from: { thread, message: message.id } }); } };
    }
    const leave = gate.mayLeave({ conversation, purpose: "to-contact", bot, way: "order" });
    if (!leave.ok) return no(leave.why);
    const link = leave.link!, rule = ruleOf(link), origin = { way: "order" as const, person };
    // Who took the line over looks after the bot.
    if (!permits(rule, origin, () => true)) return no("no-permission");
    const may = limits.mayStart({ contact, outside: true, link: link.id, matter: null, way: "order", again: true, perDay: rule.perDay }, Date.now());
    if (!may.go && (may.at === undefined || may.at > Date.now() + DAY)) return no(may.why);
    const thread = contactThread(source, bot, contact);
    return {
      ok: true, thread,
      send(message) {
        const { id, text = "" } = message;
        const started = start({ conversation, purpose: "to-contact", bot, origin, text, signed: under(message), from: { thread, message: id }, again: true });
        if (!started.ok) console.warn(`messengers: what an operator wrote first did not start (${started.why})`);
      },
    };
  };
}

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
    // What the bot answered: only what was on its way out has something to say.
    if (message.role === "bot") return leftAs(threadId, message.id);
    if (message.operator !== "person") return null;
    const left = leftAs(threadId, message.id);
    if (left || !isReply(message) || Date.now() - message.at > REMEMBERED_MS) return left;
    const path = store.activePath(threadId), at = path.findIndex(({ id }) => id === message.id), to = wayTo(threadId, at < 0 ? path : path.slice(0, at));
    return to === "web" ? { is: "web" } : { is: "failed", why: to === null ? "nowhere" : "not-sent" };
  }
  return { wrote, outOf };
}
