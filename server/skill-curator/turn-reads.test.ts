// The uses a finished turn leaves on the bot's own learned skills, through the host that listens to every turn.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { RuntimeEvent } from "../../shared/runtime-events.ts";
import type { AppConfig } from "../config.ts";
import { startSkillUsageHost } from "../host/skill-usage-host.ts";
import { skillsLibraryRoot } from "../skill-library.ts";
import { learnSource } from "../skill-learn.ts";
import { applyStagedSkillWrite, readManifest, setSkillEnabled, skillTarget, stageSkillWrite } from "../skills.ts";
import type { Message, Store } from "../store.ts";
import { TASK_WORKSPACES_DIR, workspaceDir } from "../workspace.ts";
import { noteChildToolCall } from "./skill-reads.ts";
import { readCuration } from "./state.ts";

let unique = 0;
const newId = (prefix: string) => `${prefix}-${process.pid}-${(unique += 1)}`;
function learn(bot: string, name: string, action: "create" | "update" = "create", line = "Do it."): void {
  const staged = stageSkillWrite(bot, { action, targetName: name, files: [{ path: "SKILL.md", content: `---\nname: ${name}\ndescription: Use when doing ${name}.\n---\n\n${line}\n` }], source: learnSource("conversation") });
  if ("error" in staged) throw new Error(staged.error);
  const applied = applyStagedSkillWrite(bot, staged.id);
  if ("error" in applied) throw new Error(applied.error);
}
const fileOf = (bot: string, name: string) => join(skillTarget(workspaceDir(bot), name, readManifest(bot)[name]!), "SKILL.md");

function world(options: { library?: boolean; room?: string[] } = {}) {
  const bot = newId("reader"), thread = newId("thread"), listeners: Array<(event: RuntimeEvent) => void> = [];
  let path: Message[] = [];
  const store = {
    activePath: () => path, botByThread: () => options.room ? undefined : { id: bot }, groupByThread: () => options.room ? { id: "room", memberIds: options.room } : undefined,
  } as unknown as Pick<Store, "activePath" | "botByThread" | "groupByThread">;
  startSkillUsageHost({ bus: { subscribe: (listener) => listeners.push(listener) }, store, cfg: () => ({ features: { skillsLibrary: options.library ?? false } }) as AppConfig, ignore: () => false });
  const finish = async (messages: object[], turnId = "turn") => {
    path = messages.map((message, index) => ({ id: `m-${index}`, ...message })) as unknown as Message[];
    for (const listener of listeners) listener({ type: "turn.completed", threadId: thread, turnId } as RuntimeEvent);
    await new Promise((done) => setImmediate(done));
  };
  return { bot, thread, finish };
}
const tool = (name: string, input: unknown, more: object = {}) => ({ role: "bot", kind: "activity", turnId: "turn", tool: { name, input: JSON.stringify(input) }, ...more });
/** Skills used since they were learned, which counted too. */
const usedSince = async (bot: string, act: () => Promise<void>) => {
  const before = readCuration(bot);
  await new Promise((done) => setTimeout(done, 3));
  await act();
  return Object.entries(readCuration(bot)).filter(([name, one]) => one.lastUsedAt !== before[name]?.lastUsedAt).map(([name]) => name).sort();
};

describe("a finished turn's uses of learned skills", () => {
  it("counts a read by path, by link and by terminal, with the shared library off or on", async () => {
    for (const library of [false, true]) {
      const { bot, thread, finish } = world({ library });
      learn(bot, "invoice"); learn(bot, "recap"); learn(bot, "unread");
      const link = join(TASK_WORKSPACES_DIR, bot, thread, ".claude/skills/recap/SKILL.md");
      expect(await usedSince(bot, () => finish([tool("Read", { file_path: fileOf(bot, "invoice") }), tool("Bash", { command: `cat ${link}` })]))).toEqual(["invoice", "recap"]);
    }
  });

  it("counts a read by a subagent and by an engine's own child agent", async () => {
    const { bot, thread, finish } = world();
    learn(bot, "invoice"); learn(bot, "recap"); learn(bot, "unread");
    noteChildToolCall(thread, { name: "shell", input: JSON.stringify({ command: `cat ${fileOf(bot, "recap")}` }) });
    const subagent = { role: "bot", kind: "subagent", turnId: "turn", subagent: { entries: [{ kind: "text", text: "hi" }, { kind: "tool", name: "Read", input: JSON.stringify({ file_path: fileOf(bot, "invoice") }) }] } };
    expect(await usedSince(bot, () => finish([subagent]))).toEqual(["invoice", "recap"]);
    expect(await usedSince(bot, () => finish([]))).toEqual([]);
  });

  it("counts $name in what the turn was asked, not in what an earlier turn was", async () => {
    const { bot, finish } = world();
    learn(bot, "invoice"); learn(bot, "recap"); learn(bot, "steered");
    const said = (text: string) => ({ role: "user", kind: "text", text });
    expect(await usedSince(bot, () => finish([
      said("$recap please"), { role: "bot", kind: "text", text: "Done.", turnId: "before" },
      said("$invoice for July"), { role: "bot", kind: "text", text: "On it: $recap", turnId: "turn" }, said("also $steered"),
    ]))).toEqual(["invoice", "steered"]);
  });

  it("counts for the bot whose turn it was, never by another bot's path", async () => {
    const other = newId("other"), { bot, finish } = world({ room: ["x"] });
    learn(bot, "invoice"); learn(other, "invoice"); learn(other, "recap");
    const from = { from: { botId: bot } };
    expect(await usedSince(other, () => finish([tool("Read", { file_path: fileOf(other, "invoice") }, from)]))).toEqual([]);
    expect(await usedSince(bot, () => finish([tool("Read", { file_path: fileOf(other, "invoice") }, from)]))).toEqual([]);
    expect(await usedSince(bot, () => finish([tool("Read", { file_path: fileOf(bot, "invoice") }, from)]))).toEqual(["invoice"]);
  });

  it("keeps the uses of two turns that end together", async () => {
    const { bot, finish } = world();
    learn(bot, "invoice"); learn(bot, "recap");
    expect(await usedSince(bot, async () => { await Promise.all([finish([tool("Read", { file_path: fileOf(bot, "invoice") }), tool("Read", { file_path: fileOf(bot, "recap") })]), finish([tool("Read", { file_path: fileOf(bot, "invoice") }), tool("Read", { file_path: fileOf(bot, "recap") })])]); })).toEqual(["invoice", "recap"]);
  });

  it("a skill read and then corrected in the same turn counts once, for that skill", async () => {
    const { bot, finish } = world();
    learn(bot, "invoice"); const old = fileOf(bot, "invoice");
    expect(await usedSince(bot, async () => { learn(bot, "invoice", "update", "Do it well."); await finish([tool("Read", { file_path: old })]); })).toEqual(["invoice"]);
    expect(Object.keys(readCuration(bot))).toEqual(["invoice"]);
  });

  it("listing skills, and a turn that opens none, count nothing; the library's own count is untouched", async () => {
    const { bot, finish } = world();
    learn(bot, "invoice");
    expect(await usedSince(bot, () => finish([tool("mcp__agents__skills_list", { query: "invoice" }), tool("Bash", { command: "ls" })]))).toEqual([]);
    expect(await usedSince(bot, () => finish([tool("Read", { file_path: fileOf(bot, "invoice") })]))).toEqual(["invoice"]);
    expect(existsSync(join(skillsLibraryRoot(), "usage.json"))).toBe(false);
  });

  it("a skill that is off counts nothing by being read", async () => {
    const { bot, finish } = world();
    learn(bot, "invoice"); setSkillEnabled(bot, "invoice", false);
    expect(await usedSince(bot, () => finish([tool("Read", { file_path: fileOf(bot, "invoice") })]))).toEqual([]);
  });
});
