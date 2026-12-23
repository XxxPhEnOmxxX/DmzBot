// The bots' owners, wired for the server: the people a bot can report to, whose a bot's asks are, and what a notification
// or Chief notice reaches. An owner is a person's key, read in the people directory at each question.
import { isPersonKey } from "../../shared/bot-access.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import type { RoomThreadOwner } from "../../shared/room-threads.ts";
import { createAskRouting, type AskViewer } from "../ask-routing.ts";
import { audienceMember, type Audience } from "../audience.ts";
import type { DirectoryPerson, PeopleDirectory } from "../identity/people-directory.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import type { BotRecord, Store } from "../store.ts";

export type { AskViewer } from "../ask-routing.ts";

export interface TeamOwnersDeps {
  store(): Pick<Store, "bots" | "bot" | "patchBot">;
  audienceOf(threadId: string): Audience;
  starters: { get(threadId: string): string | undefined; set(threadId: string, person: string): void };
  serverPeople: Pick<PeopleDirectory, "active" | "isActive">;
  /** The author of the entry channel that opened this conversation, null when none did. */
  channelAuthor?(threadId: string): string | null;
  /** Whether this person reads the conversation. */
  sees(person: DirectoryPerson, threadId: string): boolean;
}

export function createTeamOwners(deps: TeamOwnersDeps) {
  const serverPeople = deps.serverPeople;
  const reads = (person: string, threadId: string): boolean => {
    const found = serverPeople.active().find((one) => one.key === person);
    return Boolean(found && deps.sees(found, threadId));
  };
  const channelAuthor = (threadId: string): string | null => {
    const author = deps.channelAuthor?.(threadId) ?? null;
    return author !== null && reads(author, threadId) ? author : null;
  };
  const routing = createAskRouting({ audienceOf: deps.audienceOf, channelAuthor, bot: (botId) => deps.store().bot(botId) ?? undefined, personKeyOf: (owner) => owner,
    gone: (owner) => !serverPeople.isActive(owner) });
  /** Whose a session's asks are: its person's, and when nobody owns the bot those of whoever manages bots too. */
  const viewer = (auth: RequestAuth): AskViewer => ({
    person: auth.kind === "session" && (auth.session.identityPerson || auth.session.email) ? personKey(auth.session) : null,
    admin: may(auth, "bots.manage"),
    ...(auth.kind !== "session" ? { service: true as const } : {}),
  });
  /** Whom a room's conversation may be given to: the active people who read it. */
  const choices = (threadId: string) => serverPeople.active().filter((one) => deps.sees(one, threadId)).map(({ key, email, name }) => ({ key, email, name }));
  /** The owner as it is kept: the directory's key and name, never the address or name a request sent. */
  const resolveThreadOwner = (input: { id: string; name?: string; email?: string }): RoomThreadOwner | null => {
    const address = (input.email ?? input.id).trim().toLowerCase();
    const found = serverPeople.active().find((one) => (isPersonKey(input.id) ? one.key === input.id : one.email.toLowerCase() === address));
    return found ? { id: found.key, name: found.name } : null;
  };

  return {
    routing,
    viewer,
    /** Whether a stream frame reaches this person: a notification of an ask only the person it is for. */
    reaches: (ask: AskViewer, payload: Record<string, unknown>): boolean =>
      payload.kind !== "notify" || routing.notificationReaches(ask, (payload.notification ?? {}) as Record<string, unknown>),
    /** The check of a room conversation's owner. */
    threadOwners: { resolveThreadOwner, threadOwnerChoices: choices },
    /** What the Chief notices are told about owners. */
    noticeRouting: {
      askedPerson: routing.askedPerson,
      personOf: (chief: BotRecord) => botOwner(chief) || null,
      startedBy: (threadId: string) => deps.starters.get(threadId),
      open: (threadId: string, person: string) => deps.starters.set(threadId, person),
      /** Whether the conversation is this person's private one. */
      privateOf: (person: string, threadId: string) => audienceMember(deps.audienceOf(threadId)) === person,
      reads,
    },
    /** The same answer as `asks` for a person named with no request of theirs (their brief). */
    asksAs: (ask: AskViewer, botId: string | undefined, threadId: string) => routing.asks(ask, botId, threadId),
    /** Today's and Needs you's question: is this ask the session's person's? */
    asks: (auth: RequestAuth, botId: string | undefined, threadId: string) => routing.asks(viewer(auth), botId, threadId),
  };
}

export type TeamOwners = ReturnType<typeof createTeamOwners>;
