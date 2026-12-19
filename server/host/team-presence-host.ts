// Who is here in server mode, wired for the server: the server's set of open event streams lives here, and each stream of
// a person of identity.db counts them here (team-presence.ts). POST
// /api/presence/here says which conversation a window shows, and the frames go out on the streams themselves, outside
// the replay buffer: presence is now or never.
// Security: the one rule is `reads`. A conversation counts only when more than one person can read it (a bot's shared
// chat, a group chat) and the person can; anything else, a private chat above all, is taken as "no conversation", so
// nobody, an admin included, learns that it is open, which bot it is with or that it exists.
import { PRESENCE_HERE_PATH, type PersonPresence, type PresenceFrame } from "../../shared/team-presence.ts";
import { audienceMember, type Audience } from "../audience.ts";
import type { VisibleSet, Viewer } from "../bot-visibility.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { personKey } from "../person-key.ts";
import type { SessionRecord } from "../identity/session-record.ts";
import type { EventWriter } from "../routes/event-feed.ts";
import type { Store } from "../store.ts";
import { createTeamPresence, realClock, type PresenceClock, type PresenceEvent } from "../team-presence.ts";

export interface PresenceStream extends Pick<EventWriter, "send"> {
  person?: Pick<SessionRecord, "id" | "email" | "userId" | "identityPerson" | "membershipAuthority" | "moveIn">;
}

export interface TeamPresenceHostDeps {
  /** Server mode: the people of identity.db. A person is counted by their key, which an address change keeps, and the
   * frames still name them by their address: it is shown, never kept. Null elsewhere: then nothing here does anything. */
  directory?: Pick<PeopleDirectory, "active"> | null;
  audienceOf(threadId: string): Audience;
  store(): Pick<Store, "botByThread" | "groupByThread" | "bot">;
  visibleTo(viewer: Viewer): Pick<VisibleSet, "thread">;
  clock?: PresenceClock;
  /** DMZ_TEAM_PRESENCE_GRACE_MS when not given (tests shorten it). */
  graceMs?: number;
}

const TAB = /^[\w-]{1,64}$/;
const THREAD_ID = /^[\w-]{1,100}$/;

/** The person a session of identity.db speaks for; null for anything else (the server itself). */
function teamPerson(session: PresenceStream["person"] | undefined): string | null {
  return session?.identityPerson ? personKey(session) : null;
}

/** `streams` is the server's set of open event streams: adding one counts its person here, deleting it starts their
 * grace. */
export function createTeamPresenceHost<Stream extends PresenceStream>(deps: TeamPresenceHostDeps) {
  const directory = deps.directory ?? null;
  const person = (session: PresenceStream["person"] | undefined) => teamPerson(session);
  /** How the frames name a person: the address their account has now. */
  const shownAs = (id: string): string | null => directory?.active().find((one) => one.key === id)?.email ?? null;

  /** More than one person can read it: never a conversation that is someone's own, nor one with someone's own bot. */
  function shared(threadId: string): boolean {
    if (audienceMember(deps.audienceOf(threadId)) !== null) return false;
    const store = deps.store();
    const group = store.groupByThread(threadId);
    const bots = group ? group.memberIds.map((id) => store.bot(id)) : [store.botByThread(threadId)];
    return bots.length > 0 && bots.every((bot) => !!bot && !bot.defaultBot?.person);
  }
  function reads(key: string, threadId: string): boolean {
    const one = directory?.active().find((candidate) => candidate.key === key);
    return Boolean(one) && shared(threadId) && deps.visibleTo({ kind: "member", email: one!.email, person: one!.key }).thread(threadId);
  }

  function sendTo(emails: ReadonlySet<string> | null, frame: PresenceFrame): void {
    const text = JSON.stringify(frame);
    for (const stream of streams) {
      const email = person(stream.person);
      if (email !== null && (emails === null || emails.has(email))) stream.send(frame.kind, text);
    }
  }
  function emit(event: PresenceEvent): void {
    switch (event.type) {
      case "person": {
        const email = shownAs(event.email);
        return email === null ? undefined : sendTo(null, { kind: "team.presence", email, here: event.here });
      }
      case "thread":
        return sendTo(new Set(event.people), { kind: "thread.presence", threadId: event.threadId, people: event.people.map(shownAs).filter((email): email is string => email !== null) });
    }
  }

  const clock = deps.clock ?? realClock;
  const presence = directory ? createTeamPresence({ reads, emit, clock, graceMs: deps.graceMs ?? (Number(process.env.DMZ_TEAM_PRESENCE_GRACE_MS) || undefined) }) : null;

  const routes: RouteHandler = async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== PRESENCE_HERE_PATH) return PASS;
    if (method !== "POST") return json(res, 405, { error: "POST only" });
    if (!presence) return json(res, 404, { error: "not found" });
    const body: unknown = await readBody(req, 4096);
    const given = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
    const threadId = typeof given.threadId === "string" && THREAD_ID.test(given.threadId) ? given.threadId : null;
    if (typeof given.tab !== "string" || !TAB.test(given.tab)) return json(res, 400, { error: "Send this window's tab id." });
    const email = auth.kind === "session" ? person(auth.session) : null;
    if (email !== null && auth.kind === "session") presence.window(email, `${auth.session.id}:${given.tab}`, threadId);
    return json(res, 200, { ok: true });
  };

  const streams = new (class extends Set<Stream> {
    override add(stream: Stream): this {
      super.add(stream);
      const email = person(stream.person);
      if (email !== null) presence?.streamOpened(email);
      return this;
    }
    override delete(stream: Stream): boolean {
      if (!super.delete(stream)) return false;
      const email = person(stream.person);
      if (email !== null) presence?.streamClosed(email);
      return true;
    }
  })();

  return {
    routes,
    streams,
    /** What the people list says of someone: whether they are here now. Undefined off server mode. */
    of: presence ? (email: string): PersonPresence => ({ here: presence.here(email) }) : undefined,
    /** Whether this person has the conversation open in a window now. */
    looking(email: string, threadId: string): boolean {
      return presence?.viewers(threadId).includes(email) === true;
    },
    close(): void {
      presence?.close();
    },
  };
}

export type TeamPresenceHost = ReturnType<typeof createTeamPresenceHost>;
