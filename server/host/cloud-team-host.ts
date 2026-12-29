// The server's side of the audience rule (server/audience.ts): which conversation is whose, which memory layer a turn
// reads and writes, whose "About you" and profile a turn gets, who "you" is for a member session, and what that session
// is told. Each person's conversations are theirs alone (ADR 0011).
import type { ThreadAudiences, Viewer } from "../bot-visibility.ts";
import { type Audience, BOT_MANAGERS_KEY, baseBotId, layerAudience, layerId, mayRead, memberAudience, audienceMember, audienceSubject } from "../audience.ts";
import { CLOUD_NOBODY_KEY } from "../cloud-sharing.ts";
import { createPeopleAbout, type PeopleAbout, type PersonProfilePatch, type SeedField } from "../people-about.ts";
import { personKey } from "../person-key.ts";
import type { SessionRecord } from "../identity/session-record.ts";
import { ensureWorkspace, loadMemory, workspaceDir } from "../workspace.ts";
import type { EngineHomes } from "../engine-homes/engine-homes.ts";
import { storeThreads, type StoreBotThreads } from "../engine-homes/migrate.ts";
import { createConversationPerson, type ConversationPersonDeps, type ThreadStart } from "./conversation-person.ts";
import { createTeamBoxScope, type TeamBoxBots } from "./team-box-scope.ts";
import type { BoxAudienceScope } from "../bot-box/box.ts";
import { provideGitAudience } from "../github/git-access.ts";
import type { LineOrigin } from "../work-lines/lines.ts";

export interface CloudTeamHostDeps {
  /** The name of this person's account, by their key. Null for anyone who has none. */
  accountName?: (person: string) => string | null;
  dataDir: string;
  store: { groupByThread(threadId: string): { id: string } | undefined; botByThread?: ConversationPersonDeps["botOf"]; readonly bots?: StoreBotThreads & TeamBoxBots };
  starters: ConversationPersonDeps["starters"];
  /** Keys that name no person (nobody, outside). */
  markers: ReadonlySet<string>;
  /** The marker a conversation nobody reads is private to. */
  nobody?: string;
  language?: () => string | undefined;
  /** Started here: each audience's engines get their own home (server/engine-homes). */
  engineHomes?: Pick<EngineHomes, "start">;
  /** Given the audience rule, for every box (server/host/team-box-scope.ts). */
  box?: { scopeAudiences(scope: BoxAudienceScope | null): void };
  /** The lines of work (work-lines-host.ts); without them each channel's conversation is a subject of its own. */
  lines?: { keyOf(threadId: string): string | null; botOf(key: string): string | undefined; originOf?(key: string): LineOrigin | undefined; rootOf?(threadId: string): string | null; rootsOf?(key: string): string[] };
  /** Whether this conversation's turn may write its memory layer by file, as of now (memory-write-policy.ts); without it, never. */
  memoryWrites?(botId: string, threadId: string): boolean;
  /** Whether this bot's memory is on, as of now; without it, always. Off, its turns neither see nor are told of any (2026-12-23-13). */
  memoryOn?(botId: string): boolean;
  /** A conversation that is its person's to read and whose turns still work with nothing of theirs (one that answers a
   * link between agents): the bot's common memory, no About you, no sign-in of theirs. */
  commonOnly?(threadId: string): boolean;
}

/** "You" for a person signed in to a team: their own name, picture and About you, and the address of their verified claim. */
export interface MemberProfile { name: string; email: string; aboutMe: string; avatarUrl?: string }

export type MemberProfilePatch = Omit<PersonProfilePatch, "email" | "seeded"> & { aboutMe?: string };

type MemberSession = Pick<SessionRecord, "id" | "email" | "userId" | "identityPerson">;

/** Whose notes the shared folder holds. */
const SHARED_OWNER = "the server's";

export function createCloudTeamHost(deps: CloudTeamHostDeps) {
  const people: PeopleAbout = createPeopleAbout(deps.dataDir);
  const nobody = deps.nobody ?? CLOUD_NOBODY_KEY;
  const server = createConversationPerson({ starters: deps.starters, markers: deps.markers, nobody, lineOf: deps.lines?.keyOf, rootOf: deps.lines?.rootOf, roomOf: (threadId) => deps.store.groupByThread(threadId)?.id, botOf: (threadId) => deps.store.botByThread?.(threadId) });
  const audienceOf = (threadId: string): Audience => server.audienceOf(threadId);
  /** The person an audience is private to; a conversation shared with one person, or that nobody reads, is nobody's own. */
  const ownPerson = (audience: Audience): string | null => {
    const person = audienceMember(audience);
    return person && person !== nobody && person !== BOT_MANAGERS_KEY ? person : null;
  };
  /** The person whose things a turn here may use. */
  const worksFor = (threadId: string): string | null => (deps.commonOnly?.(threadId) ? null : ownPerson(audienceOf(threadId)));
  const layerName = (botId: string, threadId: string): string => (deps.commonOnly?.(threadId) ? botId : layerId(botId, audienceOf(threadId)));
  deps.engineHomes?.start({ dataDir: deps.dataDir, audienceOf, threads: () => storeThreads(deps.store.bots ?? []), ownAudience: (audience) => ownPerson(audience) !== null, commonSignIns: true });
  deps.box?.scopeAudiences(createTeamBoxScope({ audienceOf, bots: () => deps.store.bots ?? [], memory: (botId, threadId) => {
    const own = layerName(botId, threadId);
    return own === botId ? null : { source: workspaceDir(own), write: deps.memoryWrites?.(botId, threadId) ?? false };
  }, memoryOff: (botId) => {
    if (deps.memoryOn?.(botId) !== false) return false;
    ensureWorkspace(botId, deps.language?.()); // the box can only cover notes that exist
    return true;
  } }));
  // A bot's git uses the GitHub sign-in of the member whose own conversation it is, and nobody's elsewhere.
  provideGitAudience(worksFor);
  /** The layer a turn in this conversation writes into: the bot's own folder for the shared conversations, a sibling
   * folder for a room's or a member's. The folder exists before the turn starts, so the box can bind it. */
  const layer = (botId: string, threadId: string): string => {
    const id = layerName(botId, threadId);
    if (id !== botId) ensureWorkspace(id, deps.language?.());
    return id;
  };
  const claimed = (session: MemberSession) => session.email?.trim().toLowerCase() ?? "";
  /** A person seen with a verified claim. No address is kept here: it is the account's, in identity.db, and no person's
   * data names them by it (ADR 0011). */
  const met = (session: MemberSession): string | null => {
    const email = claimed(session);
    if (!email) return null;
    return personKey(session);
  };
  const personName = (person: string | null | undefined): string | undefined => {
    if (!person || deps.markers.has(person)) return undefined;
    try {
      const account = deps.accountName?.(person);
      if (account) return account;
      const own = people.profile(person);
      return own.name || own.email || undefined;
    } catch {
      return undefined;
    }
  };
  /** Who a signed-in session is, as "you": never the server's profile. */
  const memberProfile = (session: MemberSession): MemberProfile => {
    const person = met(session) ?? personKey(session);
    const own = people.profile(person);
    return { name: deps.accountName?.(person) ?? own.name ?? "", email: claimed(session), aboutMe: people.read(person), ...(own.avatarUrl ? { avatarUrl: own.avatarUrl } : {}) };
  };
  return {
    audienceOf,
    /** Whether an entry channel opened this conversation for a subject. */
    isSubject: (threadId: string): boolean => audienceSubject(audienceOf(threadId)) !== null,
    subjectOf: (threadId: string): string | null => audienceSubject(audienceOf(threadId)),
    /** `subjectOf` of where the work done there entered, for what was handed on from a line. */
    workOf: (threadId: string): string | null => audienceSubject(server.sourceOf(threadId)),
    /** Whether what is done in both is of the same line, person or room, whatever line each goes on in. */
    sameWork: (threadId: string, other: string): boolean => server.sourceOf(threadId) === server.sourceOf(other),
    lineUnread: server.lineUnread,
    layer,
    /** What a turn in this conversation reads: its own layer and the shared one (the bot's own folder). */
    memoryIds(botId: string, threadId: string): string[] {
      const own = layer(botId, threadId);
      return own === botId ? [botId] : [own, botId];
    },
    /** Captured facts about the person, into that person's own "About you"; nothing for the shared or a room's layer. */
    learnAbout(layerOrBotId: string, plan: (current: string, person: string) => { next: string; count: number } | null, saved?: (person: string, text: string) => void): number {
      const person = ownPerson(layerAudience(layerOrBotId));
      if (!person) return 0;
      const planned = plan(people.read(person), person);
      if (!planned) return 0;
      const kept = people.write(person, planned.next);
      saved?.(person, kept);
      return planned.count;
    },
    /** Whether a turn in `threadId` may read `other` (the read rule). */
    readableFrom(threadId: string): (other: string) => boolean {
      const turn = audienceOf(threadId);
      // Two conversations nobody reads share no reader, so one's turn never reads the other.
      if (audienceMember(turn) === nobody) return (other) => other === threadId;
      const source = server.sourceOf(threadId);
      return (other) => mayRead(audienceOf(other), turn) || (audienceSubject(source) !== null && server.sourceOf(other) === source);
    },
    /** The shared notes, read-only, for a turn that writes elsewhere (a room's or a member's layer), and that the box
     * keeps the shared folder read-only for it, so a refused write there is never a surprise. `files` false: it has none to
     * open, and is told nothing of a folder. */
    sharedNotesPrompt(botId: string, threadId: string, { files = true }: { files?: boolean } = {}): string {
      if (layer(botId, threadId) === botId || (!files && deps.memoryOn?.(botId) === false)) return "";
      if (deps.memoryOn?.(botId) === false) return `\n\nYour shared folder (${workspaceDir(botId)}) holds ${SHARED_OWNER} skills: in this conversation they are read-only, and writing there fails. Make files in your working folder.`;
      const readOnly = !files ? "" : `\n\nYour shared folder (${workspaceDir(botId)}) holds ${SHARED_OWNER} notes and skills: in this conversation they are read-only, and writing there fails. ${audienceSubject(audienceOf(threadId)) !== null ? "Make files" : "Save what you learn here with your memory tools, and make files"} in your working folder.`;
      const shared = loadMemory(botId);
      if (!shared) return readOnly;
      return `${readOnly}\n\n${SHARED_OWNER} shared notes with you (read-only here; what you save in this conversation stays with it):\n${shared.text}`;
    },
    /** "About the user" for a turn: only a member's own, with their name, in their own conversations. */
    profileFor(threadId: string): { aboutMe: string; person?: string } | undefined {
      const person = worksFor(threadId);
      if (!person) return undefined;
      const name = personName(person);
      return { aboutMe: people.read(person), ...(name ? { person: name } : {}) };
    },
    /** What a person is called in a bot's words and on their lines: the name they chose, else their address. */
    personName,
    memberProfile,
    /** Every picture a person set for themself, so the attachment clear leaves it. */
    memberPictures: (): string[] => people.pictures(),
    /** Settings → Profile: the signed-in person's own profile and nobody else's. The address is the claim's. */
    saveMemberProfile(session: MemberSession, patch: MemberProfilePatch): MemberProfile {
      const person = met(session) ?? personKey(session);
      const { aboutMe, avatarUrl } = patch;
      // Security invariant: the name of a person of identity.db is the account's (spec 2026-12-13-04, decision 13).
      const name = session.identityPerson ? undefined : patch.name;
      if (name !== undefined || avatarUrl !== undefined) people.saveProfile(person, { ...(name !== undefined ? { name } : {}), ...(avatarUrl !== undefined ? { avatarUrl } : {}) });
      if (aboutMe !== undefined) people.write(person, aboutMe);
      return memberProfile(session);
    },
    /** The name and picture from the person's own computer fill what their profile here lacks: each field once, never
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
    /** The person whose "About you" a layer's captured facts belong to; null for the shared and a room's. */
    aboutPerson(layerOrBotId: string): string | null {
      return ownPerson(layerAudience(layerOrBotId));
    },
    /** A turn's captured facts are the member's own when the conversation is theirs. */
    ownTurn(threadId: string): boolean {
      return worksFor(threadId) !== null;
    },
    people,
    baseBotId,
    /** How a session sees conversations, a member's or an admin's: with each one's audience and the person's own key, so
     * another person's private chat is never theirs to see. Only the server itself (no person) sees everything. A viewer
     * with no key of their own is keyed by their address. */
    audiencesFor(viewer: Viewer): ThreadAudiences | undefined {
      if (viewer.kind === "all" && viewer.email === undefined) return undefined;
      const person = (viewer.kind === "member" ? viewer.person : undefined) ?? (viewer.email ? personKey({ id: "", email: viewer.email }) : null);
      return { of: audienceOf, person, ...(deps.lines ? { source: server.handedFrom, ...(deps.lines.rootsOf ? { roots: deps.lines.rootsOf } : {}), subjectBot: deps.lines.botOf, ...(deps.lines.originOf ? { subjectOrigin: deps.lines.originOf } : {}) } : {}) };
    },
    /** Whose browser a conversation's turns use: its audience's (the member's, the group chat's or the shared one). */
    browserAudience(threadId: string): Audience {
      return audienceOf(threadId);
    },
    /** Whose browser a person's live view of a bot shows: the conversation's when they name one they see, their own
     * when they name none, and null when they name one hidden from them. */
    viewerBrowserAudience(input: { threadId: string | null; sees(threadId: string): boolean; person: string | null }): Audience | null {
      if (input.threadId !== null) return input.sees(input.threadId) ? audienceOf(input.threadId) : null;
      return input.person ? memberAudience(input.person) : "team";
    },
    /** The person whose own conversation this is; null for the shared one, a room's and one shared with one person. */
    ownerOf(threadId: string): string | null {
      return ownPerson(audienceOf(threadId));
    },
    /** The person a conversation is private to (theirs alone, audience.ts); null for the shared one and a room's.
     * Security invariant: a conversation shared with one person answers its share key, which no
     * session holds, so whatever follows this alone (a routine's home, an ask's person) reaches nobody rather than either
     * of its two readers. */
    privateTo(threadId: string): string | null {
      return audienceMember(audienceOf(threadId));
    },
    memberAudience,
    /** Told of each conversation as it starts (host/conversation-person.ts). */
    threadStarted(bot: Parameters<typeof server.started>[0], threadId: string, how: ThreadStart): void {
      server.started(bot, threadId, how);
    },
    /** Whether this conversation is the bot's owner's own, as of now. */
    ownersChat(bot: Parameters<typeof server.ownersChat>[0], threadId: string): boolean {
      return server.ownersChat(bot, threadId);
    },
    /** What the memory upkeep may read across conversations: nothing, since each conversation has its own audience and one
     * dream would carry a person's words into everyone's memory. */
    dreamSources<T>(_read: () => T[]): T[] {
      return [];
    },
  };
}

export type CloudTeamHost = ReturnType<typeof createCloudTeamHost>;
