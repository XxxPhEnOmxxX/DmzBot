import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

// config.ts resolves DATA_DIR at import time; isolate before importing.
process.env.DMZ_DATA_DIR = mkdtempSync(join(tmpdir(), "dmz-owned-spread-"));

const skills = await import("./skills.ts");
const owned = await import("./skills-owned.ts");
const library = await import("./skill-library.ts");
const share = await import("./skill-share.ts");
const migration = await import("./skills-library-migration.ts");
const everywhere = await import("./skills-for-all-bots.ts");
const ops = await import("./skills-for-all-bots-ops.ts");
const { createSkillsForAllBotsHost } = await import("./host/skills-for-all-bots-host.ts");
const { personKeyOf } = await import("./person-key.ts");
const { learnSource } = await import("./skill-learn.ts");

const SKILL = (name: string) => `---\nname: ${name}\ndescription: Reads PDFs.\n---\n\n# ${name}\n\nDo it.\n`;
const unique = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
const NAMED = /own MCP server/i;

/** Ada's import, applied: the manifest entry carries her key. Learned source so only the owner stops the spread. */
function adaImports(botId: string, name = "pdf", owner: string | null = "p_ada"): void {
  const staged = skills.stageSkillWrite(botId, { action: "create", files: [{ path: "SKILL.md", content: SKILL(name) }], source: learnSource("conversation"), ...(owner ? { owner } : {}) });
  if ("error" in staged) throw new Error(staged.error);
  const applied = skills.applyStagedSkillWrite(botId, staged.id, { expectedSha256: staged.sha256 });
  if ("error" in applied) throw new Error(applied.error);
}

/** Whose all these bots are. */
const OWNER = personKeyOf("ada");
interface Bot { createdBy?: string; id: string; name: string; section?: string; assignedSkills?: string[]; color: string; threadId: string }
let bots: Bot[] = [];
const newBot = (name: string, section = "Team"): Bot => {
  const made = { id: unique(name.toLowerCase()), name, section, assignedSkills: [], color: "blue", threadId: unique("t"), createdBy: OWNER };
  bots.push(made);
  return made;
};
const patchAssigned = (botId: string, assigned: string[]) => { bots.find((bot) => bot.id === botId)!.assignedSkills = assigned; };

beforeEach(() => {
  bots = [];
  ops.wireAllBotsSkills({ sharedWithoutTeam: () => false, bot: (id: string) => bots.find((bot) => bot.id === id), bots: () => bots } as never);
});

describe("helpers", () => {
  it("tell which skills of a bot came from a person's own MCP server", () => {
    const ada = newBot("Ada");
    adaImports(ada.id, "pdf");
    adaImports(ada.id, "plain", null);
    expect(owned.isOwnedSkill(ada.id, "pdf")).toBe(true);
    expect(owned.isOwnedSkill(ada.id, "plain")).toBe(false);
    expect(owned.isOwnedSkill(ada.id, "missing")).toBe(false);
    expect([...owned.ownedSkillNames(ada.id)]).toEqual(["pdf"]);
  });
});

describe("sending to another installation", () => {
  it("leaves out the skills that came from a person's own MCP server", () => {
    const ada = newBot("Ada");
    adaImports(ada.id, "pdf");
    adaImports(ada.id, "plain", null);
    expect(owned.listSkillsToSend(ada.id).map((skill) => skill.name)).toEqual(["plain"]);
  });
});

describe("sharing with a teammate", () => {
  it("refuses Ada's skill by name and copies nothing; a skill without an owner still shares", () => {
    const ada = newBot("Ada"), ben = newBot("Ben");
    const root = mkdtempSync(join(tmpdir(), "dmz-owned-lib-"));
    adaImports(ada.id, "pdf");
    const refused = share.shareLearnedSkill({ author: ada, bots, name: "pdf", patchAssigned, root });
    expect(refused).toMatchObject({ error: expect.stringMatching(NAMED) });
    expect(library.listLibrarySkills(root)).toEqual([]);
    expect(ben.assignedSkills).toEqual([]);
    expect(owned.isOwnedSkill(ada.id, "pdf")).toBe(true);
    adaImports(ada.id, "plain", null);
    const ok = share.shareLearnedSkill({ author: ada, bots, name: "plain", patchAssigned, root });
    expect(ok).toMatchObject({ library: "installed" });
    expect(ben.assignedSkills).toEqual(["plain"]);
  });
});

describe("the library", () => {
  it("migration leaves Ada's skill with her and moves the one without an owner", () => {
    const ada = newBot("Ada");
    const root = mkdtempSync(join(tmpdir(), "dmz-owned-lib-"));
    adaImports(ada.id, "pdf");
    adaImports(ada.id, "plain", null);
    const report = migration.migrateBotSkillsToLibrary(ada.id, root);
    expect(report.outcomes.find((outcome) => outcome.name === "pdf")).toMatchObject({ outcome: "skipped", detail: expect.stringMatching(NAMED) });
    expect(report.outcomes.find((outcome) => outcome.name === "plain")?.outcome).toBe("migrated");
    expect(Object.keys(library.readSkillLibraryIndex(root))).toEqual(["plain"]);
    expect(skills.listSkills(ada.id).map((skill) => skill.name)).toEqual(["pdf"]);
  });
});

describe("all the person's bots", () => {
  function host() {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-owned-host-"));
    return createSkillsForAllBotsHost({
      store: {
        bot: (id: string) => bots.find((one) => one.id === id) as never,
        appendMessage: (() => {}) as never,
        patchMessage: (() => {}) as never,
        groupByThread: (() => undefined) as never,
        messagesFor: (() => []) as never,
      },
      dataDir,
      persistence: () => ({ ok: true }),
      noteSkillChange: vi.fn(),
    });
  }

  it("the Skills page refuses Ada's skill and writes no mark; one without an owner goes through", () => {
    const ada = newBot("Ada"), other = newBot("Second");
    adaImports(ada.id, "pdf");
    adaImports(ada.id, "plain", null);
    const made = host();
    const scope = everywhere.allBotsScopeOfBot(ada)!;
    const refused = made.fromSkillsPage(ada as never, "pdf", scope);
    expect(refused).toMatchObject({ status: 409, body: { error: expect.stringMatching(NAMED) } });
    expect(skills.listSkills(ada.id).find((skill) => skill.name === "pdf")?.allBots).toBeUndefined();
    expect(skills.listSkills(other.id).map((skill) => skill.name)).toEqual([]);
    expect(ops.ownCopy(ada.id, "pdf")).toBeNull();
    expect(made.fromSkillsPage(ada as never, "plain", scope)).toMatchObject({ status: 200 });
    expect(skills.listSkills(other.id).map((skill) => skill.name)).toEqual(["plain"]);
  });

  it("skill_manage with all_bots refuses a skill that comes with an owner", async () => {
    const ada = newBot("Ada"), other = newBot("Second");
    const made = host();
    const body = { action: "create", all_bots: true, skill_md: SKILL("notes-pdf"), source: "mcp:notes:skill://pdf/SKILL.md", owner: "p_ada" };
    const result = await made.stage(ada as never, "t1", body, () => "full-access", async (asked) => asked, () => true, OWNER);
    expect(result).toMatchObject({ status: 422, body: { error: expect.stringMatching(NAMED) } });
    expect(skills.listSkills(other.id).map((skill) => skill.name)).not.toContain("notes-pdf");
    expect(skills.listSkills(ada.id).map((skill) => skill.name)).not.toContain("notes-pdf");
  });
});
