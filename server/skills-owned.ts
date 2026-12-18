// Which of a bot's skills came from a person's own MCP server (server/skills-owner-view.ts says who may see them).
import { listSkills, readManifest, type SkillListing } from "./skills.ts";

export function isOwnedSkill(botId: string, name: string): boolean {
  return readManifest(botId)[name]?.owner !== undefined;
}
export function ownedSkillNames(botId: string): ReadonlySet<string> {
  return new Set(Object.entries(readManifest(botId)).filter(([, entry]) => entry.owner !== undefined).map(([name]) => name));
}

/** What another installation may be sent: never a skill that came from a person's own MCP server. */
export function listSkillsToSend(botId: string): SkillListing[] {
  const owned = ownedSkillNames(botId);
  return listSkills(botId).filter((skill) => !owned.has(skill.name));
}
