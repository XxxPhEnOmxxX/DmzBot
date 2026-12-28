// Who may see, chat with and change a Team Cloud bot. Four levels, lowest first; a person's level is the highest of what
// everyone in the team gets and what they were given. Admins and the bot's owner can always edit, so neither is listed.
import type { WireBot } from "./wire.ts";
import type { BotVisibility } from "./wire.ts";

export const BOT_ACCESS_LEVELS = ["none", "view", "chat", "edit"] as const;
export type BotAccessLevel = (typeof BOT_ACCESS_LEVELS)[number];
export type GrantedLevel = Exclude<BotAccessLevel, "none">;
export const GRANTED_LEVELS: readonly GrantedLevel[] = ["view", "chat", "edit"];

/** A Team Cloud bot's sharing. `everyone` is what every member of the team may do ("none": only the people added);
 * `people` gives each added person a level by lowercased address, or in server mode by their key. An `@domain` entry
 * covers that domain's addresses. */
export interface BotAccess {
  everyone: BotAccessLevel;
  people: Record<string, GrantedLevel>;
}

export interface BotAccessFields {
  /** What who manages the bot closed on it, field by field, as they left it. Whoever edits the bot without managing it may
   * go down to it and never past it; a field that is not here is theirs. Sent to who edits the bot alone. */
  managerLimits?: Partial<Pick<WireBot, "composio" | "connectorTools" | "connectorScopes" | "mcpServers" | "toolsOff" | "toolsOn" | "capabilityProfile" | "browser" | "helperModel" | "memoryEnabled" | "memoryUpkeep" | "memoryLearnAboutMe" | "voiceNotes">>;
  /** Team Cloud only, and only on the copy sent to someone who can edit the bot: who may see, chat with and change it. */
  access?: BotAccess;
  /** Team Cloud only: what the person this copy was sent to may do with the bot. */
  yourAccess?: BotAccessLevel;
  /** Server mode only, on the copy of who answers for the bot's group and on no other: they manage this bot, so the screen
   * offers its settings as it would to who manages bots, short of what reaches past the bot. */
  yourManage?: true;
  /** Team Cloud only, on everyone's copy: only the people added, whoever looks after the bot and the admins see it, so
   * its shared chats reach no further. */
  onlyPeopleAdded?: true;
  /** Team Cloud only, on everyone's copy: the people of the bot's group see it and its shared chats, though its
   * own sharing names nobody (server/department-access.ts). */
  unitShared?: true;
  /** Team Cloud only, on everyone's copy: besides the bot's group, individual people outside that group were
   * also added to the bot. */
  unitPlusPeople?: true;
  /** Server mode only: the person this copy was sent to manages the bot and does not read its conversations: they may
   * configure it, not open a conversation with it. */
  settingsOnly?: true;
}

/** What a bot is set up with: sent only to who may edit it, which who manages it always may (2026-12-27-87). A
 * conversation's own `alwaysAllow` is a copy of its bot's list, and goes with it. */
export const CONFIG_ONLY_FIELDS = [
  "soul", "soulHash", "soulDrift", "cwd", "alwaysAllow", "mcpServers", "connectorTools", "connectorScopes", "toolScope", "toolsOff", "toolsOn", "capabilityProfile",
  "managerLimits", "connections",
] as const;

export const levelRank = (level: BotAccessLevel | undefined): number => BOT_ACCESS_LEVELS.indexOf(level ?? "none");
export const atLeast = (level: BotAccessLevel | undefined, wanted: BotAccessLevel): boolean => levelRank(level) >= levelRank(wanted);
export const higherLevel = (a: BotAccessLevel, b: BotAccessLevel): BotAccessLevel => (atLeast(a, b) ? a : b);
export const isAccessLevel = (value: unknown): value is BotAccessLevel => (BOT_ACCESS_LEVELS as readonly unknown[]).includes(value);

/** Server mode names a person by this key (server/person-key.ts), never by their address. Its case counts. */
export const isPersonKey = (value: string): boolean => /^p_[\w-]{22}$/.test(value);

/** One spelling for whoever an entry or an owner names: a key as it is, an address lowercased. */
export function personEntry(raw: string): string {
  const entry = raw.trim();
  return isPersonKey(entry) ? entry : entry.toLowerCase();
}

/** A bot nobody set sharing for: what its older visibility setting meant. Everyone could chat with an everyone bot, the
 * listed people with a listed one, and only admins (who edit every bot) with an admins-only one. */
export function accessFromVisibility(visibility: BotVisibility | undefined): BotAccess {
  if (visibility === undefined || visibility === "everyone") return { everyone: "chat", people: {} };
  if (visibility === "admins") return { everyone: "none", people: {} };
  return { everyone: "none", people: Object.fromEntries(visibility.people.map((entry) => [personEntry(entry), "chat" as const])) };
}

/** Who sees the bot at all: everyone when every member may at least view it, else its owner and the people added, else
 * admins only. */
export function visibilityFromAccess(access: BotAccess, owner: string | null): BotVisibility {
  if (access.everyone !== "none") return "everyone";
  const people = [...new Set([...(owner ? [owner] : []), ...Object.keys(access.people)])];
  return people.length ? { people } : "admins";
}

export function entryMatches(entry: string, email: string): boolean {
  return entry.startsWith("@") ? email.endsWith(entry) && email.length > entry.length : entry === email;
}

/** What this address, or this person's key, may do by the bot's sharing alone, before admins and the owner. */
export function sharedLevel(access: BotAccess, email: string): BotAccessLevel {
  const address = personEntry(email);
  let level = access.everyone;
  if (!address) return level;
  for (const [entry, granted] of Object.entries(access.people)) if (entryMatches(entry, address)) level = higherLevel(level, granted);
  return level;
}

export function sameAccess(a: BotAccess, b: BotAccess): boolean {
  const left = Object.entries(a.people), right = b.people;
  return a.everyone === b.everyone && left.length === Object.keys(right).length && left.every(([entry, level]) => right[entry] === level);
}

export interface AccessRequestCardField {
  /** Someone who can view a team bot asks the person this card is in front of to let them chat with it. */
  accessRequest?: { botId: string; botName: string; email: string; name: string };
}

export const ACCESS_REQUEST_OPTIONS = ["Allow", "Not now"] as const;
