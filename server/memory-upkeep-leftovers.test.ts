// What the memory upkeep left behind (2026-12-17-18): notes nobody changed asked about every day, note text in the
// state file, and a deleted or switched-off bot's layers still waiting.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { DATA_DIR } from "./config.ts";
import { ORGANIZE_MARKER } from "./memory-organize.ts";
import { TIDY_MARKER } from "./memory-tidy.ts";
import { createMemoryUpkeep, MAX_TOPIC_CHECKS, type UpkeepBot, type UpkeepDeps } from "./memory-upkeep.ts";
import { ensureWorkspace, readMemoryText, workspaceDir, writeMemoryFile, writeMemoryTopic } from "./workspace.ts";

const BOT: UpkeepBot = { id: "shared-bot", name: "Shared" };
const ANA = `${BOT.id}--member-p_ana`;
const notes = (word: string, count = 5) => Array.from({ length: count }, (_, n) => `- 2026-09-01 · The ${word} note number ${n + 1}`).join("\n") + "\n";

let day = 1;
let prompts: string[] = [];
let asked: string[] = [];
let answer: (prompt: string) => string = () => '{"pairs": [], "moves": []}';
let there = true;

const loop = (over: Partial<UpkeepDeps> = {}) => createMemoryUpkeep({
  bots: () => [BOT],
  bot: (id) => (there && id.startsWith(BOT.id) ? BOT : undefined),
  engine: () => ({ generateText: async (prompt) => { prompts.push(prompt); asked.push(prompt); return answer(prompt); } }),
  busy: () => false,
  addToAboutMe: () => 0,
  sourceLabel: () => "chat",
  quietMs: () => 60_000,
  tidyHour: () => 0,
  now: () => new Date(2026, 9, day, 10, 0, 0),
  ...over,
});
const tick = async (upkeep: ReturnType<typeof loop>) => {
  prompts = [];
  await upkeep.tick();
  await upkeep.idle();
  return { calls: prompts.length, bytes: prompts.reduce((sum, prompt) => sum + Buffer.byteLength(prompt), 0) };
};
const state = () => readFileSync(join(DATA_DIR, "memory-upkeep.json"), "utf8");

beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
  day = 1;
  prompts = [];
  asked = [];
  there = true;
  answer = () => '{"pairs": [], "moves": []}';
  ensureWorkspace(BOT.id);
});

describe("a server nobody uses", () => {
  it.each([["the bot's own notes", BOT.id, 0], ["the bot's own notes with 3 topics", BOT.id, 3], ["the bot's own notes with 10 topics", BOT.id, 10], ["a layer with 10 topics", ANA, 10]])("stops asking the model about %s", async (_name, id, topics) => {
    ensureWorkspace(id);
    writeMemoryFile(id, notes("core", 20));
    for (let n = 0; n < topics; n++) writeMemoryTopic(id, `topic-${n}.md`, `# Topic ${n}\n\n${notes(`t${n}`, 10)}`);
    const upkeep = loop({ layers: () => (id === BOT.id ? [] : [id]) });
    const days: { calls: number; bytes: number }[] = [];
    for (day = 1; day <= 7; day++) days.push(await tick(upkeep));
    // Four topics a day: ten are all read by the third.
    const settled = 1 + Math.max(1, Math.ceil(topics / MAX_TOPIC_CHECKS));
    expect(days.slice(settled - 1)).toEqual(days.slice(settled - 1).map(() => ({ calls: 0, bytes: 0 })));
    const read = asked.filter((prompt) => prompt.includes(TIDY_MARKER));
    for (let n = 0; n < topics; n++) expect(read.filter((prompt) => prompt.includes(`The t${n} note`)), `topic ${n}`).toHaveLength(1);
    expect(read).toHaveLength(topics + 1);
  });
});

describe("what is asked again", () => {
  const settle = async () => {
    writeMemoryFile(BOT.id, notes("core", 20));
    for (let n = 0; n < 3; n++) writeMemoryTopic(BOT.id, `topic-${n}.md`, `# Topic ${n}\n\n${notes(`t${n}`, 10)}`);
    const upkeep = loop();
    await tick(upkeep);
    day++;
    expect(await tick(upkeep)).toEqual({ calls: 0, bytes: 0 });
    day++;
    return upkeep;
  };
  const checks = () => prompts.filter((prompt) => prompt.includes(TIDY_MARKER));

  it.each([
    ["a topic gains a note", () => writeMemoryTopic(BOT.id, "topic-1.md", `# Topic 1\n\n${notes("t1", 11)}`), "The t1 note number 11"],
    ["a topic's note is edited", () => writeMemoryTopic(BOT.id, "topic-1.md", `# Topic 1\n\n${notes("t1", 10).replace("t1 note number 3", "t1 note, now changed")}`), "t1 note, now changed"],
    ["a topic is new", () => writeMemoryTopic(BOT.id, "topic-new.md", `# New\n\n${notes("fresh", 2)}`), "The fresh note number 2"],
    ["the notebook gains a note", () => writeMemoryFile(BOT.id, notes("core", 21)), "The core note number 21"],
    ["the notebook's note is edited", () => writeMemoryFile(BOT.id, notes("core", 20).replace("core note number 3", "core note, now changed")), "core note, now changed"],
  ])("only the file that changed, the next day, when %s", async (_name, change, words) => {
    const upkeep = await settle();
    change();
    await tick(upkeep);
    expect(checks()).toHaveLength(1);
    expect(checks()[0]).toContain(words);
    day++;
    expect(await tick(upkeep)).toEqual({ calls: 0, bytes: 0 });
  });

  it("nothing when only an expired note left", async () => {
    writeMemoryFile(BOT.id, `${notes("core", 20)}- 2026-09-01 · The errand · until 2026-10-02\n`);
    const upkeep = loop();
    await tick(upkeep);
    for (day = 2; day <= 4; day++) expect(await tick(upkeep), `day ${day}`).toEqual({ calls: 0, bytes: 0 });
    expect(readMemoryText(join(workspaceDir(BOT.id), "MEMORY.md"))).not.toContain("The errand");
  });

  it.each([["no answer", () => { throw new Error("timeout"); }], ["words that are not JSON", () => "I found nothing."], ["pairs it cannot use", () => '{"pairs": [{"a": 0, "b": 99, "keep": "a"}]}']])("a file whose check got %s", async (_name, bad) => {
    writeMemoryFile(BOT.id, notes("core", 20));
    writeMemoryTopic(BOT.id, "topic.md", `# Topic\n\n${notes("only", 10)}`);
    const upkeep = loop();
    const good = answer;
    answer = bad;
    await tick(upkeep);
    answer = good;
    day++;
    await tick(upkeep);
    expect(checks()).toHaveLength(2);
    day++;
    expect(await tick(upkeep)).toEqual({ calls: 0, bytes: 0 });
  });

  it("a contradiction put off by the day's limit, until it is settled", async () => {
    writeMemoryFile(BOT.id, notes("core", 5));
    const upkeep = loop();
    answer = (prompt) => (prompt.includes(TIDY_MARKER) ? '{"pairs": [{"a": 0, "b": 1, "keep": "b"}, {"a": 2, "b": 3, "keep": "b"}]}' : '{"moves": []}');
    await tick(upkeep);
    expect((JSON.parse(state()) as { bots: Record<string, { lastTidy: unknown }> }).bots[BOT.id]!.lastTidy).toMatchObject({ superseded: 1, deferred: 1 });
    // One note fewer is under the notebook's minimum, so one is added, as a person would.
    writeMemoryFile(BOT.id, `${readMemoryText(join(workspaceDir(BOT.id), "MEMORY.md"))}- 2026-09-02 · Another core note\n`);
    day++;
    await tick(upkeep);
    expect(checks()).toHaveLength(1);
  });

  it("every topic in turn, though none ever gets a usable answer", async () => {
    for (let n = 0; n < 10; n++) writeMemoryTopic(BOT.id, `topic-${n}.md`, `# Topic ${n}\n\n${notes(`t${n}`, 10)}`);
    const upkeep = loop();
    answer = () => "nonsense";
    for (day = 1; day <= 3; day++) await tick(upkeep);
    for (let n = 0; n < 10; n++) expect(asked.some((prompt) => prompt.includes(`The t${n} note`)), `topic ${n}`).toBe(true);
  });
});

it("keeps no note text in its state file", async () => {
  writeMemoryFile(BOT.id, notes("secret surgery"));
  await tick(loop());
  expect(state()).not.toContain("secret surgery");
});

it("reads a state file that holds the notes' words, replaces them at once and judges no note again", async () => {
  writeMemoryFile(BOT.id, notes("secret surgery"));
  const core = [1, 2, 3, 4, 5].map((n) => `The secret surgery note number ${n}`);
  const lastTidy = { at: new Date(2026, 8, 30).getTime(), expired: 2, duplicates: 0, superseded: 0, deferred: 0, contradictionsChecked: true };
  writeFileSync(join(DATA_DIR, "memory-upkeep.json"), JSON.stringify({ bots: { [BOT.id]: { core, lastTidy } } }));
  const upkeep = loop();
  expect(upkeep.status(BOT.id).lastTidy).toEqual(lastTidy);
  expect(state()).not.toContain("secret surgery");
  await tick(upkeep);
  expect(prompts.filter((prompt) => prompt.includes(ORGANIZE_MARKER))).toEqual([]);
  upkeep.stop();
  const converted = state();
  const again = loop();
  day++;
  expect(await tick(again)).toEqual({ calls: 0, bytes: 0 });
  expect(state()).not.toContain("secret surgery");
  expect((JSON.parse(state()) as { bots: Record<string, { core: string[] }> }).bots[BOT.id]!.core).toEqual((JSON.parse(converted) as { bots: Record<string, { core: string[] }> }).bots[BOT.id]!.core);
});

describe("a layer's words still waiting for a capture", () => {
  const said = { person: "I play the cello every Sunday morning", bot: "Noted.", turnId: "turn-1" };
  it("go when upkeep is switched off, though it is switched on again before the chat goes quiet", async () => {
    const upkeep = loop();
    upkeep.noteTurn(ANA, "thread-1", said);
    upkeep.dropBot(BOT.id);
    upkeep.flushThread("thread-1");
    await upkeep.idle();
    expect(prompts).toEqual([]);
  });

  it("go with the deleted bot, and are not saved at the stop", async () => {
    const upkeep = loop({ restoreTurn: () => null });
    upkeep.noteTurn(ANA, "thread-1", said);
    there = false;
    upkeep.forgetBot(BOT.id);
    upkeep.stop();
    expect(() => readFileSync(join(DATA_DIR, "memory-capture-pending.json"), "utf8")).toThrow();
  });
});
