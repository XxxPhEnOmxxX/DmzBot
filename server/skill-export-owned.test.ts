import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { DATA_DIR, type AppConfig } from "./config.ts";
import { errorReply } from "./host/error-reply.ts";
import { createSkillsLibraryHost } from "./host/skills-library.ts";
import { skillExport } from "./skill-export.ts";
import { applyStagedSkillWrite, installSkill, setSkillEnabled, stageSkillWrite } from "./skills.ts";
import { ownedSkillRefusal, setSkillOwnerView } from "./skills-owner-view.ts";
import type { BotRecord, Store } from "./store.ts";

const skillMd = (name: string) => `---\nname: ${name}\ndescription: Works with ${name}.\n---\n\nFollow the steps.\n`;
const ADA_PRIVATE = "thread-ada-private";
/** Visible to its owner only, in the owner's own private conversation. */
const adaOnly = ({ owner, person, threadId }: { owner: string; person?: string | null; threadId?: string }) =>
  person === owner || (threadId === ADA_PRIVATE && owner === "p_ada");
afterEach(() => {
  setSkillOwnerView(null);
  rmSync(join(DATA_DIR, "skill-state"), { recursive: true, force: true });
});

function setup(threadId: string) {
  const id = `bot-${randomUUID().slice(0, 8)}`;
  const bot = { id, threadId, modelSelection: { instanceId: "engine", model: "m" } } as BotRecord;
  const host = createSkillsLibraryHost({
    store: { bot: () => undefined, messagesFor: () => [], taskByThread: () => undefined } as unknown as Store,
    cfg: {} as AppConfig,
    appendSkillRequestCard: () => ({ requestId: "", summary: "" }),
    instanceOf: (instanceId) => ({ instanceId, driverKind: "claudeAgent" }),
  });
  installSkill(id, "local", [{ path: "SKILL.md", content: skillMd("mine") }]);
  setSkillEnabled(id, "mine", true);
  const staged = stageSkillWrite(id, { action: "create", files: [{ path: "SKILL.md", content: skillMd("pdf") }], source: "mcp:notes:skill://pdf/SKILL.md", owner: "p_ada" });
  if ("error" in staged) throw new Error(staged.error);
  const applied = applyStagedSkillWrite(id, staged.id);
  if ("error" in applied) throw new Error(applied.error);
  setSkillEnabled(id, "pdf", true);
  return { host, bot };
}

describe("exporting a bot or team package", () => {
  it("says which skill can't be exported, not only that something failed", () => {
    const { host, bot } = setup("thread-unreadable");
    let refused: unknown;
    try { skillExport({ ...host, readBotSkillFile: () => null }).collectExportSkills([bot], ["mine"]); } catch (error) { refused = error; }
    expect(errorReply(refused, { method: "POST", path: "/api/x" }, () => undefined).body.error).toBe('Skill "mine" changed or is unavailable and cannot be exported safely');
  });


  for (const [who, threadId] of [["Ben or the owner of a shared bot", "thread-shared-room"], ["Ada, in a bot only hers", ADA_PRIVATE]] as const) {
    it(`never carries Ada's skill from her own MCP server (${who})`, () => {
      setSkillOwnerView(adaOnly);
      const { host, bot } = setup(threadId);
      const exporter = skillExport(host);
      const all = exporter.collectTeamSkills([bot], "all");
      expect(all.ok && [...all.skillsByBot.values()].flat().map((skill) => skill.name)).toEqual(["mine"]);
      expect(all.ok && all.available).toEqual(["mine"]);
      const named = exporter.collectTeamSkills([bot], ["pdf"]);
      expect(named).toMatchObject({ ok: false, error: ownedSkillRefusal("pdf") });
      expect(exporter.checkedExportSkillNames(["pdf"], [bot])).toEqual({ ok: false, error: ownedSkillRefusal("pdf") });
      expect(exporter.checkedExportSkillNames(["mine"], [bot])).toEqual({ ok: true, names: ["mine"] });
      expect([...exporter.collectExportSkills([bot], ["mine", "pdf"]).values()].flat().map((skill) => skill.name)).toEqual(["mine"]);
    });
  }
});
