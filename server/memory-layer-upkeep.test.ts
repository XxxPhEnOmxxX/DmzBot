// The daily tidy-up reaches each person's and each room's layer of a bot (2026-12-16-15), one at a time, and a layer's
// words never reach another layer's model call.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { DATA_DIR } from "./config.ts";
import { createCloudTeamHost } from "./host/cloud-team-host.ts";
import { DREAM_MARKER } from "./memory-dream.ts";
import { createMemoryUpkeep, type UpkeepBot, type UpkeepDeps } from "./memory-upkeep.ts";
import { createSideJobs, type SideJobInstance } from "./side-jobs.ts";
import { ensureWorkspace, readMemoryText, updateMemory, workspaceDir, writeMemoryFile } from "./workspace.ts";

const BOT: UpkeepBot = { id: "shared-bot", name: "Shared" };
const ANA = `${BOT.id}--member-p_ana`;
const DIEGO = `${BOT.id}--member-p_diego`;
const HALL = `${BOT.id}--room-hall`;
const LAYERS = [ANA, DIEGO, HALL];
const WORDS = new Map([[ANA, "cello"], [DIEGO, "beekeeping"], [HALL, "picnic"]]);

const notes = (word: string) => [1, 2, 3, 4, 5].map((n) => `- 2026-09-0${n} · The ${word} note number ${n}`).join("\n") + "\n";
const notebook = (id: string) => readMemoryText(join(workspaceDir(id), "MEMORY.md")) ?? "";

let day = 25;
let prompts: string[] = [];
let running = 0;
let most = 0;
let answer: () => string | null = () => '{"pairs": [], "moves": []}';

function loop(over: Partial<UpkeepDeps> = {}) {
  return createMemoryUpkeep({
    bots: () => [BOT],
    bot: (id) => (id.startsWith(BOT.id) ? BOT : undefined),
    engine: () => ({
      generateText: async (prompt) => {
        prompts.push(prompt);
        most = Math.max(most, ++running);
        await new Promise((resolve) => setImmediate(resolve));
        running--;
        const given = answer();
        if (given === null) throw new Error("no answer");
        return given;
      },
    }),
    busy: () => false,
    addToAboutMe: () => 0,
    sourceLabel: () => "chat",
    quietMs: () => 60_000,
    tidyHour: () => 0,
    now: () => new Date(2026, 8, day, 10, 0, 0),
    layers: () => LAYERS,
    ...over,
  });
}

const tick = async (upkeep: ReturnType<typeof loop>) => {
  await upkeep.tick();
  await upkeep.idle();
};
const about = (word: string) => prompts.filter((prompt) => prompt.includes(word));

describe("the daily tidy-up of a bot's layers", () => {
  beforeEach(() => {
    rmSync(DATA_DIR, { recursive: true, force: true });
    day = 25;
    prompts = [];
    running = 0;
    most = 0;
    answer = () => '{"pairs": [], "moves": []}';
    ensureWorkspace(BOT.id);
    for (const [id, word] of WORDS) {
      ensureWorkspace(id);
      writeMemoryFile(id, `${notes(word)}- 2026-09-01 · The ${word} errand · until 2026-09-02\n`);
    }
  });

  it("tidies each layer on its own, one at a time, and no call carries another layer's words", async () => {
    await tick(loop());
    for (const [id, word] of WORDS) {
      expect(notebook(id)).not.toContain(`${word} errand`);
      expect(about(word).length).toBeGreaterThan(0);
      for (const prompt of about(word)) for (const other of WORDS.values()) if (other !== word) expect(prompt).not.toContain(other);
    }
    expect(notebook(BOT.id)).not.toContain("note number");
    expect(most).toBe(1);
  });

  it("makes no model call for a layer nothing changed in, and still archives what expired", async () => {
    const upkeep = loop();
    await tick(upkeep);
    prompts = [];
    day = 26;
    updateMemory(DIEGO, { action: "append", text: "A new beekeeping note" }, { source: "test", now: new Date(2026, 8, 26) });
    await tick(upkeep);
    expect(about("cello")).toEqual([]);
    expect(about("picnic")).toEqual([]);
    expect(about("beekeeping").length).toBeGreaterThan(0);

    prompts = [];
    writeMemoryFile(ANA, `${notebook(ANA)}- 2026-09-20 · The cello lesson · until 2026-09-27\n`);
    day = 27;
    await tick(upkeep);
    prompts = [];
    day = 28;
    await tick(upkeep);
    expect(notebook(ANA)).not.toContain("cello lesson");
    expect(prompts).toEqual([]);
  });

  it("asks again the next day about a layer whose check did not answer", async () => {
    const upkeep = loop();
    answer = () => null;
    await tick(upkeep);
    prompts = [];
    answer = () => '{"pairs": [], "moves": []}';
    day = 26;
    await tick(upkeep);
    for (const word of WORDS.values()) expect(about(word).length).toBeGreaterThan(0);
  });

  it("makes no model call for an empty layer", async () => {
    for (const id of LAYERS) writeMemoryFile(id, "");
    await tick(loop());
    expect(prompts).toEqual([]);
  });

  it.each([
    ["upkeep is switched off", { bot: () => ({ ...BOT, memoryUpkeep: false }), bots: () => [{ ...BOT, memoryUpkeep: false }] }],
    ["memory is switched off", { bot: () => ({ ...BOT, memoryEnabled: false }), bots: () => [{ ...BOT, memoryEnabled: false }] }],
    ["the bot is busy", { busy: () => true }],
    ["every bot is paused", { bots: () => [] }],
  ] satisfies [string, Partial<UpkeepDeps>][])("leaves every layer alone while %s", async (_why, over) => {
    await tick(loop(over));
    expect(prompts).toEqual([]);
    for (const [id, word] of WORDS) expect(notebook(id)).toContain(`${word} errand`);
  });

  it.each([[true, 0], [false, 1]])("never consolidates across conversations in server mode (perPerson %s)", async (perPerson, dreams) => {
    const teamHost = createCloudTeamHost({ perPerson, dataDir: DATA_DIR, store: { groupByThread: () => undefined }, starters: { get: () => undefined }, markers: new Set() });
    const chats = ["cello", "beekeeping"].map((word) => ({ threadId: word, lines: [{ by: "person" as const, text: `I talked about ${word}` }] }));
    await tick(loop({ dreamer: () => BOT.id, conversations: () => teamHost.dreamSources(() => chats) }));
    expect(prompts.filter((prompt) => prompt.includes(DREAM_MARKER))).toHaveLength(dreams);
  });

  it("sends nothing while the spend limit is reached, and tidies the next day once it is lifted", async () => {
    let over = true;
    const instance = { instanceId: "claude", driverKind: "claudeAgent", enabled: true, models: { default: "m", options: [] }, adapter: { capabilities: {} },
      generateText: async (prompt: string) => { prompts.push(prompt); return '{"pairs": [], "moves": []}'; } } as unknown as SideJobInstance;
    const jobs = createSideJobs({
      bot: (id) => ({ id, name: "Shared", threadId: "t", modelSelection: { instanceId: "claude" } }), instance: () => instance, refusal: () => undefined, helper: () => null,
      smallModels: { refused: () => new Set(), remember: () => {} }, book: () => {},
      assertWithinBudget: () => { if (over) throw new Error("this workspace has reached its monthly spend limit"); },
    });
    const upkeep = loop({ engine: () => jobs.text("memory", BOT.id) });
    await tick(upkeep);
    await tick(upkeep);
    expect(prompts).toEqual([]);
    over = false;
    await tick(upkeep);
    expect(prompts, "one try a day").toEqual([]);
    day = 26;
    await tick(upkeep);
    for (const word of WORDS.values()) expect(about(word).length).toBeGreaterThan(0);
  });

  it("goes on to the next layers when one fails, and tries the failed one once a day", async () => {
    let tries = 0;
    const upkeep = loop({ writing: (id, write) => { if (id === ANA) { tries++; throw new Error("disk"); } return write(); } });
    await tick(upkeep);
    await tick(upkeep);
    expect(tries).toBe(1);
    expect(notebook(DIEGO)).not.toContain("beekeeping errand");
    expect(notebook(HALL)).not.toContain("picnic errand");
    day = 26;
    await tick(upkeep);
    expect(tries).toBe(2);
  });

  it("stops between layers when the server stops", async () => {
    let upkeep: ReturnType<typeof loop>;
    let stopped = false;
    answer = () => {
      if (!stopped && prompts.at(-1)!.includes("cello")) { stopped = true; upkeep.stop(); }
      return '{"pairs": [], "moves": []}';
    };
    upkeep = loop();
    await tick(upkeep);
    expect(about("beekeeping")).toEqual([]);
    expect(notebook(DIEGO)).toContain("beekeeping errand");
  });

  it("keeps only a digest of a layer's notes, and ignores what the tidy-up does not read", async () => {
    const upkeep = loop();
    await tick(upkeep);
    const state = JSON.parse(readFileSync(join(DATA_DIR, "memory-upkeep.json"), "utf8")) as { bots: Record<string, { tidied?: string }> };
    for (const id of LAYERS) expect(state.bots[id]?.tidied).toMatch(/^[0-9a-f]{64}$/);
    mkdirSync(join(workspaceDir(ANA), "memory", "threads"), { recursive: true });
    writeFileSync(join(workspaceDir(ANA), "memory", "threads", "t.md"), "- 2026-09-25 · A thread note\n");
    prompts = [];
    day = 26;
    await tick(upkeep);
    expect(prompts).toEqual([]);
  });

  it("forgets a deleted bot's layers along with it", async () => {
    const upkeep = loop();
    await tick(upkeep);
    upkeep.forgetBot(BOT.id);
    expect(JSON.parse(readFileSync(join(DATA_DIR, "memory-upkeep.json"), "utf8")).bots).toEqual({});
  });

  it("stops at the layer being tidied once the upkeep is paused", async () => {
    let upkeep: ReturnType<typeof loop>;
    answer = () => {
      upkeep.pause();
      return '{"pairs": [], "moves": []}';
    };
    upkeep = loop();
    await tick(upkeep);
    expect(notebook(DIEGO)).toContain("beekeeping errand");
    expect(notebook(HALL)).toContain("picnic errand");
    expect(about("beekeeping")).toEqual([]);
  });
});
