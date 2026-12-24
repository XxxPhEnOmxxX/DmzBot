// What skill_read answers for a skill that is the bot's: its own, or one of the library's it is assigned.
// Security: the name must be a skill that is on for this bot in this conversation, the same ones its index lists, and
// `file` one of the names recorded as the skill came in. No path is ever built from what the bot asked for. The readers
// used here refuse a link at any level and bytes that no longer hash as they came in, and nothing here writes.
import { lstatSync } from "node:fs";
import { dirname } from "node:path";

import { skillFileText } from "./skill-folder.ts";
import { readLibrarySkillFile } from "./skill-library.ts";
import { librarySkillFiles, ownSkillFiles } from "./skill-side-files.ts";
import { directoryEntryState } from "./skill-storage.ts";
import { enabledSkillFiles, listSkills, readSkillFile } from "./skills.ts";
import type { SkillViewContext } from "./skills-owner-view.ts";
import { TOOL_RESULT_MAX_CHARS } from "./tool-results.ts";

/** As much as a tool result keeps: past it the end would be lost, and half a skill is worse than none. */
export const OWN_SKILL_READ_MAX_BYTES = TOOL_RESULT_MAX_CHARS;

export type SkillReadAnswer = { ok: true; text: string } | { ok: false; error: string };

const whole = (text: string, what: string): SkillReadAnswer => Buffer.byteLength(text, "utf8") <= OWN_SKILL_READ_MAX_BYTES
  ? { ok: true, text }
  : { ok: false, error: `${what} is larger than ${OWN_SKILL_READ_MAX_BYTES / 1024} KB, too long to load. Tell the person it has to be split.` };

function plainFile(path: string): boolean {
  try {
    return directoryEntryState(dirname(path)) === "directory" && lstatSync(path).isFile();
  } catch {
    return false;
  }
}

/** Null when the bot has no such skill on, whatever the reason: one that is off, another bot's and one that never was all
 * look the same. */
export function readOwnSkill(bot: Parameters<typeof enabledSkillFiles>[0], name: string, file: string | undefined, assignedLibrary: readonly string[] | undefined, view: SkillViewContext): SkillReadAnswer | null {
  const path = enabledSkillFiles(bot, [name], assignedLibrary, view).get(name);
  if (!path) return null;
  const own = listSkills(bot.id, view).some((skill) => skill.name === name);
  const text = plainFile(path) ? own ? readSkillFile(bot.id, name, view) : readLibrarySkillFile(name) : null;
  const files = text === null ? null : own ? ownSkillFiles(bot.id, name) : librarySkillFiles(name);
  if (text === null || files === null) return { ok: false, error: `Skill ${name} changed since it was approved, so it can't be loaded. Tell the person.` };
  if (file === undefined) {
    const listed = files.length ? `\n\nOther files there (read one with skill_read file): ${files.map((one) => one.path).join(", ")}.` : "";
    return whole(text + listed, `Skill ${name}`);
  }
  const found = files.find((one) => one.path === file);
  if (!found) return { ok: false, error: `Skill ${name} has no file ${JSON.stringify(file)}. Its files: ${files.map((one) => one.path).join(", ") || "none"}.` };
  const content = skillFileText(found.content);
  return content === null ? { ok: false, error: `${file} of skill ${name} is not text.` } : whole(content, `${file} of skill ${name}`);
}
