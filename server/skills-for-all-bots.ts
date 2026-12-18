// Skills a person keeps on all of their bots on this server. The person's record is the source of truth: one copy per
// person, kept in the skills library's own record format (skill-library.ts) under a root of its own, the per-person form
// of the library's every-bot flag. Each bot of theirs holds a managed copy of it among its own skills, marked as shared,
// so everything that reads a bot's own skills (its prompt index, its engine's skill folders, a bot box, a move, a
// template) reads it with no new path. A bot's copy is brought up to date as its skills are listed, so a bot made later
// gets it, an update rewrites it and a removal takes it away; the bot's own switch for it stays its own.
// Whose bots: in local mode every bot on the server; in server mode each person's own, the ones they own (botOwner), with
// a store of their own (2026-12-17-27). A server several people share without being either has none.
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { DATA_DIR } from "./config.ts";
import { isPersonKey } from "../shared/bot-access.ts";
import { botOwner, type OwnedBot } from "../shared/bot-owner.ts";
import { readLibrarySkillFile, readSkillLibraryIndex, type SkillLibraryEntry } from "./skill-library.ts";
import type { SharedSkillMark } from "./skills.ts";

export const SKILLS_FOR_ALL_BOTS_DIR = "skills-for-all-bots";

/** A bot as far as whose it is: a stand-in (`home`) lives on another server and has its skills there. */
export type AllBotsBot = OwnedBot & { id: string; home?: unknown };

interface Wiring {
  /** Server mode: "all my bots" is each person's own. */
  perPerson?: boolean;
  /** False for a deactivated person, whose skills reach no more bots. */
  active?(person: string): boolean;
  /** Several people sign in to this server: nobody's "all my bots" is known here. */
  sharedWithoutTeam?(): boolean;
  bot(id: string): AllBotsBot | null | undefined;
  bots(): readonly AllBotsBot[];
}

let wiring: Wiring | null = null;

/** Set once by the server; unset (tests of one module, tools) there are no all-bots skills. */
export function wireSkillsForAllBots(next: Wiring | null): void {
  wiring = next;
  stores.clear();
}


export const SHARED_WITHOUT_TEAM = "Several people use this server without it being a Team Cloud, so \"all my bots\" is not available here.";

export const NOT_YOUR_BOTS = "Only the person this bot belongs to can change what is on all of their bots.";

export function allBotsUnavailable(): boolean {
  return !wiring || wiring.sharedWithoutTeam?.() === true;
}


/** Whose each per-person scope is, kept to check it against the key written in its folder. */
const owners = new Map<string, string>();

export const allBotsPerPerson = (): boolean => wiring?.perPerson === true;

/** A person's scope in server mode: a folder name made from their key. */
export function allBotsScopeOfPerson(person: string): string {
  const scope = `p-${createHash("sha256").update(person).digest("hex").slice(0, 32)}`;
  owners.set(scope, person);
  return scope;
}

/** Null for a bot that has no all-bots skills: a stand-in, a bot nobody owns in server mode, or any bot of a server
 * several people share. */
export function allBotsScopeOfBot(bot: AllBotsBot | null | undefined): string | null {
  if (!bot || bot.home || allBotsUnavailable()) return null;
  if (!allBotsPerPerson()) return "mine";
  const owner = botOwner(bot);
  return owner && isPersonKey(owner) ? allBotsScopeOfPerson(owner) : null;
}

/** Whether this scope's skills still reach this bot, read as the bot is now: it may have changed hands since it was listed. */
export function allBotsDeliversTo(botId: string, scope: string): boolean {
  if (allBotsScopeOfBot(wiring?.bot(botId)) !== scope) return false;
  const owner = owners.get(scope);
  return owner === undefined || wiring?.active?.(owner) !== false;
}

export function allBotsRoot(scope: string, dataDir: string = DATA_DIR): string {
  return join(dataDir, SKILLS_FOR_ALL_BOTS_DIR, scope);
}

/** The bots a store reaches: every bot of that person here, the ones made later included. */
export function botsInAllBotsScope(scope: string): AllBotsBot[] {
  return (wiring?.bots() ?? []).filter((bot) => allBotsScopeOfBot(bot) === scope);
}

/** What a bot's copy is checked against: the store's SKILL.md and the files beside it. */
export const entryKey = (entry: Pick<SkillLibraryEntry, "sha256" | "filesSha256">): string => `${entry.sha256}:${entry.filesSha256 ?? ""}`;

const idSchema = z.object({ id: z.string().regex(/^[a-f0-9-]{36}$/), owner: z.string().optional() });
/** `foreign`: the folder's own record names another person, so nothing is read from it or written to it. */
interface StoreState { id: string | null; entries: Record<string, SkillLibraryEntry>; foreign?: true }
/** Each store as last read, so a person with no all-bots skills costs a listing no file reads; dropped on every write. */
const stores = new Map<string, StoreState>();

export function allBotsStore(scope: string): StoreState {
  let state = stores.get(scope);
  if (!state) {
    let id: string | null = null, foreign = false;
    try {
      const parsed = idSchema.safeParse(JSON.parse(readFileSync(join(allBotsRoot(scope), "store.json"), "utf8")));
      if (parsed.success) foreign = parsed.data.owner !== owners.get(scope);
      if (parsed.success && !foreign) id = parsed.data.id;
    } catch {}
    state = { id, entries: id ? readSkillLibraryIndex(allBotsRoot(scope)) : {}, ...(foreign ? { foreign: true as const } : {}) };
    stores.set(scope, state);
  }
  return state;
}

/** The store's id, made on its first write: a bot's copy names it, so a copy that came from another server's store (a
 * moved bot) is that bot's own skill here, never taken away for being missing from this store. */
export function ensureAllBotsStore(scope: string): string | null {
  const { id: current, foreign } = allBotsStore(scope);
  if (current || foreign) return current;
  const id = randomUUID();
  mkdirSync(allBotsRoot(scope), { recursive: true, mode: 0o700 });
  writeFileAtomic(join(allBotsRoot(scope), "store.json"), `${JSON.stringify({ id, owner: owners.get(scope) })}\n`, { mode: 0o600 });
  stores.delete(scope);
  return id;
}

export function forgetAllBotsStore(scope: string): void {
  stores.delete(scope);
}

/** Whether a bot's copy belongs to the store of the bot's person here. A listing brings copies up to date first, so a
 * current copy is of a skill the store still has. */
export function sharedMarkCurrent(botId: string, mark: SharedSkillMark): boolean {
  const scope = allBotsScopeOfBot(wiring?.bot(botId));
  return Boolean(scope && allBotsStore(scope).id === mark.store);
}

/** The store's SKILL.md while it still hashes as stored. */
export function readAllBotsSkill(scope: string, name: string): string | null {
  return readLibrarySkillFile(name, allBotsRoot(scope));
}
