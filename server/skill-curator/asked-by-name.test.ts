// skill_read and /name are uses of a learned skill; an answer that gave nothing, the lists and the index are not.
import { describe, expect, it } from "vitest";

import type { AppConfig } from "../config.ts";
import { createSkillsLibraryHost } from "../host/skills-library.ts";
import { learnSource } from "../skill-learn.ts";
import { applyStagedSkillWrite, installSkill, setSkillEnabled, stageSkillWrite } from "../skills.ts";
import type { BotRecord, Store } from "../store.ts";
import { skillsSystemPrompt } from "../skills-index.ts";
import { readCuration } from "./state.ts";

let unique = 0;
const md = (name: string) => `---\nname: ${name}\ndescription: Use when doing ${name}.\n---\n\nDo it.\n`;
function world() {
  const bot = { id: `asked-${process.pid}-${(unique += 1)}`, threadId: "main", modelSelection: { instanceId: "engine", model: "m" } } as BotRecord;
  const host = createSkillsLibraryHost({
    store: { bot: () => undefined, messagesFor: () => [], taskByThread: () => undefined } as unknown as Store, cfg: {} as AppConfig,
    appendSkillRequestCard: () => ({ requestId: "", summary: "" }), instanceOf: (instanceId) => ({ instanceId, driverKind: "claudeAgent" }),
  });
  for (const name of ["invoice", "recap"]) {
    const staged = stageSkillWrite(bot.id, { action: "create", files: [{ path: "SKILL.md", content: md(name) }], source: learnSource("conversation") });
    if ("error" in staged) throw new Error(staged.error);
    applyStagedSkillWrite(bot.id, staged.id);
  }
  installSkill(bot.id, "local", [{ path: "SKILL.md", content: md("imported") }]); setSkillEnabled(bot.id, "imported", true);
  const used = async (act: () => unknown) => {
    const before = readCuration(bot.id);
    await new Promise((done) => setTimeout(done, 3));
    act();
    return Object.entries(readCuration(bot.id)).filter(([name, one]) => one.lastUsedAt !== before[name]?.lastUsedAt).map(([name]) => name);
  };
  return { bot, host, used };
}

describe("a learned skill asked for by its name", () => {
  it("is used by skill_read that answered, not by one that gave nothing", async () => {
    const { bot, host, used } = world();
    expect(await used(() => expect(host.readOwnSkill(bot, "main", "invoice")).toMatchObject({ ok: true }))).toEqual(["invoice"]);
    expect(await used(() => expect(host.readOwnSkill(bot, "main", "invoice", "references/none.md")).toMatchObject({ ok: false }))).toEqual([]);
    expect(await used(() => expect(host.readOwnSkill(bot, "main", "nothing")).toBeNull())).toEqual([]);
    setSkillEnabled(bot.id, "recap", false);
    expect(await used(() => expect(host.readOwnSkill(bot, "main", "recap")).toBeNull())).toEqual([]);
  });

  it("is used by /name, and an imported one keeps no count", async () => {
    const { bot, host, used } = world();
    expect(await used(() => expect(host.expandSkillCommand(bot, "main", "/recap for July", undefined, [], true)).toContain("SKILL.md"))).toEqual(["recap"]);
    expect(await used(() => host.expandSkillCommand(bot, "main", "/imported go", undefined, [], true))).toEqual([]);
    expect(await used(() => host.expandSkillCommand(bot, "main", "the recap for July", undefined, [], true))).toEqual([]);
  });

  it("is not used by the lists nor by the index", async () => {
    const { bot, host, used } = world();
    expect(await used(() => { host.listBotSkills(bot); skillsSystemPrompt(bot); })).toEqual([]);
  });
});
