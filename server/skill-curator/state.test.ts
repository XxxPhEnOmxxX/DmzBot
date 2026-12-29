import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { DATA_DIR } from "../config.ts";
import { learnSource } from "../skill-learn.ts";
import { applyStagedSkillWrite, listSkills, readSkillFile, removeSkill, setSkillEnabled, stageSkillWrite, undoSkillWrite } from "../skills.ts";
import { forgetSkill, noteSkillUse, readCuration, restartCount } from "./state.ts";

let unique = 0;
const newBot = () => `curation-${process.pid}-${(unique += 1)}`;
const folder = (bot: string) => join(DATA_DIR, "skill-state", bot);
const file = (bot: string) => join(folder(bot), "skill-curator.json");
const md = (name: string, line = "Do it.") => `---\nname: ${name}\ndescription: Use when doing ${name}.\n---\n\n${line}\n`;
function write(bot: string, action: "create" | "update", name: string, line?: string) {
  const staged = stageSkillWrite(bot, { action, targetName: name, files: [{ path: "SKILL.md", content: md(name, line) }], source: learnSource("conversation") });
  if ("error" in staged) throw new Error(staged.error);
  const applied = applyStagedSkillWrite(bot, staged.id);
  if ("error" in applied) throw new Error(applied.error);
  return staged;
}

describe("the curation state of a bot's learned skills", () => {
  it("is empty for a bot nobody noted, and reading writes nothing", () => {
    const bot = newBot();
    expect(readCuration(bot)).toEqual({});
    expect(() => statSync(file(bot))).toThrow();
  });

  it("keeps when a count began and the last use, which never goes back", () => {
    const bot = newBot();
    noteSkillUse(bot, ["invoice"], 100); noteSkillUse(bot, ["invoice", "recap"], 300); noteSkillUse(bot, ["invoice"], 200);
    expect(readCuration(bot)).toEqual({ invoice: { countedSince: 100, lastUsedAt: 300 }, recap: { countedSince: 300, lastUsedAt: 300 } });
    expect(statSync(file(bot)).mode & 0o777).toBe(process.platform === "win32" ? statSync(file(bot)).mode & 0o777 : 0o600);
    expect(Object.keys(JSON.parse(readFileSync(file(bot), "utf8")).skills.invoice).sort()).toEqual(["countedSince", "lastUsedAt"]);
  });

  it("ignores a name that is no skill name, and writes nothing for it", () => {
    const bot = newBot();
    noteSkillUse(bot, ["../x", "__proto__", ""]);
    expect(readCuration(bot)).toEqual({});
  });

  it("starts over, keeping the bad file beside, when it cannot be understood", () => {
    const bot = newBot(), warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mkdirSync(folder(bot), { recursive: true });
    writeFileSync(file(bot), "{ broken");
    expect(readCuration(bot)).toEqual({});
    noteSkillUse(bot, ["invoice"], 5);
    expect(readCuration(bot)).toEqual({ invoice: { countedSince: 5, lastUsedAt: 5 } });
    const kept = readdirSync(folder(bot)).filter((name) => name.startsWith("skill-curator.json.unreadable-"));
    expect(kept.map((name) => readFileSync(join(folder(bot), name), "utf8"))).toEqual(["{ broken"]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("restarts a count, but not of an archived skill", () => {
    const bot = newBot();
    noteSkillUse(bot, ["invoice", "recap"], 100);
    const state = JSON.parse(readFileSync(file(bot), "utf8"));
    state.skills.recap.archived = { at: 200, workDays: 30 };
    writeFileSync(file(bot), JSON.stringify(state));
    restartCount(bot, "invoice", 900); restartCount(bot, "recap", 900);
    expect(readCuration(bot)).toEqual({ invoice: { countedSince: 900 }, recap: { countedSince: 100, lastUsedAt: 100, archived: { at: 200, workDays: 30 } } });
    forgetSkill(bot, "invoice");
    expect(Object.keys(readCuration(bot))).toEqual(["recap"]);
  });
});

describe("what the skills themselves tell the count", () => {
  it("creating, correcting and undoing count as use", () => {
    const bot = newBot(), clock = vi.spyOn(Date, "now");
    try {
      clock.mockReturnValue(1_000); write(bot, "create", "invoice");
      expect(readCuration(bot).invoice).toEqual({ countedSince: 1_000, lastUsedAt: 1_000 });
      const before = readSkillFile(bot, "invoice")!;
      clock.mockReturnValue(2_000); const staged = write(bot, "update", "invoice", "Do it well.");
      expect(readCuration(bot).invoice).toEqual({ countedSince: 1_000, lastUsedAt: 2_000 });
      clock.mockReturnValue(3_000); undoSkillWrite(bot, { stagedId: staged.id, name: "invoice", action: "update", previous: { skillMd: before, source: learnSource("conversation") } });
      expect(readCuration(bot).invoice!.lastUsedAt).toBe(3_000);
    } finally { clock.mockRestore(); }
  });

  it("listing does not count", () => {
    const bot = newBot(); write(bot, "create", "invoice");
    const before = readCuration(bot); listSkills(bot);
    expect(readCuration(bot)).toEqual(before);
  });

  it("removing forgets, so the same name begins again; only switching on from off restarts", () => {
    const bot = newBot(), clock = vi.spyOn(Date, "now");
    try {
      clock.mockReturnValue(1_000); write(bot, "create", "invoice");
      clock.mockReturnValue(2_000); setSkillEnabled(bot, "invoice", true);
      expect(readCuration(bot).invoice!.countedSince).toBe(1_000);
      setSkillEnabled(bot, "invoice", false);
      expect(readCuration(bot).invoice!.countedSince).toBe(1_000);
      clock.mockReturnValue(3_000); setSkillEnabled(bot, "invoice", true);
      expect(readCuration(bot).invoice).toEqual({ countedSince: 3_000 });
      removeSkill(bot, "invoice");
      expect(readCuration(bot)).toEqual({});
      clock.mockReturnValue(4_000); write(bot, "create", "invoice");
      expect(readCuration(bot).invoice!.countedSince).toBe(4_000);
    } finally { clock.mockRestore(); }
  });
});
