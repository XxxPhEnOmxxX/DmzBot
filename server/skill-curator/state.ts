// When each learned skill of a bot was last used, and which ones are archived. Only names and dates, kept outside the folder
// the bot works in: a bot changes its own count only by using a skill.
import { mkdirSync, readFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import { isSkillName } from "../../shared/skill-md.ts";
import { writeFileAtomic } from "../atomic.ts";
import { DATA_DIR } from "../config.ts";

export interface SkillCuration {
  /** The count of unused working days begins after this or the last use, whichever came later. */
  countedSince: number;
  lastUsedAt?: number;
  /** Working days without use at the last pass, once they are enough to say so. Only told, never acted on. */
  idleDays?: number;
  archived?: { at: number; workDays: number };
}
type State = Record<string, SkillCuration>;

const time = z.number().int().nonnegative();
const stateSchema = z.object({
  version: z.literal(1),
  skills: z.record(z.string().refine(isSkillName), z.object({
    countedSince: time,
    lastUsedAt: time.optional(),
    idleDays: time.optional(),
    archived: z.object({ at: time, workDays: time }).optional(),
  })),
});

const curationPath = (botId: string): string => join(DATA_DIR, "skill-state", botId, "skill-curator.json");

/** Null when the file is there and cannot be opened: nothing may be written over it. A file that opens and makes no sense
 * is set aside, and every skill is back in use with its count begun again. */
function load(botId: string): State | null {
  const path = curationPath(botId);
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    console.warn(`[skill curator] the state of bot ${botId} could not be read: ${(error as Error).message}`);
    return null;
  }
  try {
    return stateSchema.parse(JSON.parse(text)).skills;
  } catch {
    const aside = `${path}.unreadable-${Date.now()}`;
    try {
      renameSync(path, aside);
      console.warn(`[skill curator] the state of bot ${botId} was not valid; kept as ${aside}, and its counts begin again`);
      return {};
    } catch (error) {
      console.warn(`[skill curator] the invalid state of bot ${botId} could not be set aside: ${(error as Error).message}`);
      return null;
    }
  }
}

/** `change` says whether it changed anything, and this whether the change was kept. A count that cannot be kept never fails
 * the skill's own change or the turn. */
function update(botId: string, change: (state: State) => boolean): boolean {
  try {
    const state = load(botId);
    if (!state || !change(state)) return false;
    const path = curationPath(botId);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileAtomic(path, `${JSON.stringify({ version: 1, skills: state }, null, 2)}\n`, { mode: 0o600 });
    return true;
  } catch (error) {
    console.warn(`[skill curator] the state of bot ${botId} could not be kept: ${(error as Error).message}`);
    return false;
  }
}

export interface SkillCurated { botId: string; name: string; to: "archived" | "in-use" }
let curated: ((change: SkillCurated) => void) | null = null;
/** Told of each skill archived or brought back, once that is kept. */
export function onSkillCurated(listener: typeof curated): void {
  curated = listener;
}

export function readCuration(botId: string): Record<string, SkillCuration> {
  return load(botId) ?? {};
}

export type ArchivedSkill = NonNullable<SkillCuration["archived"]>;

export function archivedSkills(botId: string): Record<string, ArchivedSkill> {
  return Object.fromEntries(Object.entries(readCuration(botId)).flatMap(([name, entry]) => entry.archived ? [[name, entry.archived]] : []));
}

/** Whether a turn gets the skill: switched on, and not archived. */
export function skillInUse(skill: { enabled: boolean; archived?: unknown }): boolean {
  return skill.enabled && !skill.archived;
}

export function markArchived(botId: string, name: string, archived: ArchivedSkill): void {
  if (!isSkillName(name)) return;
  const kept = update(botId, (state) => {
    const { idleDays: _idleDays, ...entry } = Object.hasOwn(state, name) ? state[name]! : { countedSince: archived.at };
    state[name] = { ...entry, archived };
    return true;
  });
  if (kept) curated?.({ botId, name, to: "archived" });
}

/** The skills the last pass found idle, with their days; every other one is no longer. */
export function noteIdle(botId: string, idle: Readonly<Record<string, number>>): void {
  update(botId, (state) => {
    let changed = false;
    for (const [name, entry] of Object.entries(state)) {
      const days = Object.hasOwn(idle, name) && !entry.archived ? idle[name] : undefined;
      if (entry.idleDays === days) continue;
      if (days === undefined) delete entry.idleDays; else entry.idleDays = days;
      changed = true;
    }
    return changed;
  });
}

export interface SkillCurationShown { state: "idle" | "archived"; since: number; workDays: number }

/** What a list of skills tells of one; nothing when there is nothing to say. */
export function curationShown(entry: SkillCuration | undefined): SkillCurationShown | undefined {
  if (entry?.archived) return { state: "archived", since: entry.archived.at, workDays: entry.archived.workDays };
  return entry?.idleDays ? { state: "idle", since: Math.max(entry.countedSince, entry.lastUsedAt ?? 0), workDays: entry.idleDays } : undefined;
}

/** Whether it was archived and now is not. `byPerson`: their request is what the activity tells, so the bot writes no line. */
export function unarchive(botId: string, name: string, at: number = Date.now(), byPerson = false): boolean {
  const kept = update(botId, (state) => {
    if (!Object.hasOwn(state, name) || !state[name]!.archived) return false;
    state[name] = { countedSince: at };
    return true;
  });
  if (kept && !byPerson) curated?.({ botId, name, to: "in-use" });
  return kept;
}

/** Using an archived skill brings it back, with its count begun again. */
export function noteSkillUse(botId: string, names: Iterable<string>, at: number = Date.now()): void {
  const used = [...new Set(names)].filter(isSkillName);
  if (!used.length) return;
  const back: string[] = [];
  const kept = update(botId, (state) => {
    for (const name of used) {
      if (Object.hasOwn(state, name) && state[name]!.archived) back.push(name);
      const { countedSince, lastUsedAt = 0 } = Object.hasOwn(state, name) && !state[name]!.archived ? state[name]! : { countedSince: at };
      state[name] = { countedSince, lastUsedAt: Math.max(at, lastUsedAt) };
    }
    return true;
  });
  if (kept) for (const name of back) curated?.({ botId, name, to: "in-use" });
}

/** The skill is gone: one made later under its name begins from nothing. */
export function forgetSkill(botId: string, name: string): void {
  update(botId, (state) => Object.hasOwn(state, name) && delete state[name]);
}

/** Someone switched the skill back on. An archived one stays as it is: only restoring brings it back. */
export function restartCount(botId: string, name: string, at: number = Date.now()): void {
  if (!isSkillName(name)) return;
  update(botId, (state) => {
    if (Object.hasOwn(state, name) && state[name]!.archived) return false;
    state[name] = { countedSince: at };
    return true;
  });
}
