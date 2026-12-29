// Who wrote a skill's rules (2026-12-27-92, R6): kept in the skill's state, never in its text, and once a person it stays one.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { stageSkillBatch } from "./skill-batch.ts";
import { holdsPersonRules, holdsRulesByPerson, markPersonRules, rulesByOf, skillWriteRequest } from "./skill-patch.ts";
import { applyStagedSkillWrite, listSkills, readManifest, readSkillFile, stageSkillWrite, undoSkillWrite, writeManifest } from "./skills.ts";

const NAME = "meeting-recaps";
const MD = `---\nname: ${NAME}\ndescription: Use when writing meeting recaps.\n---\n\n# Recaps\n\n1. Decisions first.\n`;
const newBot = () => `rules-by-${Math.random().toString(36).slice(2, 10)}`;
const ok = <T extends object>(value: T): Exclude<T, { error: string } | { patchError: string }> => {
  if ("error" in value || "patchError" in value) throw new Error(JSON.stringify(value));
  return value as never;
};

/** One skill_manage call as the server takes it: the request, the stage, the apply. */
function manage(bot: string, body: Record<string, unknown>) {
  const request = ok(skillWriteRequest(body, (name) => readSkillFile(bot, name))) as Record<string, unknown>;
  const staged = ok(stageSkillWrite(bot, {
    action: request.action as "create" | "update", targetName: request.skill_name as string | undefined,
    files: [{ path: "SKILL.md", content: request.skill_md as string }], source: "learn:conversation", rulesBy: rulesByOf(request),
  }));
  ok(applyStagedSkillWrite(bot, staged.id));
  return staged;
}
const create = (bot: string, more: object = {}) => manage(bot, { action: "create", skill_md: MD, source: "conversation", ...more });
const patch = (bot: string, more: object = {}) => {
  const line = `Rule ${Math.random().toString(36).slice(2, 8)}.`;
  return manage(bot, { action: "patch", skill_name: NAME, old_string: "# Recaps\n", new_string: `# Recaps\n\n${line}\n`, ...more });
};
/** A write of the automatic review, or an undo: neither says who wrote the rules. */
const plain = (bot: string, content: string) => ok(applyStagedSkillWrite(bot, ok(stageSkillWrite(bot, { action: "update", targetName: NAME, files: [{ path: "SKILL.md", content }], source: "learn:review" })).id));
const by = (bot: string) => readManifest(bot)[NAME]!.rulesBy;
const protectedByPerson = (bot: string) => holdsRulesByPerson(readManifest(bot)[NAME]!, readSkillFile(bot, NAME));

describe("who wrote a skill's rules", () => {
  it("is the person when the write says person_rules: creating, rewriting or patching", () => {
    const created = newBot(); create(created, { person_rules: true });
    expect(by(created)).toBe("person");

    const rewritten = newBot(); create(rewritten);
    expect([by(rewritten), protectedByPerson(rewritten)]).toEqual([undefined, false]);
    manage(rewritten, { action: "update", skill_name: NAME, skill_md: MD.replace("first", "last"), source: "conversation", person_rules: true });
    expect(by(rewritten)).toBe("person");

    const patched = newBot(); create(patched); patch(patched, { person_rules: true });
    expect([by(patched), protectedByPerson(patched)]).toEqual(["person", true]);
  });

  it("is the bot when it patches its own skill, though the text carries the old mark", () => {
    const bot = newBot(); create(bot); patch(bot);
    expect([by(bot), protectedByPerson(bot), holdsPersonRules(readSkillFile(bot, NAME))]).toEqual(["bot", false, true]);
    patch(bot, { person_rules: true });
    expect(by(bot)).toBe("person");
  });

  it("stays the person after the bot's patch, a review's write and an undo", () => {
    const bot = newBot(); create(bot, { person_rules: true });
    const before = readSkillFile(bot, NAME)!;
    const staged = patch(bot);
    expect(by(bot)).toBe("person");
    expect(undoSkillWrite(bot, { stagedId: staged.id, name: NAME, action: "update", previous: { skillMd: before, source: "learn:conversation" } })).toEqual({ undone: true });
    expect(by(bot)).toBe("person");
    plain(bot, MD.replace("Decisions", "Outcomes"));
    expect([by(bot), protectedByPerson(bot)]).toEqual(["person", true]);
  });

  it("stays the bot after a write that does not say", () => {
    const bot = newBot(); create(bot); patch(bot); plain(bot, MD.replace("Decisions", "Outcomes"));
    expect(by(bot)).toBe("bot");
  });

  it("counts a skill marked before authorship was kept as the person's, also after the bot patches it", () => {
    const bot = newBot(); plainCreate(bot, markPersonRules(MD));
    expect([by(bot), protectedByPerson(bot)]).toEqual([undefined, true]);
    patch(bot);
    expect([by(bot), protectedByPerson(bot)]).toEqual(["person", true]);
  });

  it("reaches a skill written in a batch", async () => {
    const bot = newBot(), item = (name: string, more: object) => ({ action: "create", skill_md: MD.replace(NAME, name), source: "conversation", ...more });
    await stageSkillBatch({
      botId: bot, threadId: "t", value: [item("first-kind", { person_rules: true }), item("second-kind", {})], direct: "auto" as never,
      prepare: async (body) => skillWriteRequest(body, () => null), editable: () => false, appendCard: () => { throw new Error("no card"); },
      applyDirect: (staged) => ok(applyStagedSkillWrite(bot, staged.id)) as never,
    });
    expect(Object.fromEntries(Object.entries(readManifest(bot)).map(([name, entry]) => [name, entry.rulesBy]))).toEqual({ "first-kind": "person", "second-kind": undefined });
  });

  it("is no part of the skill's text nor of what the lists show", () => {
    const bot = newBot(); create(bot, { person_rules: true });
    expect(readSkillFile(bot, NAME)).toBe(markPersonRules(MD));
    expect(listSkills(bot)[0]).not.toHaveProperty("rulesBy");
  });

  it("is read back as written, and a value nobody defined does not open the state", () => {
    const bot = newBot(); create(bot, { person_rules: true });
    const manifest = readManifest(bot); (manifest[NAME] as { rulesBy: string }).rulesBy = "someone"; writeManifest(bot, manifest);
    expect(readManifest(bot)).toEqual({});
  });

  it("is passed by the server's own call to the stage", () => {
    expect(readFileSync("server/index.ts", "utf8")).toMatch(/source: learnSource\(source\),[^\n]*rulesBy: rulesByOf\(body\)/);
  });
});

function plainCreate(bot: string, content: string) {
  ok(applyStagedSkillWrite(bot, ok(stageSkillWrite(bot, { action: "create", files: [{ path: "SKILL.md", content }], source: "learn:conversation" })).id));
}
