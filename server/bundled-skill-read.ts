// What skill_read answers: a built-in skill's guide or one of its files, or why this bot cannot have it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CapabilityId } from "../shared/capabilities.ts";
import { turnedOffText } from "./drivers/agents-tool-groups.ts";
import { missingNeeds, offeredSkills, type BundledSkill } from "./skill-library.ts";

/** Regular files beside SKILL.md; a link is never followed. */
function skillSideFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== "SKILL.md" && entry.name !== "manifest.json")
    .map((entry) => entry.name)
    .sort();
}

export function readBundledSkill(
  skills: readonly BundledSkill[],
  name: string,
  file: string | undefined,
  capabilities: Iterable<string>,
  off: readonly CapabilityId[] = [],
): { ok: true; text: string } | { ok: false; error: string } {
  const known = offeredSkills(skills, capabilities), offered = known.filter((skill) => !missingNeeds(skill, off).length);
  const turnedOff = known.find((skill) => skill.manifest.id === name && !offered.includes(skill));
  if (turnedOff) return { ok: false, error: turnedOffText(`Skill ${name}`, missingNeeds(turnedOff, off)) };
  const skill = offered.find(({ manifest }) => manifest.id === name);
  if (!skill) return { ok: false, error: `No built-in skill ${JSON.stringify(name)} here. Built-in skills: ${offered.map(({ manifest }) => manifest.id).join(", ")}.` };
  const files = skillSideFiles(skill.directory);
  if (file !== undefined) {
    if (!files.includes(file)) return { ok: false, error: `Skill ${name} has no file ${JSON.stringify(file)}. Its files: ${files.join(", ") || "none"}.` };
    return { ok: true, text: readFileSync(join(skill.directory, file), "utf8") };
  }
  const listed = files.length ? `\nOther files there (read one with skill_read file): ${files.join(", ")}.` : "";
  return { ok: true, text: `${skill.instructions}\n\nThis skill's folder (root): ${JSON.stringify(skill.directory)}${listed}` };
}
