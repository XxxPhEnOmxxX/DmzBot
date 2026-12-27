import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "./atomic.ts";
import { studioChanged } from "./studio/live.ts";
import { isSkillName } from "../shared/skill-md.ts";

/** What each group gives its bots, by group id. */
export const GROUP_SKILLS_FILE = "group-skills.json";

/** Checks every own entry of `value`, an own "__proto__" key included, and copies it into a null-prototype record;
 * null when any entry is invalid, so a damaged file is neither trusted nor rewritten. */
export function parseSkillAssignments(value: unknown): Record<string, string[]> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const assignments: Record<string, string[]> = Object.create(null);
  for (const [key, names] of Object.entries(value)) {
    if (!Array.isArray(names) || !names.every((name) => typeof name === "string" && isSkillName(name))) return null;
    assignments[key] = [...names];
  }
  return assignments;
}

const has = (assignments: Record<string, string[]>, key: string): boolean => Object.hasOwn(assignments, key);

type AssignmentsRead = { assignments: Record<string, string[]> } | { error: string };

function readAssignmentsState(root: string, file: string): AssignmentsRead {
  let text: string;
  try {
    text = readFileSync(join(root, file), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { assignments: Object.create(null) };
    return { error: `${file} could not be read` };
  }
  try {
    const assignments = parseSkillAssignments(JSON.parse(text));
    if (assignments) return { assignments };
  } catch {}
  return { error: `${file} is invalid` };
}

const NONE: ReadonlySet<string> = new Set();

export interface GroupSkills {
  /** The library skills given to this group itself: never those of the group above or below (Q854). */
  forUnit(unitId: string | undefined): ReadonlySet<string>;
  /** The ids of the groups that pass `skill` on to their bots. */
  withSkill(skill: string): string[];
}

/** A file that cannot be read grants nothing. */
export function readGroupSkills(root: string): GroupSkills {
  const state = readAssignmentsState(root, GROUP_SKILLS_FILE);
  const assignments: Record<string, string[]> = "error" in state ? Object.create(null) : state.assignments;
  return {
    forUnit: (unitId) => (unitId && has(assignments, unitId) ? new Set(assignments[unitId]) : NONE),
    withSkill: (skill) => Object.keys(assignments).filter((unitId) => assignments[unitId]!.includes(skill)),
  };
}

/** Gives `skill` to exactly these groups; `lives` says which ids are groups now. */
export function setSkillGroups(
  skill: string,
  groups: readonly string[],
  root: string,
  lives: (unitId: string) => boolean,
): { groups: string[] } | { error: string } {
  const state = readAssignmentsState(root, GROUP_SKILLS_FILE);
  if ("error" in state) return state;
  const wanted = new Set(groups);
  const unknown = [...wanted].filter((unitId) => !lives(unitId));
  if (unknown.length) return { error: `no such group: ${unknown.join(", ")}` };
  const next: Record<string, string[]> = Object.create(null);
  for (const unitId of new Set([...Object.keys(state.assignments), ...wanted])) {
    if (!lives(unitId)) continue;
    const names = new Set((has(state.assignments, unitId) ? state.assignments[unitId]! : []).filter((one) => one !== skill));
    if (wanted.has(unitId)) names.add(skill);
    if (names.size) next[unitId] = [...names].sort();
  }
  mkdirSync(root, { recursive: true, mode: 0o700 });
  writeFileAtomic(join(root, GROUP_SKILLS_FILE), `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  studioChanged();
  return { groups: [...wanted] };
}
