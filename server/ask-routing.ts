// Whose inbox a bot's own asks reach. An ask is a question or approval card, a sign-in request, a
// failure, or a routine's result. In a member's private chat it is that member's, always: private means private.
// Anywhere else (the bot's shared chats, a group chat, a routine the team made) it is the bot's owner's, or the Admins'
// (whoever manages bots) when nobody active owns it. In an entry channel's conversation it is the channel's author's. Everyone who sees the conversation still sees the
// card there; this decides only whose Needs you, brief and notifications it reaches.
import { botOwner, type OwnedBot } from "../shared/bot-owner.ts";
import type { NotifyKind } from "../shared/notification.ts";
import { audienceMember, audienceSubject, type Audience } from "./audience.ts";
import { CLOUD_NOBODY_KEY } from "./cloud-sharing.ts";

/** The notifications that are a bot asking a person for something; "done", "mention" and the rest reach whoever sees
 * the conversation, unless one names its person (`forPerson`). */
export const ASK_NOTIFICATIONS: ReadonlySet<NotifyKind> = new Set([
  "approval", "question", "sign-in", "secret", "routine-failed", "routine-deferred", "turn-failed", "incident",
]);

export interface AskViewer {
  /** The viewer's person key; null for a session that names nobody. */
  person: string | null;
  admin: boolean;
  /** The session-less local service: every notification, as it sees every conversation. */
  service?: true;
}

export interface AskRoutingDeps {
  audienceOf(threadId: string): Audience;
  bot(botId: string): OwnedBot | undefined;
  personKeyOf(email: string): string;
  /** The person key of whoever answers for the channel that opened a subject's conversation, while they may read it. */
  channelAuthor?(threadId: string): string | null;
  /** A member who left, or a disabled account: their bots' asks go to the Admins until they are back or someone else
   * owns them. Asked again for every question. */
  gone?(email: string): boolean;
}

export function createAskRouting(deps: AskRoutingDeps) {
  /** The person key an ask in this conversation is for; null: the Admins. */
  function askedPerson(botId: string | undefined, threadId: string): string | null {
    const audience = deps.audienceOf(threadId), member = audienceMember(audience);
    if (member) return member;
    // Security: a subject's asks are its channel's author's, else nobody's: the bot's owner or the Admins may not read
    // the conversation.
    if (audienceSubject(audience) !== null) return deps.channelAuthor?.(threadId) ?? CLOUD_NOBODY_KEY;
    const bot = botId ? deps.bot(botId) : undefined;
    const owner = bot ? botOwner(bot) : null;
    return owner && !deps.gone?.(owner) ? deps.personKeyOf(owner) : null;
  }

  /** Whether an ask in this conversation is the viewer's. */
  function asks(viewer: AskViewer, botId: string | undefined, threadId: string): boolean {
    const person = askedPerson(botId, threadId);
    return person === null ? viewer.admin : person === viewer.person;
  }

  /** Whether a notification reaches this viewer: one for a person only them, an ask only its person, anything else
   * whoever sees it. */
  function notificationReaches(viewer: AskViewer, notification: { kind?: unknown; botId?: unknown; threadId?: unknown; forPerson?: unknown }): boolean {
    if (viewer.service) return true;
    if (typeof notification.forPerson === "string") return notification.forPerson === viewer.person;
    if (typeof notification.threadId !== "string" || !ASK_NOTIFICATIONS.has(notification.kind as NotifyKind)) return true;
    return asks(viewer, typeof notification.botId === "string" ? notification.botId : undefined, notification.threadId);
  }

  return { askedPerson, asks, notificationReaches };
}

export type AskRouting = ReturnType<typeof createAskRouting>;
