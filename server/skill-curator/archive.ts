// Archiving a learned skill: a state of its own that takes it out of the prompt and of the folders engines load, and leaves
// its files and its switch as they are.
import { listSkills, syncSkillLinks } from "../skills.ts";
import type { SkillViewContext } from "../skills-owner-view.ts";
import { archivedSkills, markArchived, unarchive } from "./state.ts";

export function archiveSkill(botId: string, name: string, workDays: number, at: number = Date.now()): void {
  if (!listSkills(botId).some((skill) => skill.name === name)) return;
  markArchived(botId, name, { at, workDays });
  syncSkillLinks(botId);
}

/** Its count begins again. A skill someone switched off comes back switched off. */
export function restoreSkill(botId: string, name: string, byPerson = false): "restored" | "not-archived" {
  if (!unarchive(botId, name, Date.now(), byPerson)) return "not-archived";
  syncSkillLinks(botId);
  return "restored";
}

/** Brings back the archived ones among the skills a turn asked for by name, of those it may see. */
export function restoreAsked(botId: string, names: readonly string[], view: SkillViewContext): void {
  const archived = archivedSkills(botId), asked = names.filter((name) => Object.hasOwn(archived, name));
  if (!asked.length) return;
  const seen = new Set(listSkills(botId, view).map((skill) => skill.name));
  for (const name of asked) if (seen.has(name)) restoreSkill(botId, name);
}

/** The one line a prompt carries for all of them. */
export function archivedNotice(count: number): string {
  return count > 0 ? `\n\n${count} of your learned skills ${count === 1 ? "is" : "are"} archived for lack of use, still yours: skills_list shows ${count === 1 ? "it" : "them"}, and loading one brings it back.` : "";
}
