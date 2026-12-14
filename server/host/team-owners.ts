// A Team Cloud's bot owners, wired for the server: the people a bot can report to, whose a bot's asks are, and what a
// notification or Chief notice reaches. Off a team every answer here is the unrouted one.
import { botOwner } from "../../shared/bot-owner.ts";
import { createAskRouting, type AskViewer } from "../ask-routing.ts";
import type { Audience } from "../audience.ts";
import { setCreatedBy } from "../bot-owners.ts";
import type { CloudTeam, TeamRole } from "../cloud-team.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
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
}

const keyOf = (email: string) => personKey({ id: "", email });

export function createTeamOwners(deps: TeamOwnersDeps) {
  const team = deps.team;
  const people = null as CloudRoster | null;
  const routing = createAskRouting({ team: Boolean(team), audienceOf: deps.audienceOf, bot: (botId) => deps.store().bot(botId) ?? undefined, personKeyOf: keyOf,
    gone: (email) => people?.gone(email) ?? false });
  /** Whose a session's asks are: its person's, and an Admin's too when nobody owns the bot. */
  const viewer = (auth: RequestAuth): AskViewer => ({
    person: auth.kind === "session" && auth.session.email ? personKey(auth.session) : null,
    admin: auth.kind === "loopback" || auth.scopes.includes("admin"),
  });

  return {
    people,
    routing,
    viewer,
    /** Whether a stream frame reaches this person: a notification of an ask only the person it is for. */
    reaches: (ask: AskViewer, payload: Record<string, unknown>): boolean =>
      payload.kind !== "notify" || routing.notificationReaches(ask, (payload.notification ?? {}) as Record<string, unknown>),
    /** What the Chief notices are told about owners; undefined off a team. */
    noticeRouting: team ? {
      askedPerson: routing.askedPerson,
      personOf: (chief: BotRecord) => { const owner = botOwner(chief); return owner ? keyOf(owner) : null; },
      startedBy: (threadId: string) => deps.starters.get(threadId),
      open: (threadId: string, person: string) => deps.starters.set(threadId, person),
    } : undefined,
    /** Today's and Needs you's question: is this ask the session's person's? Undefined off a team. */
    asks: team ? (auth: RequestAuth, botId: string | undefined, threadId: string) => routing.asks(viewer(auth), botId, threadId) : undefined,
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
