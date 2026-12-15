// The bots' owners, wired for the server: the people a bot can report to, whose a bot's asks are, and what a notification
// or Chief notice reaches. In server mode an owner is a person's key, read in the people directory at each question; on a
// Team Cloud a member's email. In local mode every answer here is the unrouted one.
import { isPersonKey } from "../../shared/bot-access.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import type { RoomThreadOwner } from "../../shared/room-threads.ts";
import { createAskRouting, type AskViewer } from "../ask-routing.ts";
import type { Audience } from "../audience.ts";
import { setCreatedBy } from "../bot-owners.ts";
import type { CloudTeam, TeamRole } from "../cloud-team.ts";
import type { DirectoryPerson, PeopleDirectory } from "../identity/people-directory.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import type { BotRecord, Store } from "../store.ts";

export type { AskViewer } from "../ask-routing.ts";

/** The Cloud's roster by address, as far as its branches still read it. No server builds one: CLOUD_TEAM is always null,
 * and 2026-12-13-06 removes those branches. Server mode reads identity/people-directory.ts. */
export interface CloudRoster {
  has(email: string): boolean;
  gone(email: string): boolean;
  left(email: string): void;
  list(): Array<{ email: string; role: TeamRole }>;
  everyone(): Array<{ email: string; role: TeamRole; firstSeenAt: number; lastSeenAt: number; leftAt?: number }>;
  onChange(listener: (email: string, change: "joined" | "role" | "left") => void): () => void;
}

export interface TeamOwnersDeps {
  team: CloudTeam | null;
  store(): Pick<Store, "bots" | "bot" | "patchBot">;
  audienceOf(threadId: string): Audience;
  starters: { get(threadId: string): string | undefined; set(threadId: string, person: string): void };
  /** The people of server mode; null in local mode and on a Team Cloud. */
  serverPeople: Pick<PeopleDirectory, "active" | "isActive"> | null;
  /** Server mode: whether this person reads the conversation. */
  sees(person: DirectoryPerson, threadId: string): boolean;
}

export function createTeamOwners(deps: TeamOwnersDeps) {
  const team = deps.team;
  const serverPeople = deps.serverPeople;
  const people = null as CloudRoster | null;
  const keyOf = (owner: string) => (serverPeople ? owner : personKey({ id: "", email: owner }));
  const routing = createAskRouting({ team: Boolean(team || serverPeople), audienceOf: deps.audienceOf, bot: (botId) => deps.store().bot(botId) ?? undefined, personKeyOf: keyOf,
    gone: (owner) => (serverPeople ? !serverPeople.isActive(owner) : people?.gone(owner) ?? false) });
  /** Whose a session's asks are: its person's, and when nobody owns the bot those of whoever manages bots too. */
  const viewer = (auth: RequestAuth): AskViewer => ({
    person: auth.kind === "session" && (auth.session.identityPerson || auth.session.email) ? personKey(auth.session) : null,
    admin: auth.kind === "loopback" || may(auth, "bots.manage"),
    ...(serverPeople && auth.kind === "loopback" ? { service: true as const } : {}),
  });
  /** Whom a room's conversation may be given to in server mode: the active people who read it. */
  const choices = (threadId: string) => serverPeople!.active().filter((one) => deps.sees(one, threadId)).map(({ key, email, name }) => ({ key, email, name }));
  /** The owner as it is kept: the directory's key and name, never the address or name a request sent. */
  const resolveThreadOwner = (input: { id: string; name?: string; email?: string }): RoomThreadOwner | null => {
    const address = (input.email ?? input.id).trim().toLowerCase();
    const found = serverPeople!.active().find((one) => (isPersonKey(input.id) ? one.key === input.id : one.email.toLowerCase() === address));
    return found ? { id: found.key, name: found.name } : null;
  };

  return {
    people,
    routing,
    viewer,
    /** Whether a stream frame reaches this person: a notification of an ask only the person it is for. */
    reaches: (ask: AskViewer, payload: Record<string, unknown>): boolean =>
      payload.kind !== "notify" || routing.notificationReaches(ask, (payload.notification ?? {}) as Record<string, unknown>),
    /** Server mode's check of a room conversation's owner; undefined anywhere else. */
    threadOwners: serverPeople ? { resolveThreadOwner, threadOwnerChoices: choices } : undefined,
    /** What the Chief notices are told about owners; undefined in local mode. */
    noticeRouting: routing.team ? {
      askedPerson: routing.askedPerson,
      personOf: (chief: BotRecord) => { const owner = botOwner(chief); return owner ? keyOf(owner) : null; },
      startedBy: (threadId: string) => deps.starters.get(threadId),
      open: (threadId: string, person: string) => deps.starters.set(threadId, person),
      ...(serverPeople ? { reads: (person: string, threadId: string) => { const found = serverPeople.active().find((one) => one.key === person); return Boolean(found && deps.sees(found, threadId)); } } : {}),
    } : undefined,
    /** Today's and Needs you's question: is this ask the session's person's? Undefined off a team. */
    asks: team || serverPeople ? (auth: RequestAuth, botId: string | undefined, threadId: string) => routing.asks(viewer(auth), botId, threadId) : undefined,
    /** The Admin said this member left: what reported to them goes to the Admins. */
    left(email: string): void {
      people?.left(email);
    },
    /** Bots moved in before owners were recorded report to whoever moved them, unless they left. */
    backfill(moveIns: Record<string, { email?: string }>): void {
      for (const [botId, move] of Object.entries(moveIns)) if (move.email && !people?.gone(move.email)) setCreatedBy(deps.store(), botId, move.email);
    },
  };
}

export type TeamOwners = ReturnType<typeof createTeamOwners>;
