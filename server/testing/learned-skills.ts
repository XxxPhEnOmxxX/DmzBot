import { learnSource } from "../skill-learn.ts";
import { applyStagedSkillWrite, stageSkillWrite, type SkillListing } from "../skills.ts";

export const learnedSkillMd = (name: string, body = "Do it."): string => `---\nname: ${name}\ndescription: Use when doing ${name}.\n---\n\n${body}\n`;

/** A skill the bot wrote in a conversation, applied. */
export function learnSkill(botId: string, name: string, options: { action?: "create" | "update"; body?: string; rulesBy?: "person" | "bot"; text?: string; owner?: string } = {}): SkillListing {
  const staged = stageSkillWrite(botId, {
    action: options.action ?? "create", targetName: name, files: [{ path: "SKILL.md", content: options.text ?? learnedSkillMd(name, options.body) }],
    source: learnSource("conversation"), rulesBy: options.rulesBy, owner: options.owner,
  });
  if ("error" in staged) throw new Error(staged.error);
  const applied = applyStagedSkillWrite(botId, staged.id);
  if ("error" in applied) throw new Error(applied.error);
  return applied;
}
