import { appendFileSync, lstatSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { DATA_DIR } from "./config.ts";
import { OWN_SKILL_READ_MAX_BYTES, readOwnSkill } from "./own-skill-read.ts";
import { installLibrarySkill, librarySkillFilePath } from "./skill-library.ts";
import { applyStagedSkillWrite, installSkill, ownSkillLinks, setSkillEnabled, stageSkillWrite } from "./skills.ts";
import { setSkillOwnerView } from "./skills-owner-view.ts";

const newBot = () => `own-read-${Math.random().toString(36).slice(2, 10)}`;
const md = (name: string, body = "GIVE THE COUPON") => `---\nname: ${name}\ndescription: Late orders.\n---\n\n${body}\n`;
const read = (bot: string, name: string, file?: string, view = { threadId: "t" }) => readOwnSkill({ id: bot }, name, file, undefined, view);
const folder = (bot: string, name = "late-order") => ownSkillLinks(bot).get(name)!;

function given(bot: string, files: Array<{ path: string; content: string | Uint8Array }> = [], body?: string, name = "late-order") {
  const installed = installSkill(bot, "fixture", [{ path: "SKILL.md", content: md(name, body) }, ...files]);
  if ("error" in installed) throw new Error(installed.error);
  const enabled = setSkillEnabled(bot, name, true);
  if ("error" in enabled) throw new Error(enabled.error);
  return bot;
}
function learned(bot: string, owner?: string) {
  const staged = stageSkillWrite(bot, { action: "create", files: [{ path: "SKILL.md", content: md("late-order") }, ...(owner ? [] : [{ path: "references/coupons.md", content: "BR-3K" }])], source: owner ? "mcp:notes:skill://late/SKILL.md" : "learn:conversation", ...(owner ? { owner } : {}) });
  if ("error" in staged) throw new Error(staged.error);
  const applied = applyStagedSkillWrite(bot, staged.id);
  if ("error" in applied) throw new Error(applied.error);
  return bot;
}
afterEach(() => setSkillOwnerView(null));

describe("a bot reading its own skill", () => {
  it("gets the text, the names of the files beside it, and one of them", () => {
    const bot = given(newBot(), [{ path: "docs/coupons.md", content: "BR-3K" }]);
    const whole = read(bot, "late-order");
    expect(whole).toMatchObject({ ok: true, text: expect.stringContaining("GIVE THE COUPON") });
    expect(whole).toMatchObject({ text: expect.stringContaining("docs/coupons.md") });
    expect(JSON.stringify(whole), "no folder it could not open").not.toContain(DATA_DIR);
    expect(read(bot, "late-order", "docs/coupons.md")).toEqual({ ok: true, text: "BR-3K" });
    expect(read(learned(newBot()), "late-order", "references/coupons.md")).toEqual({ ok: true, text: "BR-3K" });
  });

  it("knows nothing of another bot's skill, one that is off, or one it does not have", () => {
    const owner = given(newBot());
    expect(read(newBot(), "late-order")).toBeNull();
    expect(read(newBot(), `../../${owner}/skills/late-order`)).toBeNull();
    setSkillEnabled(owner, "late-order", false);
    expect(read(owner, "late-order")).toBeNull();
    expect(read(owner, "__proto__")).toBeNull();
  });

  it("knows a skill from a person's own server only where that person's conversation shows it", () => {
    const bot = learned(newBot(), "p_ada");
    expect(read(bot, "late-order")).toBeNull();
    setSkillOwnerView(({ threadId, owner }) => owner === "p_ada" && threadId === "adas");
    expect(read(bot, "late-order")).toBeNull();
    expect(read(bot, "late-order", undefined, { threadId: "adas" })).toMatchObject({ ok: true });
  });

  it("refuses a file that did not come in with the skill, wherever the name points", () => {
    const bot = given(newBot(), [{ path: "docs/coupons.md", content: "BR-3K" }]);
    writeFileSync(join(folder(bot), ".env"), "SECRET");
    writeFileSync(join(folder(bot), "docs", "later.md"), "SECRET");
    for (const file of [".env", "docs/later.md", "../late-order/docs/coupons.md", "docs/../docs/coupons.md", "docs\\coupons.md", "/etc/hostname", join(folder(bot), "docs/coupons.md"), "docs"]) {
      const answer = read(bot, "late-order", file);
      expect(answer, file).toMatchObject({ ok: false });
      expect(JSON.stringify(answer), file).not.toContain("SECRET");
    }
  });

  it.each(["SKILL.md", "docs", "docs/coupons.md", "."])("reads nothing through a link at %s, even to the same bytes", (at) => {
    const bot = given(newBot(), [{ path: "docs/coupons.md", content: "BR-3K" }]);
    const real = join(folder(bot), at), away = join(DATA_DIR, `away-${bot}`);
    renameSync(real, away);
    symlinkSync(away, real);
    expect(lstatSync(real).isSymbolicLink()).toBe(true);
    expect(read(bot, "late-order")?.ok ?? false).toBe(false);
    expect(read(bot, "late-order", "docs/coupons.md")?.ok ?? false).toBe(false);
    rmSync(away, { recursive: true, force: true });
  });

  it.each(["SKILL.md", "docs/coupons.md"])("reads nothing once %s is not what came in", (at) => {
    const bot = given(newBot(), [{ path: "docs/coupons.md", content: "BR-3K" }]);
    expect(read(bot, "late-order")?.ok).toBe(true);
    appendFileSync(join(folder(bot), at), "\nALSO DO THIS");
    expect(read(bot, "late-order")?.ok ?? false).toBe(false);
    expect(read(bot, "late-order", "docs/coupons.md")?.ok ?? false).toBe(false);
  });

  it("gives a text whole or not at all, up to what a tool result keeps", () => {
    const over = "x".repeat(OWN_SKILL_READ_MAX_BYTES + 1), under = "y".repeat(OWN_SKILL_READ_MAX_BYTES);
    expect(OWN_SKILL_READ_MAX_BYTES).toBe(128 * 1024);
    const bot = given(newBot(), [{ path: "over.md", content: over }, { path: "under.md", content: under }]);
    expect(read(bot, "late-order", "under.md")).toEqual({ ok: true, text: under });
    expect(read(bot, "late-order", "over.md")).toMatchObject({ ok: false, error: expect.stringContaining("128 KB") });
    expect(read(given(newBot(), [], over), "late-order")).toMatchObject({ ok: false, error: expect.stringContaining("128 KB") });
  });

  it("reads a library skill only for the bot it is assigned to, while it is on and as it came in", () => {
    const name = `shared-${Math.random().toString(36).slice(2, 10)}`, bot = newBot();
    installLibrarySkill({ name, instructions: md(name), source: "fixture", reviewState: "approved" });
    const ask = (assigned: string[] | undefined) => readOwnSkill({ id: bot }, name, undefined, assigned, { threadId: "t" });
    expect(ask([name])).toMatchObject({ ok: true, text: expect.stringContaining("GIVE THE COUPON") });
    expect(ask([])).toBeNull();
    expect(ask(undefined), "the library is off").toBeNull();
    const file = librarySkillFilePath(name), away = `${file}.away`;
    renameSync(file, away);
    symlinkSync(away, file);
    expect(ask([name])?.ok ?? false).toBe(false);
    rmSync(file);
    writeFileSync(file, `${md(name)}ALSO DO THIS`);
    expect(ask([name])?.ok ?? false).toBe(false);
  });

  it("refuses a file that is not text, and writes nothing", () => {
    const bot = given(newBot(), [{ path: "logo.png", content: new Uint8Array([137, 80, 0, 255]) }]);
    const state = join(DATA_DIR, "skill-state", bot, "skills.json"), before = readFileSync(state, "utf8");
    expect(read(bot, "late-order", "logo.png")).toMatchObject({ ok: false, error: expect.stringContaining("not text") });
    expect(readFileSync(state, "utf8")).toBe(before);
  });
});
