// An archived skill (2026-12-27-92, R8, R9, R11, R12): out of the prompt and the links, whole on disk, back when asked for.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RuntimeEvent } from "../../shared/runtime-events.ts";
import type { AppConfig } from "../config.ts";
import { callSkillTool } from "../drivers/agents-skill-tools.ts";
import { startSkillUsageHost } from "../host/skill-usage-host.ts";
import { createSkillsLibraryHost } from "../host/skills-library.ts";
import { skillWriteRequest } from "../skill-patch.ts";
import { runReviewTool, skillReviewPrompt } from "../skill-review.ts";
import { skillSwitchTarget } from "../skill-switch.ts";
import { syncTaskSkillLinks } from "../skill-task-links.ts";
import { applyStagedSkillWrite, listSkills, readManifest, readSkillFile, setSharedSkillMark, setSkillEnabled, skillTarget, stageSkillWrite, syncSkillLinks } from "../skills.ts";
import { skillsSystemPrompt } from "../skills-index.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import { TASK_WORKSPACES_DIR, workspaceDir } from "../workspace.ts";
import { archivedNotice, archiveSkill, restoreSkill } from "./archive.ts";
import { readCuration, skillInUse } from "./state.ts";

const AT = Date.UTC(2026, 11, 29, 12), LATER = AT + 86_400_000;
let unique = 0;
const md = (name: string, line = "Do it.") => `---\nname: ${name}\ndescription: Use when doing ${name}.\n---\n\n${line}\n`;
function learn(bot: string, name: string) {
  const staged = stageSkillWrite(bot, { action: "create", files: [{ path: "SKILL.md", content: md(name) }, { path: "references/more.md", content: "More." }], source: "learn:conversation" });
  if ("error" in staged) throw new Error(staged.error);
  const applied = applyStagedSkillWrite(bot, staged.id);
  if ("error" in applied) throw new Error(applied.error);
}
function world(...names: string[]) {
  const bot = { id: `archive-${process.pid}-${(unique += 1)}`, threadId: "main", modelSelection: { instanceId: "engine", model: "m" } } as BotRecord;
  const host = createSkillsLibraryHost({
    store: { bot: () => undefined, messagesFor: () => [], taskByThread: () => undefined } as unknown as Store, cfg: {} as AppConfig,
    appendSkillRequestCard: () => ({ requestId: "", summary: "" }), instanceOf: (instanceId) => ({ instanceId, driverKind: "claudeAgent" }),
  });
  for (const name of names) learn(bot.id, name);
  return { id: bot.id, bot, host };
}
const linkOf = (bot: string, name: string) => join(workspaceDir(bot), ".claude/skills", name);
const fileOf = (bot: string, name: string) => join(skillTarget(workspaceDir(bot), name, readManifest(bot)[name]!), "SKILL.md");
const filesUnder = (dir: string): Record<string, string> => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).map((path) => [path, `${statSync(path).mode} ${readFileSync(path, "utf8")}`]));
const archivedIn = (bot: string) => Object.entries(readCuration(bot)).filter(([, one]) => one.archived).map(([name]) => name);
/** skills_list as the bot reads it, from what the server would send. */
async function toolText(rows: unknown[], query?: string): Promise<string> {
  return (await callSkillTool("skills_list", query ? { query } : {}, { botId: "b", threadId: "t", client: { api: async () => ({ skills: rows, staged: [] }) } } as never)).text;
}

let clock: ReturnType<typeof vi.spyOn>;
beforeEach(() => { clock = vi.spyOn(Date, "now").mockReturnValue(AT) as never; });
afterEach(() => { clock.mockRestore(); });

describe("archiving", () => {
  it("changes no file of the skill nor its switch, and takes it out of the index and the links", () => {
    const { id, bot } = world("invoice", "recap");
    syncSkillLinks(id); syncTaskSkillLinks(id, "t-1");
    const task = join(TASK_WORKSPACES_DIR, id, "t-1", ".claude/skills/invoice");
    expect([existsSync(linkOf(id, "invoice")), existsSync(task)]).toEqual([true, true]);
    const files = filesUnder(join(workspaceDir(id), "skills")), manifest = readManifest(id);
    archiveSkill(id, "invoice", 30, AT); syncTaskSkillLinks(id, "t-1");
    expect(filesUnder(join(workspaceDir(id), "skills"))).toEqual(files);
    expect(readManifest(id)).toEqual(manifest);
    expect([existsSync(linkOf(id, "invoice")), existsSync(task), existsSync(linkOf(id, "recap"))]).toEqual([false, false, true]);
    expect(skillsSystemPrompt(bot)).not.toContain("invoice");
    expect(skillsSystemPrompt(bot)).toContain("- recap:");
    const row = listSkills(id).find((skill) => skill.name === "invoice")!;
    expect([row.enabled, row.archived, skillInUse(row)]).toEqual([true, { at: AT, workDays: 30 }, false]);
  });

  it("an archived skill nobody knows is not made", () => {
    const { id } = world("invoice");
    archiveSkill(id, "nothing", 30, AT);
    expect(Object.keys(readCuration(id))).toEqual(["invoice"]);
  });
});

describe("the line that says there are archived skills", () => {
  it("is the same for any number, last, also with no other skill, and only for a turn that has skills_list", () => {
    const { id, bot, host } = world("a-one", "a-two", "a-three", "a-four", "a-five", "kept");
    archiveSkill(id, "a-one", 30, AT);
    expect(skillsSystemPrompt(bot, undefined, undefined, {}, true, true).endsWith(archivedNotice(1))).toBe(true);
    for (const name of ["a-two", "a-three", "a-four", "a-five"]) archiveSkill(id, name, 30, AT);
    const listed = skillsSystemPrompt(bot, undefined, undefined, {}, true, true);
    expect(listed).toBe(`${skillsSystemPrompt(bot)}${archivedNotice(5)}`);
    expect(archivedNotice(5).trim().split("\n")).toHaveLength(1);
    expect([archivedNotice(1), archivedNotice(5)].every((line) => line.includes("skills_list"))).toBe(true);
    archiveSkill(id, "kept", 30, AT);
    expect(skillsSystemPrompt(bot, undefined, undefined, {}, true, true)).toBe(archivedNotice(6));
    expect(skillsSystemPrompt(bot)).toBe("");
    expect(host.skillsIndex(bot, "main", undefined, null, undefined, true, true)).toContain(archivedNotice(6));
    expect(host.skillsIndex(bot, "main", undefined, null, undefined, false, true)).toContain(archivedNotice(6));
    expect(host.skillsIndex(bot, "main")).not.toContain("archived");
  });

  it("with none archived, not a byte of the prompt changes", () => {
    const { bot } = world("invoice");
    expect(skillsSystemPrompt(bot, undefined, undefined, {}, true, true)).toBe(skillsSystemPrompt(bot));
    expect(archivedNotice(0)).toBe("");
  });

  it("is asked for by a direct turn that has the tool, and never by a room", () => {
    const calls = readFileSync("server/index.ts", "utf8").split("skillsHost.skillsIndex(").slice(1).map((rest) => rest.slice(0, rest.indexOf(") }")));
    expect(calls).toHaveLength(3);
    const [preview, direct, room] = ["bot, undefined", "store.bot(bot.id) ?? bot, threadId", "bot, threadId"].map((start) => calls.find((call) => call.startsWith(start))!);
    expect(preview).toContain('agentsMounted && skillAuthoringEnabled(cfg) && can.allows("skills_list")');
    expect(direct).toContain('Boolean(integrations.agents) && skillAuthoring && can.allows("skills_list")');
    expect(room).toMatch(/undefined, opensFiles\)$/);
  });
});

describe("skills_list", () => {
  it("shows it archived, with the date, and the path only to a bot that opens files; neither listing nor searching restores", async () => {
    const { id, bot, host } = world("invoice", "recap");
    const before = await toolText(host.harnessListing(id, host.listBotSkills(bot), true));
    archiveSkill(id, "invoice", 30, AT);
    const text = await toolText(host.harnessListing(id, host.listBotSkills(bot), true));
    const line = text.split("\n").find((one) => one.startsWith("- invoice"))!;
    expect(line).toContain("archived 2026-12-29");
    expect(line).toContain(JSON.stringify(fileOf(id, "invoice")));
    expect(text).toContain("skill_read");
    expect(before).not.toContain("archived");
    expect(text.split("\n").find((one) => one.startsWith("- recap"))).toBe(before.split("\n").find((one) => one.startsWith("- recap")));
    expect(await toolText(host.harnessListing(id, host.listBotSkills(bot), false))).not.toContain(workspaceDir(id));
    const found = await toolText(host.harnessListing(id, host.listBotSkills(bot), true), "invoice");
    expect(found).toContain("- invoice (archived: load it with skill_read to use it again)");
    expect(archivedIn(id)).toEqual(["invoice"]);
  });

  it("shows one that is also off as off, with no path", async () => {
    const { id, bot, host } = world("invoice");
    archiveSkill(id, "invoice", 30, AT); setSkillEnabled(id, "invoice", false);
    const text = await toolText(host.harnessListing(id, host.listBotSkills(bot), true));
    expect(text).toMatch(/- invoice \(disabled, archived 2026-12-29/);
    expect(text).not.toContain(workspaceDir(id));
  });
});

describe("coming back", () => {
  it("by skill_read and by /name, which already answer with it, and the count begins again", () => {
    const { id, bot, host } = world("invoice", "recap");
    archiveSkill(id, "invoice", 30, AT); archiveSkill(id, "recap", 30, AT);
    clock.mockReturnValue(LATER as never);
    expect(host.readOwnSkill(bot, "main", "invoice")).toMatchObject({ ok: true, text: expect.stringContaining("Do it.") });
    expect(host.expandSkillCommand(bot, "main", "/recap go", undefined, [], true)).toContain(JSON.stringify(fileOf(id, "recap")));
    expect(readCuration(id)).toEqual({ invoice: { countedSince: LATER, lastUsedAt: LATER }, recap: { countedSince: LATER, lastUsedAt: LATER } });
    expect(skillsSystemPrompt(bot)).toContain("- invoice:");
    expect(existsSync(linkOf(id, "invoice"))).toBe(true);
  });

  it("by its file, at the end of the turn that opened it", async () => {
    const { id } = world("invoice"), listeners: Array<(event: RuntimeEvent) => void> = [];
    archiveSkill(id, "invoice", 30, AT);
    const messages = [{ id: "m", role: "bot", kind: "activity", turnId: "turn", tool: { name: "Read", input: JSON.stringify({ file_path: fileOf(id, "invoice") }) } }] as unknown as Message[];
    startSkillUsageHost({ bus: { subscribe: (listener) => listeners.push(listener) }, store: { activePath: () => messages, botByThread: () => ({ id }), groupByThread: () => undefined } as never, cfg: () => ({}) as AppConfig, ignore: () => false });
    for (const listener of listeners) listener({ type: "turn.completed", threadId: "t", turnId: "turn" } as RuntimeEvent);
    await new Promise((done) => setImmediate(done));
    expect(archivedIn(id)).toEqual([]);
  });

  it("by a correction", () => {
    const { id } = world("invoice");
    archiveSkill(id, "invoice", 30, AT);
    const request = skillWriteRequest({ action: "patch", skill_name: "invoice", old_string: "Do it.", new_string: "Do it well." }, (name) => readSkillFile(id, name)) as Record<string, unknown>;
    const staged = stageSkillWrite(id, { action: "update", targetName: "invoice", files: [{ path: "SKILL.md", content: request.skill_md as string }], source: "learn:conversation" });
    if ("error" in staged) throw new Error(staged.error);
    expect(archivedIn(id)).toEqual(["invoice"]);
    applyStagedSkillWrite(id, staged.id);
    expect(archivedIn(id)).toEqual([]);
  });

  it("switched off, it comes back off, and is not read", () => {
    const { id, bot, host } = world("invoice");
    archiveSkill(id, "invoice", 30, AT); setSkillEnabled(id, "invoice", false);
    expect(host.readOwnSkill(bot, "main", "invoice")).toBeNull();
    expect([archivedIn(id), readManifest(id).invoice!.enabled]).toEqual([[], false]);
  });

  it("not by its switch, which changes only the switch", () => {
    const { id } = world("invoice");
    archiveSkill(id, "invoice", 30, AT);
    const before = readCuration(id);
    clock.mockReturnValue(LATER as never);
    setSkillEnabled(id, "invoice", false); setSkillEnabled(id, "invoice", true);
    expect(readCuration(id)).toEqual(before);
    expect(skillSwitchTarget("invoice", "enable", { kind: "own", enabled: true, archived: true, text: md("invoice") })).toEqual({ error: expect.stringMatching(/already on.*archived.*skill_read/) });
  });

  it("by a person, from zero; one that is not archived stays as it was", () => {
    const { id } = world("invoice");
    archiveSkill(id, "invoice", 30, AT);
    clock.mockReturnValue(LATER as never);
    expect([restoreSkill(id, "invoice"), restoreSkill(id, "invoice"), restoreSkill(id, "nothing")]).toEqual(["restored", "not-archived", "not-archived"]);
    expect(readCuration(id)).toEqual({ invoice: { countedSince: LATER } });
    expect(existsSync(linkOf(id, "invoice"))).toBe(true);
  });

  it("when it goes to all the person's bots, which is no longer a skill only this bot learned", () => {
    const { id } = world("invoice");
    archiveSkill(id, "invoice", 30, AT);
    setSharedSkillMark(id, "invoice", { store: "s", sha256: "x" });
    expect(archivedIn(id)).toEqual([]);
  });
});

describe("a second skill of an archived one", () => {
  it("is refused under its name, and the refusal says how to get it back", () => {
    const { id } = world("invoice");
    const make = () => stageSkillWrite(id, { action: "create", files: [{ path: "SKILL.md", content: md("invoice") }], source: "learn:conversation" });
    const before = make();
    archiveSkill(id, "invoice", 30, AT);
    expect(before).toEqual({ error: expect.not.stringContaining("archived") });
    expect(make()).toEqual({ error: expect.stringMatching(/"invoice" already exists.*archived.*skill_read/) });
    expect(archivedIn(id)).toEqual(["invoice"]);
  });

  it("is not made by the automatic review, which sees it archived", () => {
    const skill = { name: "invoice", description: "Use when doing invoice.", editable: true, enabled: true, sha256: "x", body: md("invoice") };
    const promptOf = (archived: boolean) => skillReviewPrompt({ botName: "Ada", transcript: "hi", skills: [archived ? { ...skill, archived: true } : skill] } as never);
    expect(promptOf(true)).toMatch(/- invoice \([^)]*archived for lack of use: patch it to use it again, never create another like it/);
    expect(promptOf(false)).not.toContain("archived");
    expect(runReviewTool({ tool: "list_skills" } as never, [{ ...skill, archived: true }], new Set(), new Map())).toContain("archived");
    expect(readFileSync("server/host/skill-review-host.ts", "utf8")).toContain("archived: true as const");
  });
});
