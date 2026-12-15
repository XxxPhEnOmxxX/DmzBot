// A Team Cloud's side of the audience rule (server/audience.ts, docs/team-cloud.md): which conversation is whose, which
// memory layer a turn reads and writes, whose "About you" and profile a turn gets, who "you" is for a member session,
// and what that session is told. Off a Team Cloud every answer here is the plain one (the bot's own memory, the server's
// profile), except which conversations are whose, which server mode decides here too (perPerson, ADR 0011).
import type { ThreadAudiences, Viewer } from "../bot-visibility.ts";
import { type Audience, BOT_MANAGERS_KEY, baseBotId, layerAudience, layerId, mayRead, memberAudience, audienceMember, threadAudienceFrom } from "../audience.ts";
import { CLOUD_NOBODY_KEY } from "../cloud-sharing.ts";
import type { CloudTeam, TeamRole } from "../cloud-team.ts";
import { createPeopleAbout, type PeopleAbout, type PersonProfilePatch, type SeedField } from "../people-about.ts";
import { personKey } from "../person-key.ts";
import type { SessionRecord } from "../sessions.ts";
import { ensureWorkspace, loadMemory, workspaceDir } from "../workspace.ts";
import type { EngineHomes } from "../engine-homes/engine-homes.ts";
import { storeThreads, type StoreBotThreads } from "../engine-homes/migrate.ts";
import { createConversationPerson, type ConversationPersonDeps, type ThreadStart } from "./conversation-person.ts";
import type { ConversationShares } from "./conversation-shares.ts";
import { createTeamBoxScope, type TeamBoxBots, type TeamBoxScopeDeps } from "./team-box-scope.ts";
import type { BoxAudienceScope } from "../bot-box/box.ts";
import { provideGitAudience } from "../github/git-access.ts";

export interface CloudTeamHostDeps {
  team: CloudTeam | null;
  /** Server mode: each person's conversations are theirs alone, with no Cloud team. */
  perPerson?: boolean;
  dataDir: string;
  store: { groupByThread(threadId: string): { id: string } | undefined; botByThread?: ConversationPersonDeps["botOf"]; readonly bots?: StoreBotThreads & TeamBoxBots };
  starters: ConversationPersonDeps["starters"];
  /** Keys that name no person (nobody, outside). */
  markers: ReadonlySet<string>;
  /** The marker a server's conversation nobody reads is private to. */
  nobody?: string;
  /** Conversations their people shared (host/conversation-shares.ts). */
  shares?: Pick<ConversationShares, "audienceOf" | "readers" | "isShareKey">;
  language?: () => string | undefined;
  /** config.json's one profile. On a team it is nobody's: it is handed to the member whose address it names, then
   * cleared. */
  serverProfile?: { read(): ServerProfile | undefined; clear(): void };
  /** Started on a team: each audience's engines get their own home (server/engine-homes). */
  engineHomes?: Pick<EngineHomes, "start">;
  /** Given the audience rule on a team, for every box (server/host/team-box-scope.ts). */
  box?: { scopeAudiences(scope: BoxAudienceScope | null): void };
  /** The team's shared folder in each bot's boxes (server/host/team-files-host.ts). */
  teamFiles?: TeamBoxScopeDeps["teamFiles"];
}

export interface TeamSessionInfo { id: string; name: string; role: TeamRole }

export interface ServerProfile { name?: string; email?: string; aboutMe?: string; avatarUrl?: string }

/** "You" for a person signed in to a team: their own name, picture and About you, and the address of their verified claim. */
export interface MemberProfile { name: string; email: string; aboutMe: string; avatarUrl?: string }

export type MemberProfilePatch = Omit<PersonProfilePatch, "email" | "seeded"> & { aboutMe?: string };

type MemberSession = Pick<SessionRecord, "id" | "email" | "userId" | "identityPerson">;

/** Whose notes the shared folder holds: the team's, or the server's in server mode. */
const sharedOwner = (team: CloudTeam | null): string => (team ? `${team.name}'s` : "the server's");

export function createCloudTeamHost(deps: CloudTeamHostDeps) {
  const team = deps.team;
  /** Each conversation has an audience of its own. */
  const separates = team !== null || deps.perPerson === true;
  const people: PeopleAbout = createPeopleAbout(deps.dataDir);
  const nobody = deps.nobody ?? CLOUD_NOBODY_KEY;
  const server = !team && deps.perPerson ? createConversationPerson({ starters: deps.starters, markers: deps.markers, nobody, roomOf: (threadId) => deps.store.groupByThread(threadId)?.id, botOf: (threadId) => deps.store.botByThread?.(threadId) }) : null;
  const audienceOf = (threadId: string): Audience => server ? server.audienceOf(threadId) : (team ? deps.shares?.audienceOf(threadId) : null)
    ?? threadAudienceFrom({ room: deps.store.groupByThread(threadId)?.id, starter: deps.starters.get(threadId), markers: deps.markers });
  /** The person an audience is private to; a conversation shared with one person, or that nobody reads, is nobody's own. */
  const ownPerson = (audience: Audience): string | null => {
    const person = audienceMember(audience);
    return person && person !== nobody && person !== BOT_MANAGERS_KEY && !deps.shares?.isShareKey(person) ? person : null;
  };
  if (separates) deps.engineHomes?.start({ dataDir: deps.dataDir, audienceOf, threads: () => storeThreads(deps.store.bots ?? []), ownAudience: (audience) => ownPerson(audience) !== null, commonSignIns: team === null });
  if (separates) deps.box?.scopeAudiences(createTeamBoxScope({ audienceOf, bots: () => deps.store.bots ?? [], ...(team && deps.teamFiles ? { teamFiles: deps.teamFiles } : {}) }));
  // A bot's git uses the GitHub sign-in of the member whose own conversation it is, and nobody's elsewhere.
  if (separates) provideGitAudience((threadId) => ownPerson(audienceOf(threadId)));
  /** The layer a turn in this conversation writes into: the bot's own folder off a team or for the team's conversations,
   * a sibling folder for a room's or a member's. The folder exists before the turn starts, so the box can bind it. */
  const layer = (botId: string, threadId: string): string => {
    if (!separates) return botId;
    const id = layerId(botId, audienceOf(threadId));
    if (id !== botId) ensureWorkspace(id, deps.language?.());
    return id;
  };
  const claimed = (session: MemberSession) => session.email?.trim().toLowerCase() ?? "";
  /** The server's profile becomes the person's whose address it names, filling only what they have not set themselves. */
  const adoptServerProfile = (email: string): boolean => {
    const server = deps.serverProfile?.read();
    if (!team || !email || server?.email?.trim().toLowerCase() !== email) return false;
    const person = personKey({ id: "", email });
    const own = people.profile(person);
    people.saveProfile(person, { email, ...(own.name ? {} : { name: server.name ?? "" }), ...(own.avatarUrl ? {} : { avatarUrl: server.avatarUrl ?? "" }) });
    if (server.aboutMe?.trim() && !people.read(person)) people.write(person, server.aboutMe);
    deps.serverProfile!.clear();
    return true;
  };
  /** A person seen with a verified claim: on a team their address is kept for the turns that name them. A server keeps
   * none: it is the account's, in identity.db, and no person's data names them by it (ADR 0011). */
  const met = (session: MemberSession): string | null => {
    const email = claimed(session);
    if (!separates || !email) return null;
    adoptServerProfile(email);
    const person = personKey(session);
    if (team && people.profile(person).email !== email) people.saveProfile(person, { email });
    return person;
  };
  const personName = (person: string | null | undefined): string | undefined => {
    if (!separates || !person || deps.markers.has(person)) return undefined;
    try {
      const own = people.profile(person);
      return own.name || own.email || undefined;
    } catch {
      return undefined;
    }
  };
  /** Who a signed-in team session is, as "you": never the server's profile. */
  const memberProfile = (session: MemberSession): MemberProfile => {
    const person = met(session) ?? personKey(session);
    const own = people.profile(person);
    return { name: own.name ?? "", email: claimed(session), aboutMe: people.read(person), ...(own.avatarUrl ? { avatarUrl: own.avatarUrl } : {}) };
  };
  return {
    team,
    audienceOf,
    layer,
    /** What a turn in this conversation reads: its own layer and the team's (the bot's own folder). */
    memoryIds(botId: string, threadId: string): string[] {
      const own = layer(botId, threadId);
      return own === botId ? [botId] : [own, botId];
    },
    /** The folders a turn's box must put back besides the bot's own: its layer, when it has one. */
    layerDirs(botId: string, threadId: string): string[] {
      const own = layer(botId, threadId);
      return own === botId ? [] : [workspaceDir(own)];
    },
    /** Captured facts about the person, into that person's own "About you"; nothing for the team's or a room's layer. */
    learnAbout(layerOrBotId: string, plan: (current: string) => { next: string; count: number } | null): number {
      const person = separates ? ownPerson(layerAudience(layerOrBotId)) : null;
      if (!person) return 0;
      const planned = plan(people.read(person));
      if (!planned) return 0;
      people.write(person, planned.next);
      return planned.count;
    },
    /** Whether a turn in `threadId` may read `other` (the read rule). In local mode: everything. */
    readableFrom(threadId: string): (other: string) => boolean {
      if (!separates) return () => true;
      const turn = audienceOf(threadId);
      // Two conversations nobody reads share no reader, so one's turn never reads the other.
      if (server && audienceMember(turn) === nobody) return (other) => other === threadId;
      return (other) => mayRead(audienceOf(other), turn);
    },
    /** The team's notes, read-only, for a turn that writes elsewhere (a room's or a member's layer), and that the box
     * keeps the team's folder read-only for it, so a refused write there is never a surprise. */
    sharedNotesPrompt(botId: string, threadId: string): string {
      if (!separates || layer(botId, threadId) === botId) return "";
      const readOnly = `\n\nYour shared folder (${workspaceDir(botId)}) holds ${sharedOwner(team)} notes and skills: in this conversation they are read-only, and writing there fails. Save what you learn here with your memory tools, and make files in your working folder.`;
      const shared = loadMemory(botId);
      if (!shared) return readOnly;
      return `${readOnly}\n\n${sharedOwner(team)} shared notes with you (read-only here; what you save in this conversation stays with it):\n${shared.text}`;
    },
    /** "About the user" for a turn: on a team only a member's own, with their name, in their own conversations; the
     * server's profile otherwise. */
    profileFor<T extends { aboutMe?: string }>(threadId: string, serverProfile: T | undefined): T | { aboutMe: string; person?: string } | undefined {
      if (!separates) return serverProfile;
      const person = ownPerson(audienceOf(threadId));
      if (!person) return undefined;
      const name = personName(person);
      return { aboutMe: people.read(person), ...(name ? { person: name } : {}) };
    },
    /** What a person is called in a bot's words and on their lines: the name they chose, else their address. */
    personName,
    memberProfile,
    /** Settings → Profile on a team: the signed-in person's own profile and nobody else's. The address is the claim's. */
    saveMemberProfile(session: MemberSession, patch: MemberProfilePatch): MemberProfile {
      const person = met(session) ?? personKey(session);
      const { aboutMe, avatarUrl } = patch;
      // Security invariant: the name of a person of identity.db is the account's (spec 2026-12-13-04, decision 13).
      const name = session.identityPerson ? undefined : patch.name;
      if (name !== undefined || avatarUrl !== undefined) people.saveProfile(person, { ...(name !== undefined ? { name } : {}), ...(avatarUrl !== undefined ? { avatarUrl } : {}) });
      if (aboutMe !== undefined) people.write(person, aboutMe);
      return memberProfile(session);
    },
    /** The name and picture from the person's own computer fill what their team profile lacks: each field once, never
     * over what they set here, and never again after they clear it here. */
    seedMemberProfile(session: MemberSession, offer: { name?: string; avatarUrl?: string }): { profile: MemberProfile; filled: SeedField[] } {
      const person = met(session) ?? personKey(session);
      const own = people.profile(person);
      const seeded = own.seeded ?? [];
      const fill: PersonProfilePatch = {};
      const filled: SeedField[] = [];
      for (const field of ["name", "avatarUrl"] as const) {
        if (field === "name" && session.identityPerson) continue;
        const offered = offer[field]?.trim();
        if (!offered || own[field] || seeded.includes(field)) continue;
        fill[field] = offered;
        filled.push(field);
      }
      if (filled.length) people.saveProfile(person, { ...fill, seeded: [...seeded, ...filled] });
      return { profile: memberProfile(session), filled };
    },
    /** The fields this person's own computer already filled once. */
    seededFields(session: MemberSession): SeedField[] {
      return people.profile(met(session) ?? personKey(session)).seeded ?? [];
    },
    met,
    /** At start: the server's profile goes to the person it names when they are already known here. */
    adoptServerProfile(knownEmails: readonly string[]): boolean {
      const email = deps.serverProfile?.read()?.email?.trim().toLowerCase();
      return Boolean(email) && knownEmails.some((known) => known.trim().toLowerCase() === email) && adoptServerProfile(email!);
    },
    /** The person whose "About you" a layer's captured facts belong to; null for the team's and a room's. */
    aboutPerson(layerOrBotId: string): string | null {
      return separates ? ownPerson(layerAudience(layerOrBotId)) : null;
    },
    /** A turn's captured facts are the member's own when the conversation is theirs. */
    ownTurn(threadId: string): boolean {
      return separates && ownPerson(audienceOf(threadId)) !== null;
    },
    people,
    baseBotId,
    /** How a session sees conversations, a member's or an admin's: with each one's audience and the person's own key, so
     * another person's private chat is never theirs to see. Only the server itself (no person) sees everything. A server's
     * person brings their key; a team's is their address's. Conversations are shared only on a team. */
    audiencesFor(viewer: Viewer): ThreadAudiences | undefined {
      if (!separates || (viewer.kind === "all" && viewer.email === undefined)) return undefined;
      const person = (viewer.kind === "member" ? viewer.person : undefined) ?? (viewer.email ? personKey({ id: "", email: viewer.email }) : null);
      return { of: audienceOf, person, ...(team && deps.shares ? { readers: deps.shares.readers } : {}) };
    },
    /** Whose browser a conversation's turns use: on a team its audience's (the member's, the group chat's or the team's),
     * the bot's own elsewhere. */
    browserAudience(threadId: string): Audience {
      return separates ? audienceOf(threadId) : "team";
    },
    /** Whose browser a person's live view of a bot shows: the conversation's when they name one they see, their own
     * when they name none, and null when they name one hidden from them. The bot's own off a team. */
    viewerBrowserAudience(input: { threadId: string | null; sees(threadId: string): boolean; person: string | null }): Audience | null {
      if (!separates) return "team";
      if (input.threadId !== null) return input.sees(input.threadId) ? audienceOf(input.threadId) : null;
      return input.person ? memberAudience(input.person) : "team";
    },
    /** A session's team, for the app: the team's name and the person's role. */
    sessionInfo(session: { teamRole?: TeamRole }): TeamSessionInfo | null {
      return team && session.teamRole ? { id: team.id, name: team.name, role: session.teamRole } : null;
    },
    /** The person whose own conversation this is; null for the shared one, a room's, one shared with one person, and
     * everywhere in local mode. */
    ownerOf(threadId: string): string | null {
      return separates ? ownPerson(audienceOf(threadId)) : null;
    },
    /** The person a conversation is private to (theirs alone, audience.ts); null for the shared one, a room's and
     * everywhere in local mode. Security invariant: a conversation shared with one person answers its share key, which no
     * session holds, so whatever follows this alone (a routine's home, an ask's person) reaches nobody rather than either
     * of its two readers. */
    privateTo(threadId: string): string | null {
      return separates ? audienceMember(audienceOf(threadId)) : null;
    },
    memberAudience,
    /** Server mode: told of each conversation as it starts (host/conversation-person.ts); nothing anywhere else. */
    threadStarted(bot: Parameters<NonNullable<typeof server>["started"]>[0], threadId: string, how: ThreadStart): void {
      server?.started(bot, threadId, how);
    },
    /** Whether this conversation is the bot's owner's own, as of now; every one is outside server mode. */
    ownersChat(bot: Parameters<NonNullable<typeof server>["ownersChat"]>[0], threadId: string): boolean {
      return server ? server.ownersChat(bot, threadId) : true;
    },
    /** What the memory upkeep may read across conversations: nothing when each conversation has its own audience, since
     * one dream would carry a person's words into everyone's memory. */
    dreamSources<T>(read: () => T[]): T[] {
      return separates ? [] : read();
    },
  };
}

export type CloudTeamHost = ReturnType<typeof createCloudTeamHost>;
