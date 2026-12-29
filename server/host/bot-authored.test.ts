// What a bot changes by itself in its memory, skills and flows, in the Activity with the bot as its author (2026-12-27-82).
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";

const home = mkdtempSync(join(tmpdir(), "dmz-bot-authored-"));
const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa";
let authored: typeof import("./bot-authored.ts");
let activity: typeof import("../admin-activity.ts");
let journal: typeof import("../memory-journal.ts");
let workspace: typeof import("../workspace.ts");
let audience: typeof import("../audience.ts");
let turn: { key: string; person: string | null; automation?: string } | null;
let bots = 0, bot = "";

beforeAll(async () => {
  vi.stubEnv("DMZ_DATA_DIR", home);
  [authored, activity, journal, workspace, audience] = await Promise.all([
    import("./bot-authored.ts"), import("../admin-activity.ts"), import("../memory-journal.ts"), import("../workspace.ts"), import("../audience.ts"),
  ]);
});
afterAll(async () => { authored.bindBotAuthored(null); await journal.flushAllMemoryJournals(); await activity.flushAdminActivity(home); vi.unstubAllEnvs(); await removeTempDir(home); });

const bind = (dataDir = home) => authored.bindBotAuthored({
  dataDir,
  bot: (id) => (id === "own" ? { name: "Mine", personal: true } : id === "gone" ? undefined : { name: "Nova", personal: false }),
  turn: () => turn,
  room: (threadId) => threadId.startsWith("room"),
});
beforeEach(() => {
  journal.resetMemoryJournalState();
  rmSync(join(home, "admin-activity"), { recursive: true, force: true });
  bot = `b${++bots}`;
  turn = { key: `turn-${bots}`, person: ANA };
  bind();
});

const rows = async () => {
  await activity.flushAdminActivity(home);
  return activity.readAdminActivityRange(home, { from: new Date(Date.now() - 60_000), to: new Date(Date.now() + 60_000) });
};
const entries = async () => activity.activityEntries([], await rows(), { what: "all" }, (person) => (person === ANA ? "Ana" : undefined));
const lines = async () => (await entries()).map((entry) => (entry.type === "admin" ? [entry.author?.tool, entry.action, entry.author?.layer ?? entry.target?.name, entry.author?.count] : []));
const memberLayer = () => audience.layerId(bot, audience.memberAudience(ANA));
const save = (layer: string, text: string, threadId = "t1") => authored.memoryTool({ botId: bot, threadId }, layer, "memory_update", () => workspace.updateMemory(layer, { action: "append", text }));

describe("a bot's own changes", () => {
  it("name the bot, the tool, the skill and the person it acted for", async () => {
    authored.recordBotChange({ botId: bot, threadId: "t1", tool: "skill_manage", action: "skill.update", skill: "weekly-report" });
    authored.recordBotChange({ botId: bot, threadId: "t1", tool: "workflow_edit", action: "workflow.update", skill: "send-sheet" });
    expect((await rows()).map((row) => row.actor)).toEqual(Array(2).fill({ kind: "bot", botId: bot, name: "Nova", for: { userId: ANA } }));
    const listed = await entries();
    expect(listed).toHaveLength(2);
    expect(listed.find((entry) => entry.type === "admin" && entry.action === "skill.update"))
      .toMatchObject({ who: "Nova", target: { kind: "skill", name: "weekly-report" }, author: { kind: "bot", tool: "skill_manage", count: 1, for: { person: "Ana" } } });
  });

  it("name the automation, never its author, when one began the turn", async () => {
    turn = { key: "run", person: ANA, automation: "r1" };
    authored.recordBotChange({ botId: bot, threadId: "t1", tool: "skill_manage", action: "skill.update", skill: "weekly-report" });
    expect((await rows())[0]!.actor).toEqual({ kind: "bot", botId: bot, name: "Nova", for: { automation: "r1" } });
    expect(await entries()).toMatchObject([{ author: { for: { automation: "r1" } } }]);
  });

  it("make one line with a count for one tool's changes in a turn, and another in the next turn", async () => {
    for (let index = 0; index < 10; index++) save(memberLayer(), `Fact number ${index}`);
    expect(await lines()).toEqual([["memory_update", "memory.update", "person", 10]]);
    for (const skill of ["one", "two", "one"]) authored.recordBotChange({ botId: bot, threadId: "t1", tool: "skill_manage", action: "skill.update", skill });
    expect((await lines()).find(([tool]) => tool === "skill_manage")).toEqual(["skill_manage", "skill.update", "one, two", 3]);
    turn = { key: "next", person: ANA };
    save(memberLayer(), "Another turn's fact");
    expect((await lines()).filter(([tool]) => tool === "memory_update").map((line) => line[3]).sort()).toEqual([1, 10]);
  });

  it("leave no line for a person's own bot or one that is gone", async () => {
    for (const botId of ["own", "gone"]) authored.recordBotChange({ botId, threadId: "t1", tool: "skill_manage", action: "skill.update", skill: "x" });
    expect(await rows()).toEqual([]);
  });

  it("stay made when the line can't be written", async () => {
    const file = join(home, "not-a-folder");
    writeFileSync(file, "");
    bind(file);
    expect(save(bot, "Kept all the same")).toMatchObject({ ok: true });
    authored.bindBotAuthored({ dataDir: home, bot: () => { throw new Error("broken"); }, turn: () => null, room: () => false });
    expect(save(bot, "Kept too")).toMatchObject({ ok: true });
    await activity.flushAdminActivity(file);
    expect(workspace.readMemoryFile(bot).text).toMatch(/Kept all the same[\s\S]*Kept too/);
  });
});

describe("memory", () => {
  it("says the layer alone: no path, no text, no conversation", async () => {
    const layers = { shared: bot, room: audience.layerId(bot, audience.roomAudience("g1")), person: memberLayer(), key: audience.layerId(bot, audience.subjectAudience("s1")) };
    for (const layer of Object.values(layers)) save(layer, "The Lantern is green", "secret-thread");
    expect((await lines()).map((line) => line[2]).sort()).toEqual(Object.keys(layers).sort());
    const written = JSON.stringify(await rows());
    for (const hidden of ["Lantern", "MEMORY", "secret-thread", "g1", "s1", "--"]) expect(written, hidden).not.toContain(hidden);
  });

  it("counts a file edited in the turn, apart from what the memory tools wrote", async () => {
    workspace.ensureWorkspace(bot);
    authored.beginAuthoredTurn(bot, "t1");
    save(bot, "By the tool");
    journal.endMemoryTurn("t1");
    expect(await lines()).toEqual([["memory_update", "memory.update", "shared", 1]]);

    turn = { key: "edits", person: ANA };
    authored.beginAuthoredTurn(bot, "t1");
    save(bot, "By the tool again");
    mkdirSync(join(workspace.workspaceDir(bot), "memory"), { recursive: true });
    appendFileSync(join(workspace.workspaceDir(bot), "MEMORY.md"), "- by hand\n");
    // The conversation's next turn has begun by the time this one's end is read.
    turn = { key: "later", person: null };
    journal.endMemoryTurn("t1");
    const file = (await rows()).find((row) => row.tool === "memory_file");
    expect(file).toMatchObject({ action: "memory.update", layer: "shared", actor: { for: { userId: ANA } } });
  });

  it("counts background upkeep as the bot's, with nobody behind it, and a person's edit or the server's own log line as neither", async () => {
    workspace.ensureWorkspace(bot);
    journal.recordMemoryChange(bot, { path: "MEMORY.md", actor: "upkeep", via: "capture", threadId: "room-1", before: "", after: "a\n" });
    journal.recordMemoryChange(bot, { path: "memory/x.md", actor: "upkeep", via: "capture", threadId: "room-1", before: null, after: "b\n" });
    journal.recordMemoryChange(bot, { path: "MEMORY.md", actor: "person", via: "api", before: "a\n", after: "c\n" });
    journal.journalTurnWrite(bot, workspace.memoryLogPath(new Date()), "t1", () => workspace.appendMemoryLog(bot, "Answered"));
    expect(await lines()).toEqual([["memory_upkeep", "memory.update", "shared", 2]]);
    expect((await rows())[0]!.actor).toEqual({ kind: "bot", botId: bot, name: "Nova" });
  });
});

it("tells the background skill review from the bot's own skill_manage", async () => {
  authored.asSkillReview(() => authored.recordBotChange({ botId: bot, threadId: "t1", tool: "skill_manage", action: "skill.update", skill: "one" }));
  authored.recordBotChange({ botId: bot, threadId: "t1", tool: "skill_manage", action: "skill.update", skill: "two" });
  expect((await lines()).sort()).toEqual([["skill_manage", "skill.update", "two", 1], ["skill_review", "skill.update", "one", 1]]);
});

describe("the skill curator's changes", () => {
  const curator = () => Promise.all([import("../skill-curator/state.ts"), import("../skill-curator/archive.ts")]);
  const names = ["one", "two", "three"];

  it("make one line with a count for what one pass archived, by the bot and for nobody", async () => {
    const [state] = await curator();
    for (const name of names) state.markArchived(bot, name, { at: 1, workDays: 30 });
    expect(await lines()).toEqual([["skill_curator", "skill.archive", "one, two, three", 3]]);
    expect((await rows())[0]!.actor).toEqual({ kind: "bot", botId: bot, name: "Nova" });
  });

  it("tell of a skill brought back, by asking or by using it, and of no other use", async () => {
    const [state, archive] = await curator();
    for (const name of names) state.markArchived(bot, name, { at: 1, workDays: 30 });
    await rows();
    archive.restoreSkill(bot, "one"); archive.restoreSkill(bot, "one");
    state.noteSkillUse(bot, ["two", "fresh"]); state.noteSkillUse(bot, ["two"]);
    expect((await lines()).filter(([, action]) => action === "skill.restore")).toEqual([["skill_curator", "skill.restore", "one, two", 2]]);
  });

  it("leave a person's own bot out", async () => {
    const [state] = await curator();
    state.markArchived("own", "one", { at: 1, workDays: 30 }); state.noteSkillUse("own", ["one"]);
    expect(await rows()).toEqual([]);
  });

  it("stay done when the line cannot be written, and tell of nothing that was not kept", async () => {
    const [state] = await curator(), warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = join(home, "not-a-folder"); writeFileSync(file, "");
    bind(file);
    state.markArchived(bot, "one", { at: 1, workDays: 30 });
    await activity.flushAdminActivity(file);
    expect(Object.keys(state.archivedSkills(bot))).toEqual(["one"]);
    bind();
    mkdirSync(join(home, "skill-state", "blocked", "skill-curator.json"), { recursive: true });
    state.markArchived("blocked", "one", { at: 1, workDays: 30 });
    expect(await rows()).toEqual([]);
    warn.mockRestore();
  });
});
