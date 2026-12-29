// Who may see a bot on a shared workspace: absent/"everyone", "admins", or { people: [...] } plus admins. Access control,
// not an approval gate; a session-less local service and, in local mode, admin sessions see every bot. In server mode
// bots.manage gives every bot's settings and no conversation (audience.ts, ADR 0011). A member sees a room
// only when they can see every bot in it, and bots reach each other only with the same audience (sameAudience): a room
// transcript or a delegation would otherwise carry a restricted bot's words to people who cannot see it.
import { unitName } from "./unit-access.ts";
import { leadIds } from "./unit-lead.ts";
import { z } from "zod";

import { accessFromVisibility, CONFIG_ONLY_FIELDS, entryMatches, higherLevel, isPersonKey, personEntry, type BotAccess, type BotAccessLevel } from "../shared/bot-access.ts";
import { botOwner, type OwnedBot } from "../shared/bot-owner.ts";
import { defaultBotPerson } from "../shared/default-bot.ts";
import type { LineOrigin } from "../shared/work-lines.ts";
import type { BotVisibility } from "../shared/wire.ts";
import { audienceIncludes, audienceSubject, BOT_MANAGERS_KEY, memberAudience, type Audience } from "./audience.ts";
import { mainThread } from "./main-thread.ts";
import { respondsForBot } from "./bot-responsibility.ts";
import { automationSummary } from "./automation-summary.ts";
import { automationView, type AutomationView } from "./automation-view.ts";
import { setupCardsFor } from "./setup-card-view.ts";

export type { BotVisibility };

/** Conversation audiences (audience.ts, server mode): each conversation's, and the viewing person's key. */
export interface ThreadAudiences {
  of(threadId: string): Audience | undefined;
  person: string | null;
  /** Whose the work done there is: another line's, for what was handed on from it. */
  source?(threadId: string): Audience;
  /** The lines whose work a subject's line has some of. */
  roots?(subject: string): string[];
  /** The bot a subject's line is of; undefined when a conversation names the subject. */
  subjectBot?(subject: string): string | undefined;
  /** What a subject's line is of; undefined as above. */
  subjectOrigin?(subject: string): LineOrigin | undefined;
  /** Whether this person is active in the directory now, read on each call: a deactivated person's own DmzBot is then
   * configured, never read, by whoever manages bots. Absent: every person counts as active. */
  ownerActive?(person: string): boolean;
  /** The name a person chose, for a summary to say whose it is; never made from their address. Null: none, or gone. */
  nameOf?(person: string): string | null;
  /** A bot's conversation as this person has read it: its unread mark and read line their own (host/room-reads.ts). */
  ownTask?<T extends { threadId: string; unread?: boolean; lastReadMessageId?: string }>(task: T): T;
  /** The person whose private chat a routine lives in (routine-home.ts), else null. */
  routineHome?(routine: RoutineRef): string | null;
  /** The two people a conversation shared with one person is read by (host/conversation-shares.ts), else null. */
  readers?(threadId: string): readonly string[] | null;
  /** Server mode: a deleted room whose routines this person still has. */
  roomGone?(groupId: string): boolean;
}

export type RoutineRef = { id?: unknown; botId?: unknown; groupId?: unknown; name?: unknown; sourceThreadId?: unknown; resultsThreadId?: unknown; /** Server mode: whose routine or run this is. */ createdBy?: unknown; /** Set on a run, not on a routine. */ routineId?: unknown };

/** `org`: a signed-in person, who reads the groups; `script`: a script's token, which reads only which group a bot is in.
 * `all`: every bot and room. `person` and `manages` are server mode's: the signed-in person's key, and that they hold bots.manage, which gives the
 * settings of every bot and no conversation. */
export type Viewer = { kind: "all"; email?: string } | { kind: "member"; email?: string; person?: string; manages?: true; org?: true; script?: true };

export const SEES_EVERYTHING: Viewer = { kind: "all" };
const LOST_PERSON = memberAudience(BOT_MANAGERS_KEY);

export const MAX_VISIBILITY_PEOPLE = 500;
const ENTRY = /^(?:[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+|@[^\s@,;<>"]+\.[^\s@,;<>"]+)$/;

/** Whom a list may name, and how a refusal says it. */
interface EntryRule { allows(entry: string): boolean; named: string }
const ADDRESSES: EntryRule = { allows: (entry) => ENTRY.test(entry), named: "an email address or @domain" };
/** What a list already kept may name: keys, and the addresses and @domains of older ones. */
export const STORED: EntryRule = { allows: (entry) => isPersonKey(entry) || ENTRY.test(entry), named: ADDRESSES.named };
/** What a request names in server mode: people by key, `known` saying which, and @domain entries; never an address. */
export const peopleHere = (known: (key: string) => boolean): EntryRule => ({
  allows: (entry) => (isPersonKey(entry) ? known(entry) : entry.startsWith("@") && ENTRY.test(entry)), named: "someone with an active account here or an @domain",
});

const peopleSchema = z.object({ people: z.array(z.string().max(320)).max(MAX_VISIBILITY_PEOPLE) }).strict();

/** null and "everyone" are stored as "everyone" so every client's copy changes; an empty people list means admins only, never everyone. */
export function parseVisibility(value: unknown, rule: EntryRule = ADDRESSES):
  | { ok: true; visibility: BotVisibility }
  | { ok: false; error: string } {
  if (value === null || value === "everyone") return { ok: true, visibility: "everyone" };
  if (value === "admins") return { ok: true, visibility: "admins" };
  const parsed = peopleSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, error: `visibility must be "everyone", "admins", or { "people": [email addresses] } with at most ${MAX_VISIBILITY_PEOPLE} entries` };
  }
  const people: string[] = [];
  for (const raw of parsed.data.people) {
    const entry = personEntry(raw);
    if (!entry) continue;
    if (!rule.allows(entry)) return { ok: false, error: `"${raw.slice(0, 80)}" is not ${rule.named}` };
    if (!people.includes(entry)) people.push(entry);
  }
  return { ok: true, visibility: people.length ? { people } : "admins" };
}

/** Anything unrecognised fails closed to admins only: a hand-edited or damaged field must never widen access. */
export function storedVisibility(value: unknown): BotVisibility {
  if (value === undefined || value === null || value === "everyone") return "everyone";
  if (value === "admins") return "admins";
  const parsed = parseVisibility(value, STORED);
  return parsed.ok ? parsed.visibility : "admins";
}

export function isRestricted(value: unknown): boolean {
  return storedVisibility(value) !== "everyone";
}

export type NamedPerson = { email?: string; person?: string };

/** Whether an entry names this person. Security: in server mode that is their key, or their address's @domain; an
 * address in the list gives nothing, so whoever later takes it inherits no bot. */
function names(entry: string, who: NamedPerson): boolean {
  const email = who.email?.trim().toLowerCase() ?? "";
  if (who.person !== undefined && !entry.startsWith("@")) return entry === who.person;
  return email.includes("@") && entryMatches(entry, email);
}

export function viewerSees(viewer: Viewer, visibility: unknown): boolean {
  if (viewer.kind === "all") return true;
  const stored = storedVisibility(visibility);
  if (stored === "everyone") return true;
  if (stored === "admins") return false;
  return stored.people.some((entry) => names(entry, viewer));
}

const accessSchema = z.object({
  everyone: z.enum(["none", "view", "chat", "edit"]),
  people: z.record(z.string().max(320), z.enum(["view", "chat", "edit"])),
}).strict();

/** A bot's sharing as a request sends it: every entry one `rule` allows, at most MAX_VISIBILITY_PEOPLE of them. */
export function parseBotAccess(value: unknown, rule: EntryRule = ADDRESSES): { ok: true; access: BotAccess } | { ok: false; error: string } {
  const parsed = accessSchema.safeParse(value);
  if (!parsed.success) return { ok: false, error: 'access must be { "everyone": "none" | "view" | "chat" | "edit", "people": { email: "view" | "chat" | "edit" } }' };
  const people: Record<string, "view" | "chat" | "edit"> = {};
  for (const [raw, level] of Object.entries(parsed.data.people)) {
    const entry = personEntry(raw);
    if (!rule.allows(entry)) return { ok: false, error: `"${raw.slice(0, 80)}" is not ${rule.named}` };
    people[entry] = level;
  }
  if (Object.keys(people).length > MAX_VISIBILITY_PEOPLE) return { ok: false, error: `at most ${MAX_VISIBILITY_PEOPLE} people` };
  return { ok: true, access: { everyone: parsed.data.everyone, people } };
}

export type AccessBot = OwnedBot & { visibility?: unknown; access?: unknown };

/** The bot's sharing; one set before levels existed means what its visibility meant. A damaged stored value gives every
 * member who sees the bot no more than viewing it. */
export function accessOf(bot: AccessBot): BotAccess {
  if (bot.access === undefined) return accessFromVisibility(storedVisibility(bot.visibility));
  const parsed = parseBotAccess(bot.access, STORED);
  return parsed.ok ? parsed.access : { everyone: "none", people: {} };
}

/** What a member may do with the bot in server mode. Seeing it is still its visibility's to decide, which an access change
 * keeps in step; the owner can always edit; anyone who sees it can at least view it. */
export function memberLevel(bot: AccessBot, who: NamedPerson): BotAccessLevel {
  if (!viewerSees({ kind: "member", ...who }, bot.visibility)) return "none";
  const self = who.person ?? who.email?.trim().toLowerCase();
  if (self && botOwner(bot) === self) return "edit";
  const access = accessOf(bot);
  return Object.entries(access.people).filter(([entry]) => names(entry, who)).map(([, level]) => level).reduce<BotAccessLevel>(higherLevel, higherLevel(access.everyone, "view"));
}

export function sameAudience(a: unknown, b: unknown): boolean {
  const left = storedVisibility(a);
  const right = storedVisibility(b);
  if (typeof left === "string" || typeof right === "string") return left === right;
  if (left.people.length !== right.people.length) return false;
  const set = new Set(left.people);
  return right.people.every((entry) => set.has(entry));
}

export function audienceWithin(inner: unknown, outer: unknown): boolean {
  const small = storedVisibility(inner);
  const large = storedVisibility(outer);
  if (large === "everyone" || small === "admins") return true;
  if (small === "everyone" || large === "admins") return false;
  return small.people.every((entry) =>
    large.people.includes(entry) || (!entry.startsWith("@") && large.people.some((other) => other.startsWith("@") && entryMatches(other, entry))));
}

/** An intersection that names nobody is admins only. */
export function intersectAudience(a: unknown, b: unknown): BotVisibility {
  const left = storedVisibility(a);
  const right = storedVisibility(b);
  if (left === "everyone") return right;
  if (right === "everyone") return left;
  if (left === "admins" || right === "admins") return "admins";
  const kept = [
    ...left.people.filter((entry) => audienceWithin({ people: [entry] }, right)),
    ...right.people.filter((entry) => audienceWithin({ people: [entry] }, left)),
  ];
  const people = [...new Set(kept)];
  return people.length ? { people } : "admins";
}

export function narrowestAudience(values: readonly unknown[]): BotVisibility {
  return values.reduce<BotVisibility>((floor, value) => intersectAudience(floor, value), "everyone");
}

export function audienceEquals(a: unknown, b: unknown): boolean {
  return sameAudience(a, b);
}

/** Only when everyone who can see the bot can see every bot in the room; otherwise recall leaks a restricted bot's room words. */
export function roomFeeds(memberVisibilities: readonly unknown[], botVisibility: unknown): boolean {
  return memberVisibilities.every((visibility) => audienceWithin(botVisibility, visibility));
}

export interface VisibilityBot extends AccessBot {
  id: string;
  unitId?: string;
  threadId: string;
  avatarUrl?: string | null;
  tasks?: ReadonlyArray<{ threadId: string }>;
}

export interface VisibilityGroup {
  id: string;
  threadId: string;
  memberIds: readonly string[];
  defaultKind?: string;
  tasks?: ReadonlyArray<{ threadId: string }>;
  /** The narrowest audience the room has had: a bot leaving never widens it, only an admin's explicit reset. */
  audienceFloor?: unknown;
}

/** What a group's people list gives (unit-audience.ts): read at check time, never stored on a bot. */
export interface UnitRule {
  /** Who sees the bot: its own sharing widened by its group's people. */
  audience(bot: VisibilityBot): BotVisibility;
  /** What the bot's group gives this address: none, chat, or edit for a Lead. */
  level(bot: VisibilityBot, email: string | undefined, person?: string): BotAccessLevel;
  /** Whether the bot's group gives it to anyone but whoever looks after it. */
  shares(bot: VisibilityBot): boolean;
  /** Whether individual people outside the bot's group were also added to it. */
  extraPeople?(bot: VisibilityBot): boolean;
}

export type ThreadOwner = { bot: string; group?: undefined } | { group: string; bot?: undefined };

export class VisibleSet {
  readonly everything: boolean;
  private readonly bots = new Map<string, VisibilityBot>();
  private readonly groups = new Map<string, VisibilityGroup>();
  private readonly viewer: Viewer;
  private readonly ownerOf: (threadId: string) => ThreadOwner | undefined;
  private readonly audiences: ThreadAudiences | null;
  private readonly unitRule: UnitRule | null;
  private threads: Map<string, ThreadOwner> | null = null;
  private readonly botMemo = new Map<string, boolean>();

  constructor(
    bots: readonly VisibilityBot[],
    groups: readonly VisibilityGroup[],
    viewer: Viewer,
    ownerOf?: (threadId: string) => ThreadOwner | undefined,
    audiences?: ThreadAudiences,
    unitRule?: UnitRule,
  ) {
    this.viewer = viewer;
    this.audiences = audiences ?? null;
    this.unitRule = unitRule ?? null;
    // Where conversations have audiences nobody's view is everything, an admin's included: each conversation has its own audience.
    this.everything = this.audiences === null && (viewer.kind === "all" ||
      (!bots.some((bot) => isRestricted(bot.visibility)) && !groups.some((group) => isRestricted(group.audienceFloor))));
    this.ownerOf = ownerOf ?? ((threadId) => this.indexedOwner(threadId));
    if (this.everything) return;
    for (const bot of bots) this.bots.set(bot.id, bot);
    for (const group of groups) this.groups.set(group.id, group);
  }

  /** A non-admin session, even one that can see every bot: what only an admin reads still stays off its copy. Whoever
   * manages bots is not one: their copy carries each bot's settings whole. */
  get member(): boolean {
    return this.viewer.kind === "member" && !this.viewer.manages;
  }

  /** What this viewer may do with the bot: whoever manages bots edits every bot it sees; without audiences a member
   * chats with every bot they see, as before levels; with them, the bot's sharing decides (memberLevel). */
  level(id: string): BotAccessLevel {
    if (!this.bot(id)) return "none";
    if (this.viewer.kind === "all" || this.viewer.manages || this.responsibleFor(id)) return "edit";
    const bot = this.audiences ? this.bots.get(id) : undefined;
    if (!bot) return "chat";
    return this.sharedLevel(bot, this.viewer);
  }

  /** The group the bot is in, for a signed-in person or a script's token; a token is never told an archived one. */
  groupOf(id: string): string | undefined {
    if (this.viewer.kind !== "member" || !(this.viewer.org || this.viewer.script)) return undefined;
    const unitId = this.bots.get(id)?.unitId;
    return this.viewer.script && unitId && unitName(unitId) === null ? undefined : unitId;
  }

  /** Who coordinates over a group is told to a signed-in person alone. */
  leadsOf(unitId: string | undefined): string[] {
    return this.viewer.kind === "member" && this.viewer.org ? leadIds(unitId) : [];
  }

  /** The person answers for the bot's group, asked of the structure as it is now: it gives the settings, never a conversation. */
  responsibleFor(id: string): boolean {
    return this.viewer.kind === "member" && respondsForBot(this.viewer.person, id);
  }

  /** What the bot's own sharing and its group give the person, whatever they manage. */
  private sharedLevel(bot: VisibilityBot, who: { person?: string; email?: string }): BotAccessLevel {
    return higherLevel(memberLevel(bot, who), this.unitRule?.level(bot, who.email, who.person) ?? "none");
  }

  /** Security invariant: a subject's conversation is read by who uses the bot it was given to: seeing the bot, or
   * managing bots, is not enough, since it carries an outsider's data (ADR 0020, item 7). An outside contact's or group's
   * is read by operators alone, on their own route, which records it (ADR 0034). */
  private usesSubject(subject: string): boolean {
    const origin = this.audiences?.subjectOrigin?.(subject);
    if (origin !== undefined && origin !== "item") return false;
    const id = this.audiences?.subjectBot?.(subject) ?? this.ownerOf(subject)?.bot, bot = id === undefined ? undefined : this.bots.get(id);
    if (!bot || !this.reads(bot.id)) return false;
    const { email } = this.viewer, person = this.viewer.kind === "member" ? this.viewer.person : undefined;
    const level = this.sharedLevel(bot, { ...(person ? { person } : {}), ...(email ? { email } : {}) });
    return level === "chat" || level === "edit";
  }

  /** The bot's group has people who see it: its shared chats are read by them. */
  unitShared(id: string): boolean {
    const bot = this.bots.get(id);
    return Boolean(bot && this.unitRule?.shares(bot));
  }

  /** Besides its group, individual people outside that group were also added to the bot. */
  unitPlusPeople(id: string): boolean {
    const bot = this.bots.get(id);
    return Boolean(bot && this.unitRule?.extraPeople?.(bot));
  }

  /** Whether the viewer sees the bot: its settings for whoever manages bots, else only what they read of it. */
  bot(id: string): boolean {
    if (this.everything) return true;
    const bot = this.bots.get(id);
    const configurable = this.viewer.kind === "member" && this.viewer.manages === true && bot !== undefined;
    // Whoever manages bots configures every bot, another person's own DmzBot only once that person is deactivated.
    return (configurable && (!this.someoneElsesOwn(bot) || this.audiences?.ownerActive?.(defaultBotPerson(bot)) === false))
      || (bot !== undefined && this.responsibleFor(id)) || this.reads(id);
  }

  /** Whether the bot's and its rooms' conversations are open to the viewer, which managing bots does not change: what
   * opening one with it needs, where bot() is enough only for its settings. */
  reads(id: string): boolean {
    if (this.everything) return true;
    let seen = this.botMemo.get(id);
    if (seen === undefined) {
      const bot = this.bots.get(id);
      seen = bot && this.someoneElsesOwn(bot) ? false : this.viewer.kind === "all" || Boolean(bot && viewerSees(this.viewer, this.unitRule ? this.unitRule.audience(bot) : bot.visibility));
      this.botMemo.set(id, seen);
    }
    return seen;
  }

  /** Whether these members would put in the room a bot that whoever manages bots does not read. Those already in it stay. */
  addsUnread(groupId: string, memberIds: readonly unknown[]): boolean {
    if (this.everything || this.member) return false;
    const here = this.groups.get(groupId)?.memberIds ?? [];
    return memberIds.some((id) => typeof id === "string" && this.bots.has(id) && !here.includes(id) && !this.reads(id));
  }

  /** Security invariant: in server mode a person's own DmzBot exists for that person alone. No other member and no
   * admin, the Owner included, sees it, whatever its stored sharing says; only a session-less local service does. */
  private someoneElsesOwn(bot: VisibilityBot): boolean {
    const person = this.audiences ? defaultBotPerson(bot) : "";
    const self = (this.viewer.kind === "member" ? this.viewer.person : undefined) ?? this.viewer.email?.trim().toLowerCase();
    return Boolean(person) && self !== undefined && person !== self;
  }

  group(id: string): boolean {
    if (this.everything) return true;
    if (this.viewer.kind === "all") return !this.groups.get(id)?.memberIds.some((member) => !this.bot(member));
    const group = this.groups.get(id);
    if (!group) return false;
    const members = group.memberIds.filter((member) => this.bots.has(member));
    const memberMatch = members.every((member) => this.reads(member));
    // "Everyone" with no bot everyone sees is a room for people alone; any other room without a bot it knows stays hidden.
    if (members.length === 0 ? group.defaultKind !== "team" || group.memberIds.length > 0 : !memberMatch) return false;
    // A group's own group is its people's: they see every bot in it, whatever the room's older floor says.
    return viewerSees(this.viewer, group.audienceFloor);
  }

  /** A conversation's unread mark and read line as this viewer read it; the task as it is where everyone reads alike. */
  ownTask<T extends { threadId: string; unread?: boolean; lastReadMessageId?: string }>(task: T): T {
    return this.audiences?.ownTask ? this.audiences.ownTask(task) : task;
  }

  /** Conversations have audiences of their own (server mode): a bot's tasks are then filtered one by one. */
  get filtersThreads(): boolean {
    return this.audiences !== null;
  }

  /** An unknown thread is not visible to a member; in server mode another person's conversation is visible to nobody,
   * an admin included. */
  thread(threadId: string): boolean {
    if (this.everything) return true;
    const owner = this.ownerOf(threadId);
    // An admin reads what no bot or room holds (a deleted conversation's records) unless it was someone else's.
    if (!owner) return this.viewer.kind === "all" && this.audienceShows(threadId);
    const seen = owner.bot !== undefined ? this.reads(owner.bot) : this.group(owner.group);
    return seen && this.audienceShows(threadId, owner.bot !== undefined);
  }

  /** A conversation that is someone else's, there or deleted: what a request or a row naming it is refused for. */
  hides(threadId: string): boolean {
    if (this.everything) return false;
    return this.ownerOf(threadId) !== undefined ? !this.thread(threadId) : !this.audienceShows(threadId);
  }

  /** `ofBot`: a bot the viewer reads has the conversation, which a conversation whose person was lost needs besides bots.manage. */
  private audienceShows(threadId: string, ofBot = false): boolean {
    const audience = this.audiences?.of(threadId);
    if (audience === undefined) return true;
    // What was handed on from a line is read by who reads that one too.
    const source = this.audiences!.source?.(threadId) ?? audience;
    if (source !== audience && !this.includedIn(source, ofBot)) return false;
    const person = this.audiences!.person;
    return this.includedIn(audience, ofBot) || (audience !== LOST_PERSON && audienceSubject(audience) === null && person !== null && this.audiences!.readers?.(threadId)?.includes(person) === true);
  }

  private includedIn(audience: Audience, ofBot: boolean): boolean {
    if (audience === LOST_PERSON) return ofBot && this.viewer.kind === "member" && this.viewer.manages === true;
    return audienceIncludes(audience, { admin: this.viewer.kind === "all", person: this.audiences?.person ?? null, seesRoom: (groupId) => this.group(groupId), usesSubject: (id) => this.usesSubject(id) });
  }

  /** Whether something of a bot kept for one audience, and tied to no one conversation, is the viewer's to see. `whole` false: whether
   * any of it may be, for who asks of each conversation after. */
  seesAudience(botId: string, audience: Audience, whole = true): boolean {
    const subject = whole ? audienceSubject(audience) : null;
    return this.everything || (this.reads(botId) && this.includedIn(audience, true) && (subject === null || (this.audiences?.roots?.(subject) ?? []).every((root) => this.usesSubject(root))));
  }

  private indexedOwner(threadId: string): ThreadOwner | undefined {
    if (!this.threads) {
      const threads = new Map<string, ThreadOwner>();
      for (const bot of this.bots.values()) {
        threads.set(bot.threadId, { bot: bot.id });
        for (const task of bot.tasks ?? []) threads.set(task.threadId, { bot: bot.id });
      }
      for (const group of this.groups.values()) {
        if (!threads.has(group.threadId)) threads.set(group.threadId, { group: group.id });
        for (const task of group.tasks ?? []) if (!threads.has(task.threadId)) threads.set(task.threadId, { group: group.id });
      }
      this.threads = threads;
    }
    return this.threads.get(threadId);
  }

  /** A deleted room whose routines the viewer still has (host/deleted-owners.ts). */
  goneRoom(groupId: string): boolean {
    return this.audiences?.roomGone?.(groupId) ?? false;
  }

  is(person: unknown): boolean {
    return typeof person === "string" && person === this.audiences?.person;
  }

  authorName(person: unknown): string | undefined {
    return typeof person === "string" ? this.audiences?.nameOf?.(person) ?? undefined : undefined;
  }

  private ownDmzBot(botId: unknown): boolean {
    const bot = typeof botId === "string" ? this.bots.get(botId) : undefined;
    return Boolean(bot && defaultBotPerson(bot));
  }

  /** Server mode: a routine someone else made on a bot. A room's routines are the room's, whoever made them. */
  anothersRoutine(routine: RoutineRef): boolean {
    return this.viewer.kind === "member" && typeof routine.createdBy === "string" && !routine.groupId && routine.createdBy !== (this.audiences?.person ?? null);
  }

  /** How much of a routine, webhook or app event this person sees (ADR 0027). */
  automationLevel(item: RoutineRef): AutomationView {
    if (this.viewer.kind !== "member") return "full";
    const person = this.audiences?.person ?? null, author = typeof item.createdBy === "string" ? item.createdBy : null;
    const bot = typeof item.botId === "string" ? this.bots.get(item.botId) : undefined;
    const home = this.audiences?.routineHome?.(item) ?? null, elsewhere = home !== null && home !== person;
    const origin = typeof item.sourceThreadId === "string" && item.sourceThreadId ? item.sourceThreadId : null;
    const room = origin === null ? undefined : this.ownerOf(origin)?.group;
    // A conversation that is gone and left no audience says nothing of who read it: its author's alone.
    const originRead = origin === null || (room !== undefined ? this.group(room)
      : (this.ownerOf(origin) !== undefined || this.audiences?.of(origin) !== undefined) && this.audienceShows(origin));
    const groupId = typeof item.groupId === "string" && item.groupId ? item.groupId : null;
    return automationView({
      authorless: author === null,
      mine: author !== null && author === person,
      manages: this.viewer.manages === true || (bot !== undefined && this.responsibleFor(bot.id)),
      ...(groupId === null ? {} : { groupRoom: this.group(groupId) || this.goneRoom(groupId) ? "reads" as const : "unread" as const }),
      anothersOwnBot: bot !== undefined && this.someoneElsesOwn(bot) && this.audiences?.ownerActive?.(defaultBotPerson(bot)) !== false,
      // Another's private chat keeps out what was made in a conversation, what nobody signed and what is on a DmzBot;
      // one made on the screen that only reports there is still who manages bots' to pause.
      originHidden: !originRead || (elsewhere && (origin !== null || author === null || this.ownDmzBot(item.botId))),
    });
  }

  /** Whether a webhook or app trigger is in this person's lists. */
  automationShown(item: RoutineRef): boolean {
    return this.automationLevel(item) !== "none";
  }

  /** The same for a routine; a run is shown only to who sees its automation whole. */
  routineShown(routine: RoutineRef): boolean {
    return typeof routine.routineId === "string" ? this.automationLevel(routine) === "full" : this.automationShown(routine);
  }

  /** Whether `attachment` answers yes before it asks which conversations name the file: everything is visible, or it is
   * the picture of a bot the viewer sees. */
  attachmentShownWithoutThreads(name: string): boolean {
    return this.everything || this.avatarShown(name) === true;
  }

  /** True: a visible bot's picture; false: only hidden bots' pictures; null: no bot's. */
  private avatarShown(name: string): boolean | null {
    const url = `/api/attachments/${name}`;
    let referenced: boolean | null = null;
    for (const bot of this.bots.values()) {
      if (bot.avatarUrl !== url) continue;
      if (this.bot(bot.id)) return true;
      referenced = false;
    }
    return referenced;
  }

  /** Refused only when everything referencing it is hidden; an unreferenced one (a member's own upload) is served, its name is random. */
  attachment(name: string, threadsReferencing: (name: string) => readonly string[]): boolean {
    if (this.everything) return true;
    const avatar = this.avatarShown(name);
    if (avatar) return true;
    let referenced = avatar === false;
    for (const threadId of threadsReferencing(name)) {
      if (this.thread(threadId)) return true;
      referenced = true;
    }
    return !referenced;
  }
}

export type PathSubject =
  | { kind: "bot"; id: string }
  | { kind: "thread"; id: string }
  | { kind: "group"; id: string }
  | { kind: "routine"; id: string }
  | { kind: "routine-run"; id: string }
  | { kind: "attachment"; name: string };

export function pathSubject(path: string): PathSubject | null {
  // Who reaches a bot's lines of work is not who sees the bot, nor who reads what it owes: each route says
  // (routes/work-lines.ts, routes/demands.ts).
  if (/^\/api\/bots\/[\w-]+\/(?:lines(?:\/|$)|demands(?:\/counts)?$)/.test(path)) return null;
  let m = /^\/api\/bots\/([\w-]+)(?:\/|$)/.exec(path);
  if (m && m[1] !== "order") return { kind: "bot", id: m[1]! };
  m = /^\/api\/threads\/([\w-]+)(?:\/|$)/.exec(path);
  if (m) return { kind: "thread", id: m[1]! };
  m = /^\/api\/groups\/([\w-]+)(?:\/|$)/.exec(path);
  if (m && m[1] !== "order") return { kind: "group", id: m[1]! };
  m = /^\/api\/routines\/([\w-]+)(?:\/|$)/.exec(path);
  if (m && m[1] !== "wake") return { kind: "routine", id: m[1]! };
  m = /^\/api\/routine-runs\/([\w-]+)\//.exec(path);
  if (m && m[1] !== "seen-all") return { kind: "routine-run", id: m[1]! };
  m = /^\/api\/attachments\/([\w.-]+)$/.exec(path);
  if (m) return { kind: "attachment", name: m[1]! };
  return null;
}

/** The conversations a request names outside `/api/threads/<id>` (pathSubject): a bot's or a room's task in the path,
 * and `?threadId=`. `tasks/delete` is the bulk route and names no conversation: its ids are in the body. */
export function requestThreadIds(path: string, query: URLSearchParams): string[] {
  const ids = query.getAll("threadId").filter(Boolean);
  const task = /^\/api\/(?:bots|groups)\/[\w-]+\/tasks\/(?!delete(?:\/|$))([\w-]+)(?:\/|$)/.exec(path);
  return task ? [task[1]!, ...ids] : ids;
}

const THREAD_FIELD = /^(?:threadId|[A-Za-z]+ThreadId)$/;

/** The conversations a JSON body names: `threadId`, any `…ThreadId` and `threadIds`, at its top and one level down. */
export function bodyThreadIds(body: unknown, depth = 1): string[] {
  if (!body || typeof body !== "object" || Array.isArray(body)) return [];
  const ids: string[] = [];
  for (const [key, value] of Object.entries(body)) {
    if (typeof value === "string" && THREAD_FIELD.test(key)) ids.push(value);
    else if (key === "threadIds" && Array.isArray(value)) {
      for (const id of value) if (typeof id === "string") ids.push(id);
    } else if (depth > 0 && value && typeof value === "object") {
      for (const id of bodyThreadIds(value, depth - 1)) ids.push(id);
    }
  }
  return ids;
}

/** The same "not found" an unknown id gets, so a member cannot tell a restricted bot from a missing one. */
export function notFoundFor(subject: PathSubject): string {
  switch (subject.kind) {
    case "bot": return "no such bot";
    case "thread": return "no such conversation";
    case "group": return "no such channel";
    case "routine": return "no such routine";
    case "routine-run": return "no such active run";
    case "attachment": return "no such attachment";
  }
}

// Per-member SSE: a bot that becomes hidden is withdrawn once (as bot.deleted), and nothing about a bot the member never saw is sent.

export interface StreamSeen {
  bots: Set<string>;
  groups: Set<string>;
  /** Live calls this stream was sent while it could see them, so it can be told they ended. */
  calls?: Set<string>;
}

export interface FrameContext {
  visible: VisibleSet;
  webhook: (webhookId: string) => { botId: string; groupId?: string } | undefined;
  appTrigger?(triggerId: string): RoutineRef | null | undefined;
  freshBot: (botId: string) => Record<string, unknown> | undefined;
  freshGroup: (groupId: string) => Record<string, unknown> | undefined;
}

/** A conversation keeps the folder of its first turn: the bot's own, unless it works in a private one, which is named after both. */
const inOwnFolder = (cwd: unknown, botId: unknown, threadId: unknown): boolean =>
  typeof cwd !== "string" || cwd.split(/[\\/]/u).slice(-3).join("/") === `task-workspaces/${String(botId)}/${String(threadId)}`;

/** A bot's conversation without its copies of what the bot is set up with; the same object when it has none. */
function withoutConfigCopies(task: unknown, botId: unknown): unknown {
  if (!task || typeof task !== "object") return task;
  const { alwaysAllow, cwd, ...kept } = task as { alwaysAllow?: unknown; cwd?: unknown; threadId?: unknown };
  const own = inOwnFolder(cwd, botId, kept.threadId);
  return alwaysAllow === undefined && own ? task : { ...kept, ...(own && cwd !== undefined ? { cwd } : {}) };
}

/** Security invariant: instructions may carry internal rules, so what the bot is set up with never goes to who may not
 * edit it. Its conversations lose their copies too: the permissions, and the folder unless it is the conversation's own. */
function withoutConfig<T extends object>(bot: T): T {
  const { id, tasks } = bot as { id?: unknown; tasks?: unknown };
  const shown = Array.isArray(tasks) ? tasks.map((task) => withoutConfigCopies(task, id)) : [];
  const copies = Array.isArray(tasks) && shown.some((task, at) => task !== tasks[at]);
  if (!copies && !CONFIG_ONLY_FIELDS.some((field) => field in bot)) return bot;
  const rest = { ...bot } as Record<string, unknown>;
  for (const field of CONFIG_ONLY_FIELDS) delete rest[field];
  if (copies) rest.tasks = shown;
  return rest as T;
}

/** No audience list (who else may see a bot is an admin's business), no teammate ids the member cannot see, and no
 * server alias: a member learns the default VPS alias only as configured-or-not, and a bot's own alias the same way.
 * In server mode whoever manages bots gets the bot whole but, like a member, only the conversations they may read. */
export function memberBot<T extends object>(whole: T, visible: VisibleSet): T {
  const { id } = whole as { id?: unknown };
  const bot = typeof id === "string" && visible.level(id) === "edit" ? whole : withoutConfig(whole);
  if (visible.everything) return visible.member ? withoutServerAlias(bot) : bot;
  const shown = visible.filtersThreads ? withLevel(shownConversations(bot, visible), visible) : bot;
  if (!visible.member) return shown;
  const { visibility: _visibility, vpsAlias: _vpsAlias, ...rest } = shown as T & { visibility?: unknown; vpsAlias?: unknown };
  return rest as T;
}

/** In server mode each person's copy says what they may do with the bot; whoever can edit it also gets its sharing
 * (an older bot's as its visibility meant it), and nobody else does. */
function withLevel<T extends object>(bot: T, visible: VisibleSet): T {
  const record = bot as T & AccessBot & { id?: unknown };
  if (typeof record.id !== "string") return bot;
  const yourAccess = visible.level(record.id);
  const { access: _access, ...rest } = record;
  const unitId = visible.groupOf(record.id);
  const leads = visible.leadsOf(unitId);
  const audience = { ...(unitId ? { unitId } : {}), ...(leads.length ? { leadIds: leads } : {}), ...(visible.responsibleFor(record.id) ? { yourManage: true as const } : {}), ...(visible.reads(record.id) ? {} : { settingsOnly: true as const }), ...(isRestricted(record.visibility) ? { onlyPeopleAdded: true as const } : {}), ...(visible.unitShared(record.id) ? { unitShared: true as const } : {}), ...(visible.unitPlusPeople(record.id) ? { unitPlusPeople: true as const } : {}) };
  return (yourAccess === "edit" ? { ...rest, access: accessOf(record), yourAccess, ...audience } : { ...rest, yourAccess, ...audience }) as T;
}

/** What only the bot's selected conversation carries, dropped when that conversation is someone else's. */
const SELECTED_THREAD_FIELDS = ["messages", "hasMore", "activeLeafId", "pinnedMessageId", "rewound", "waitingForTeammates"] as const;

/** In server mode a person is sent only their own conversations with a bot (an admin too) and the ones of rooms they read.
 * The bot's selected conversation and main chat are the server's one choice for everyone; when either is someone else's
 * they get their own first one instead, or none when they have none (the other's id never goes out), without that
 * conversation's messages, and its unread mark counts only what they see. */
function shownConversations<T extends object>(bot: T, visible: VisibleSet): T {
  const record = bot as T & Record<string, unknown>;
  let out: Record<string, unknown> = record;
  const tasks = Array.isArray(record.tasks) ? record.tasks as unknown[] : [];
  const isTask = (task: unknown): task is { threadId: string; unread?: boolean; routineRunId?: unknown; archivedAt?: unknown } => Boolean(task) && typeof task === "object" && typeof (task as { threadId?: unknown }).threadId === "string";
  const kept = tasks.filter((task) => !isTask(task) || visible.thread(task.threadId)).map((task) => (isTask(task) ? visible.ownTask(task) : task));
  if (kept.length !== tasks.length || kept.some((task, index) => task !== tasks[index])) {
    out = { ...record, tasks: kept };
    if (typeof record.unread === "boolean") out.unread = kept.some((task) => isTask(task) && task.unread === true && !task.routineRunId && task.archivedAt === undefined);
  }
  const main = typeof record.mainThreadId === "string" && visible.thread(record.mainThreadId) ? record.mainThreadId : ownMainThread(kept);
  if (typeof record.mainThreadId === "string" && record.mainThreadId !== main) {
    out = { ...out };
    if (main) out.mainThreadId = main; else delete out.mainThreadId;
  }
  if (typeof record.threadId === "string" && !visible.thread(record.threadId)) {
    const next: Record<string, unknown> = { ...out };
    for (const field of SELECTED_THREAD_FIELDS) delete next[field];
    if (main) next.threadId = main; else delete next.threadId;
    out = next;
  }
  return out as T;
}

/** The person's own main conversation with a bot whose main one is someone else's. */
function ownMainThread(tasks: readonly unknown[]): string | undefined {
  return mainThread((tasks as ReadonlyArray<Parameters<typeof mainThread>[0][number] & { private?: unknown }>).filter((task) => task?.private === true));
}

/** The SSH alias of the server a bot's VPS computer lives on: an admin's, like the default alias in config. */
export function withoutServerAlias<T extends object>(bot: T): T {
  if (!("vpsAlias" in bot)) return bot;
  const { vpsAlias: _vpsAlias, ...rest } = bot as T & { vpsAlias?: unknown };
  return rest as T;
}

/** A broadcast as every member receives it before any audience narrowing; the same object when nothing changes. */
export function memberFramePayload(payload: Record<string, unknown>): Record<string, unknown> {
  const bot = payload.kind === "bot" ? payload.bot : undefined;
  return bot && typeof bot === "object" && "vpsAlias" in bot ? { ...payload, bot: withoutServerAlias(bot) } : payload;
}

/** A room as a member receives it: without its audience floor. */
export function memberGroup<T extends object>(group: T): T {
  if (!("audienceFloor" in group)) return group;
  const { audienceFloor: _floor, ...rest } = group as T & { audienceFloor?: unknown };
  return rest as T;
}

/** A room as this viewer receives it: a member's without its floor, and a lead it lacks named only to who sees that bot. */
export function roomForViewer<T extends object>(group: T, visible: Pick<VisibleSet, "member" | "bot">): T {
  const room = visible.member ? memberGroup(group) : group;
  const absent = (room as { coordinatorAbsent?: { botId: string } | null }).coordinatorAbsent;
  return absent && !visible.bot(absent.botId) ? { ...room, coordinatorAbsent: null } : room;
}

export function memberBody(body: unknown, visible: VisibleSet): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) return setupCardsFor(body, (id) => visible.level(id));
  const narrow = (value: unknown, depth: number): unknown => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const record = value as Record<string, unknown>;
    let out: Record<string, unknown> | null = null;
    for (const [key, child] of Object.entries(record)) {
      // Who can see every bot and room is sent the rooms as they are; bots still narrow.
      if (visible.everything && (key === "group" || key === "groups")) continue;
      let next = child;
      if (key === "bot" && child && typeof child === "object" && !Array.isArray(child)) next = memberBot(child, visible);
      else if (key === "bots" && Array.isArray(child)) {
        const shown = child.map((bot) => (bot && typeof bot === "object" ? memberBot(bot as object, visible) : bot));
        if (shown.some((bot, index) => bot !== child[index])) next = shown;
      } else if (key === "task") {
        // Sent beside its bot; alone it says nothing of whose it is, so it loses the copies for everyone.
        const { id } = Object(record.bot) as { id?: unknown };
        if (typeof id !== "string" || visible.level(id) !== "edit") next = withoutConfigCopies(child, id);
      } else if (key === "group" && child && typeof child === "object" && !Array.isArray(child)) next = roomForViewer(child, visible);
      else if (key === "groups" && Array.isArray(child)) {
        const rooms = child.map((group) => (group && typeof group === "object" ? roomForViewer(group as object, visible) : group));
        if (rooms.some((group, index) => group !== child[index])) next = rooms;
      } else if (depth > 0 && key !== "messages" && child && typeof child === "object" && !Array.isArray(child)) next = narrow(child, depth - 1);
      if (next !== child) (out ??= { ...record })[key] = next;
    }
    return out ?? record;
  };
  return setupCardsFor(narrow(body, 1), (id) => visible.level(id));
}

/** undefined: send nothing; the original object when unchanged, so the caller reuses the shared frame. */
export function frameForMember(payload: Record<string, unknown>, ctx: FrameContext, seen: StreamSeen): Record<string, unknown> | undefined {
  return setupCardsFor(frameShown(payload, ctx, seen), (id) => ctx.visible.level(id));
}

function frameShown(payload: Record<string, unknown>, ctx: FrameContext, seen: StreamSeen): Record<string, unknown> | undefined {
  const { visible } = ctx;
  const kind = String(payload.kind ?? "");
  const str = (value: unknown) => (typeof value === "string" ? value : "");
  const field = (key: string) => (payload[key] && typeof payload[key] === "object" ? payload[key] as Record<string, unknown> : {});
  switch (kind) {
    case "bot.queued": {
      const queues = field("queues");
      return { ...payload, queues: Object.fromEntries(Object.entries(queues).filter(([threadId]) => visible.thread(threadId))) };
    }
    case "bots.order": {
      const botIds = Array.isArray(payload.botIds) ? payload.botIds.filter((id): id is string => typeof id === "string") : [];
      return { ...payload, botIds: botIds.filter((id) => visible.bot(id)) };
    }
    case "groups.order": {
      const groupIds = Array.isArray(payload.groupIds) ? payload.groupIds.filter((id): id is string => typeof id === "string") : [];
      return { ...payload, groupIds: groupIds.filter((id) => visible.group(id)) };
    }
    case "message":
    case "message.patch":
    case "thread":
      return visible.thread(str(payload.threadId)) ? payload : undefined;
    case "bot": {
      const bot = field("bot");
      const id = str(bot.id);
      if (!visible.bot(id)) {
        if (!seen.bots.delete(id)) return undefined;
        return { kind: "bot.deleted", botId: id };
      }
      if (!seen.bots.has(id)) {
        seen.bots.add(id);
        const fresh = ctx.freshBot(id);
        if (fresh) return { ...payload, bot: memberBot({ ...fresh, ...bot }, visible) };
      }
      return { ...payload, bot: memberBot(bot, visible) };
    }
    case "bot.deleted":
      return seen.bots.delete(str(payload.botId)) ? payload : undefined;
    case "live.call": {
      // A call is hung up after its bot or conversation is gone: whoever was on its stream still hears it end.
      const call = field("call");
      const callId = str(call.callId);
      const ended = call.status === "ended";
      if (visible.thread(str(payload.threadId)) && visible.bot(str(payload.botId))) {
        if (ended) seen.calls?.delete(callId);
        else (seen.calls ??= new Set()).add(callId);
        return payload;
      }
      if (!ended && call.status !== "ending") return undefined;
      const known = seen.calls?.has(callId);
      if (ended) seen.calls?.delete(callId);
      return known ? payload : undefined;
    }
    case "thread.deleted": {
      const botId = str(payload.botId);
      if (!visible.bot(botId)) return undefined;
      const ids = Array.isArray(payload.threadIds) ? payload.threadIds.filter((id): id is string => typeof id === "string" && !visible.hides(id)) : [];
      return ids.length > 0 ? { ...payload, threadIds: ids } : undefined;
    }
    case "group": {
      const group = field("group");
      const id = str(group.id);
      if (!visible.group(id)) {
        if (!seen.groups.delete(id)) return undefined;
        return { kind: "group.deleted", groupId: id };
      }
      // An admin's copy of a room keeps its audience floor.
      if (!seen.groups.has(id)) {
        seen.groups.add(id);
        const fresh = ctx.freshGroup(id);
        if (fresh) return { ...payload, group: roomForViewer({ ...fresh, ...group }, visible) };
      }
      const shown = roomForViewer(group, visible);
      return shown === group ? payload : { ...payload, group: shown };
    }
    case "group.deleted":
      return seen.groups.delete(str(payload.groupId)) ? payload : undefined;
    case "notify": {
      const notification = field("notification");
      // Born without a conversation, and sent only to who holds usage.manage (spend) or server.manage (disk), or to the one
      // person it is for (backup): the bot they see is not what gates it.
      if ((notification.kind === "spend" || notification.kind === "disk" || notification.kind === "backup") && notification.threadId === "") return payload;
      return visible.thread(str(notification.threadId)) && (!notification.botId || visible.bot(str(notification.botId))) ? payload : undefined;
    }
    case "routine": {
      const routine = field("routine");
      // Whoever just stopped being its author has it on screen: they are told to drop it.
      if (!routineVisible(routine, visible)) return visible.is(payload.formerAuthor) ? { kind: "routine.deleted", routineId: routine.id } : undefined;
      const shown = routineForViewer(routine, visible);
      return shown === routine ? payload : { ...payload, routine: shown };
    }
    case "routine.run": {
      const run = field("run");
      return routineRunVisible(run, visible) ? payload : undefined;
    }
    case "webhook": {
      const webhook = field("webhook");
      if (!webhookVisible(webhook, visible)) return visible.is(payload.formerAuthor) ? { kind: "webhook.deleted", webhookId: webhook.id } : undefined;
      return { ...payload, webhook: automationForViewer(webhook, visible) };
    }
    case "webhook.attempt": {
      // What came in and why it failed are its author's alone.
      const webhook = ctx.webhook(str(field("attempt").webhookId));
      return webhook && webhookVisible(webhook, visible) && !visible.anothersRoutine(webhook) ? payload : undefined;
    }
    case "app-trigger": {
      const trigger = field("trigger");
      if (!visible.bot(str(payload.botId))) return undefined;
      if (!visible.automationShown(trigger)) return visible.is(payload.formerAuthor) ? { kind: "app-trigger.deleted", triggerId: trigger.id } : undefined;
      return { ...payload, trigger: automationForViewer(trigger, visible) };
    }
    case "app-trigger.attempt": {
      const trigger = ctx.appTrigger?.(str(field("attempt").triggerId));
      return visible.bot(str(payload.botId)) && trigger && !visible.anothersRoutine(trigger) ? payload : undefined;
    }
    case "runtime":
      return visible.thread(str(field("event").threadId)) ? payload : undefined;
    case "screen":
      return visible.bot(str(payload.botId)) && visible.thread(str(payload.threadId)) ? payload : undefined;
    case "computer":
      return visible.bot(str(payload.botId)) ? payload : undefined;
    case "computer-control": {
      if (!visible.bot(str(payload.botId))) return undefined;
      // A plea for a hand from someone else's private chat names its site and reason: held is all that is shared.
      const help = field("help");
      if (typeof help.threadId !== "string" || !visible.hides(help.threadId)) return payload;
      const { help: _help, ...rest } = payload;
      return { ...rest, helpReason: null };
    }
    case "board.item":
      return visible.group(str(payload.groupId)) && visible.thread(str(payload.threadId)) ? payload : undefined;
    case "config":
    case "routine.deleted":
    case "webhook.deleted":
      return payload;
    default:
      // A frame kind added later is sent only when it names nothing hidden.
      if (typeof payload.threadId === "string" && !visible.thread(payload.threadId)) return undefined;
      if (typeof payload.botId === "string" && !visible.bot(payload.botId)) return undefined;
      if (typeof payload.groupId === "string" && !visible.group(payload.groupId)) return undefined;
      return payload;
  }
}

/** Kept current while nothing is restricted, so restricting a bot later withdraws it from this stream. */
export function noteSeen(payload: Record<string, unknown>, seen: StreamSeen): void {
  const id = (value: unknown) => (value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string" ? (value as { id: string }).id : "");
  switch (payload.kind) {
    case "bot": if (id(payload.bot)) seen.bots.add(id(payload.bot)); break;
    case "bot.deleted": if (typeof payload.botId === "string") seen.bots.delete(payload.botId); break;
    case "group": if (id(payload.group)) seen.groups.add(id(payload.group)); break;
    case "group.deleted": if (typeof payload.groupId === "string") seen.groups.delete(payload.groupId); break;
  }
}

/** A room webhook's attempts preview what it posted there, so it is shown only to someone who sees the room as well as the bot. */
export function webhookVisible(value: RoutineRef, visible: Pick<VisibleSet, "everything" | "bot" | "group" | "automationShown">): boolean {
  if (!visible.automationShown(value)) return false;
  if (visible.everything) return true;
  if (typeof value.botId !== "string" || !visible.bot(value.botId)) return false;
  return typeof value.groupId !== "string" || !value.groupId || visible.group(value.groupId);
}

/** A webhook or app trigger as one person is sent it: when someone else made it, without what went wrong or came in,
 * and without the id of a conversation they may not read. The same object when it is theirs. */
export function automationForViewer<T extends RoutineRef>(item: T, visible: VisibleSet): T {
  if (summarized(item, visible)) return summaryOf(item, visible);
  if (!visible.anothersRoutine(item)) return item;
  const shown = { ...item } as Record<string, unknown> & { problem?: { text?: string }; remote?: { error?: string } };
  delete shown.verificationSample;
  if (shown.problem?.text !== undefined) shown.problem = { ...shown.problem, text: "" };
  if (shown.remote?.error !== undefined) { const { error: _error, ...remote } = shown.remote; shown.remote = remote; }
  for (const key of ["sourceThreadId", "preferredThreadId", "lastReportedThreadId"] as const) if (typeof shown[key] === "string" && visible.hides(shown[key] as string)) delete shown[key];
  return shown as T;
}

/** The summary, saying whose it is by name. */
function summaryOf<T extends RoutineRef>(item: T, visible: VisibleSet): T {
  const authorName = visible.authorName(item.createdBy);
  return { ...automationSummary(item), ...(authorName ? { authorName } : {}) };
}

/** Whoever doesn't see one whole gets its summary. A room's is whole or nothing, and its callers ask for the room. */
export function summarized(item: RoutineRef, visible: VisibleSet): boolean {
  return !item.groupId && visible.automationLevel(item) !== "full";
}

/** Seen whole, for what carries content past the lists: an export, the history of its ticks. */
export function routineWhole(value: RoutineRef, visible: VisibleSet): boolean {
  return routineVisible(value, visible) && (visible.everything || visible.automationLevel(value) === "full");
}

/** For a template: the routine goes in whole, stays out and is counted (seen only in summary), or isn't theirs. */
export type RoutineCarry = "whole" | "left-out" | null;
export function routineCarry(value: RoutineRef, visible: VisibleSet): RoutineCarry {
  if (!routineVisible(value, visible)) return null;
  return routineWhole(value, visible) ? "whole" : "left-out";
}

export function routineVisible(value: RoutineRef, visible: VisibleSet): boolean {
  if (visible.everything) return true;
  if (!visible.routineShown(value)) return false;
  if (typeof value.groupId === "string" && value.groupId) return visible.group(value.groupId) || visible.goneRoom(value.groupId);
  return typeof value.botId === "string" && visible.bot(value.botId);
}

/** What a routine says went wrong or came out: its author's words, not for who only looks after the bot. */
const AUTHORS_ONLY = ["checkTrouble", "scriptRun"] as const;

/** A routine as one person is sent it: without the id of a conversation they may not read (the chat a teammate's
 * routine opened for its results), and, when someone else made it, without its error text. The same object when nothing
 * is left out. */
export function routineForViewer<T extends RoutineRef & { checkTrouble?: unknown; scriptRun?: unknown }>(routine: T, visible: VisibleSet): T {
  if (summarized(routine, visible)) return summaryOf(routine, visible);
  const theirs = visible.anothersRoutine(routine) ? AUTHORS_ONLY.filter((key) => routine[key] !== undefined) : [];
  if (!visible.filtersThreads && !theirs.length) return routine;
  const hidden = [...theirs, ...(["sourceThreadId", "resultsThreadId"] as const).filter((key) => typeof routine[key] === "string" && visible.hides(routine[key] as string))];
  if (!hidden.length) return routine;
  const shown = { ...routine };
  for (const key of hidden) delete shown[key];
  return shown;
}

/** A run's prompt and output are its conversation's words: in server mode a run that went into someone's private chat
 * is theirs alone. */
export function routineRunVisible(run: { botId?: unknown; groupId?: unknown; threadId?: unknown; resultsThreadId?: unknown; sourceThreadId?: unknown }, visible: VisibleSet): boolean {
  if (!routineVisible(run, visible)) return false;
  return [run.threadId, run.resultsThreadId, run.sourceThreadId].every((id) => typeof id !== "string" || !id || !visible.hides(id));
}
