import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { DATA_DIR } from "./config.ts";
import { importedSkillRequest } from "./skill-request-card.ts";
import { syncTaskSkillLinks } from "./skill-task-links.ts";
import { skillsSystemPrompt } from "./skills-index.ts";
import { applyStagedSkillWrite, enabledSkillFiles, listBotSkillsWithOrigin, listSkills, readSkillFile, resolveBotSkills, stageSkillWrite } from "./skills.ts";
import { setSkillOwnerView, type SkillViewContext } from "./skills-owner-view.ts";
import { listMigratableSkills } from "./skills-migratable.ts";
import { ensureTaskWorkspace, workspaceDir } from "./workspace.ts";

const SOURCE = "mcp:notes:skill://pdf/SKILL.md";
const skillMd = (name: string) => `---\nname: ${name}\ndescription: Reads PDFs.\n---\n\n# ${name}\n\nDo it.\n`;
const newBot = () => `owner-view-${Math.random().toString(36).slice(2, 10)}`;

/** Ada imports through the same path the bot's skill_manage import takes: card body, staging, approval. */
async function adaImports(bot: string, owner: string | undefined, name = "pdf"): Promise<void> {
  const body = (await importedSkillRequest<Record<string, unknown>>({ action: "import", source: SOURCE }, fetch, undefined, undefined, async () => ({
    skills: [{ source: SOURCE, files: [{ path: "SKILL.md", content: Buffer.from(skillMd(name)) }], skipped: [], ...(owner ? { owner } : {}) }],
  }))) as { importError?: string; skill_md?: string; source?: string; owner?: string };
  if (body.importError) throw new Error(body.importError);
  const staged = stageSkillWrite(bot, { action: "create", files: [{ path: "SKILL.md", content: body.skill_md! }], source: body.source!, owner: body.owner });
  if ("error" in staged) throw new Error(staged.error);
  const applied = applyStagedSkillWrite(bot, staged.id);
  if ("error" in applied) throw new Error(applied.error);
}

const manifestOf = (bot: string) => JSON.parse(readFileSync(join(DATA_DIR, "skill-state", bot, "skills.json"), "utf8")) as Record<string, { owner?: string }>;
const ADA_PRIVATE = "thread-ada-private";
const BEN: { threadId: string; person: string | null } = { threadId: "thread-shared-room", person: "p_ben" };
const ADA: { threadId: string; person: string | null } = { threadId: ADA_PRIVATE, person: "p_ada" };
/** Visible to its owner only, in the owner's own private conversation. */
const adaOnly = ({ owner, person, threadId }: { owner: string; person?: string | null; threadId?: string }) =>
  person === owner || (threadId === ADA_PRIVATE && owner === "p_ada");

afterEach(() => setSkillOwnerView(null));

describe("a skill imported from a person's own MCP server", () => {
  it("keeps its owner in the manifest after approval, and an older manifest without one stays valid", async () => {
    const bot = newBot();
    await adaImports(bot, "p_ada");
    expect(manifestOf(bot).pdf?.owner).toBe("p_ada");
    expect(listSkills(bot).map((skill) => skill.name)).toEqual(["pdf"]);
    expect(JSON.stringify(listSkills(bot))).not.toContain("p_ada");
    const old = newBot();
    await adaImports(old, undefined);
    expect("owner" in manifestOf(old).pdf!).toBe(false);
    expect(listSkills(old)).toHaveLength(1);
  });

  it("is hidden from every reader when no hook says otherwise", async () => {
    const bot = newBot();
    await adaImports(bot, "p_ada");
    expect(resolveBotSkills({ id: bot }, undefined)).toEqual([]);
    expect(resolveBotSkills({ id: bot }, undefined, ADA)).toEqual([]);
    expect(listBotSkillsWithOrigin({ id: bot }, undefined, ADA).skills).toEqual([]);
    expect(enabledSkillFiles({ id: bot }, ["pdf"], undefined, ADA).size).toBe(0);
    expect(readSkillFile(bot, "pdf", ADA)).toBeNull();
    expect(skillsSystemPrompt({ id: bot }, undefined, undefined, ADA)).toBe("");
    syncTaskSkillLinks(bot, ADA_PRIVATE);
    expect(existsSync(join(ensureTaskWorkspace(bot, ADA_PRIVATE), ".claude", "skills", "pdf"))).toBe(false);
  });

  it("reaches Ada in her private conversation and nobody else in a shared bot", async () => {
    const bot = newBot();
    await adaImports(bot, "p_ada");
    setSkillOwnerView(adaOnly);
    for (const reader of [
      (view: SkillViewContext) => resolveBotSkills({ id: bot }, undefined, view).map((skill) => skill.name),
      (view: SkillViewContext) => listBotSkillsWithOrigin({ id: bot }, undefined, view).skills.map((skill) => skill.name),
      (view: SkillViewContext) => [...enabledSkillFiles({ id: bot }, ["pdf"], undefined, view).keys()],
      (view: SkillViewContext) => (readSkillFile(bot, "pdf", view) ? ["pdf"] : []),
      (view: SkillViewContext) => (skillsSystemPrompt({ id: bot }, undefined, undefined, view).includes("- pdf:") ? ["pdf"] : []),
    ]) {
      expect(reader(ADA)).toEqual(["pdf"]);
      expect(reader(BEN)).toEqual([]);
      expect(reader({ threadId: BEN.threadId, person: null })).toEqual([]);
    }
  });

  it("links into Ada's private task folder, not into another thread's or the bot's own", async () => {
    const bot = newBot();
    await adaImports(bot, "p_ada");
    setSkillOwnerView(adaOnly);
    const linked = (threadId: string) => existsSync(join(ensureTaskWorkspace(bot, threadId), ".claude", "skills", "pdf"));
    syncTaskSkillLinks(bot, ADA_PRIVATE);
    syncTaskSkillLinks(bot, BEN.threadId);
    expect(linked(ADA_PRIVATE)).toBe(true);
    expect(linked(BEN.threadId)).toBe(false);
    const { syncSkillLinks } = await import("./skills.ts");
    syncSkillLinks(bot);
    expect(existsSync(join(workspaceDir(bot), ".claude", "skills", "pdf"))).toBe(false);
  });

  it("marks the skill's owner on a migratable copy, so a move to a shared library can refuse it", async () => {
    const bot = newBot();
    await adaImports(bot, "p_ada");
    expect(listMigratableSkills(bot)[0]?.owner).toBe("p_ada");
  });

  it("leaves a skill with no owner exactly as before, with or without a hook", async () => {
    const bot = newBot();
    await adaImports(bot, undefined);
    mkdirSync(workspaceDir(bot), { recursive: true });
    for (const hook of [null, () => false]) {
      setSkillOwnerView(hook);
      expect(resolveBotSkills({ id: bot }, undefined, BEN).map((skill) => skill.name)).toEqual(["pdf"]);
      expect(skillsSystemPrompt({ id: bot }, undefined, undefined, BEN)).toContain("- pdf:");
      expect(readSkillFile(bot, "pdf", BEN)).toContain("# pdf");
      expect([...enabledSkillFiles({ id: bot }, ["pdf"], undefined, BEN).keys()]).toEqual(["pdf"]);
    }
  });
});
