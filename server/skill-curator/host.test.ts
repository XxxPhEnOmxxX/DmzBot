// The daily pass (2026-12-27-92, R2 to R7, R14), on real skills and a ledger the test writes.
import { mkdirSync, mkdtempSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { markPersonRules } from "../skill-patch.ts";
import { installSkill, listSkills, setSharedSkillMark, setSkillEnabled, stageSkillWrite } from "../skills.ts";
import { appendUsage, flushUsageLedger, type UsageRow } from "../usage-ledger.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { learnedSkillMd, learnSkill } from "../testing/learned-skills.ts";
import { createSkillCurator, listsSkills, skillCitations } from "./host.ts";
import { forgetSkill, noteSkillUse, readCuration, restartCount } from "./state.ts";

const DAY = 86_400_000, HOUR = 3_600_000, START = Date.UTC(2026, 0, 10, 12);
let unique = 0;
const newBot = () => `curated-${process.pid}-${(unique += 1)}`;
const folders: string[] = [];
const newFolder = () => { const folder = mkdtempSync(join(tmpdir(), "dmz-curator-")); folders.push(folder); return folder; };
afterEach(async () => { vi.restoreAllMocks(); vi.useRealTimers(); for (const folder of folders.splice(0)) await removeTempDir(folder); });

function world(bots: string[]) {
  const dataDir = newFolder();
  const state = { now: START, busy: new Set<string>(), on: true, cited: {} as Record<string, string[]>, reads: 0, fail: new Set<string>(), unlisted: new Set<string>() };
  const curator = createSkillCurator({
    dataDir, bots: () => bots, busy: (bot) => state.busy.has(bot), enabled: () => state.on, now: () => state.now, lists: (bot) => !state.unlisted.has(bot),
    citations: (bot) => { if (state.fail.has(bot)) throw new Error("no citations"); return state.cited[bot] ?? []; },
    onLedgerRead: () => { state.reads += 1; },
  });
  /** One turn on each of the days after START, and what the pass on the last of them leaves. */
  const work = async (bot: string, days: number[], more: Partial<UsageRow> = {}) => {
    for (const day of days) void appendUsage(dataDir, { at: new Date(START + day * DAY).toISOString(), turn: true, botId: bot, botName: bot, threadId: "t", instanceId: "i", driverKind: "claudeAgent", model: "m", input: 1, output: 1, costUsd: null, trigger: { kind: "user" }, ...more });
    await flushUsageLedger(dataDir);
  };
  const sweepOn = async (day: number) => { state.now = START + day * DAY; await curator.sweep(); };
  const stateOf = (bot: string, name = "invoice") => { const one = readCuration(bot)[name]; return one?.archived ? `archived ${one.archived.workDays}` : one?.idleDays ? `idle ${one.idleDays}` : "in use"; };
  return { dataDir, curator, state, work, sweepOn, stateOf };
}
/** A learned skill whose count began at START. */
function skillFrom(bot: string, name = "invoice", options: Parameters<typeof learnSkill>[2] = {}) {
  learnSkill(bot, name, options); restartCount(bot, name, START);
}
const range = (count: number, from = 1) => Array.from({ length: count }, (_, index) => from + index);

describe("the curator's daily pass", () => {
  it("13 working days in 40 change nothing; the 14th makes it idle, the 30th archives it; using it starts again", async () => {
    const bot = newBot(), w = world([bot]); skillFrom(bot);
    await w.work(bot, range(13).map((day) => day * 3)); await w.sweepOn(40);
    expect(w.stateOf(bot)).toBe("in use");
    await w.work(bot, [41]); await w.sweepOn(41);
    expect(w.stateOf(bot)).toBe("idle 14");
    await w.work(bot, range(15, 42)); await w.sweepOn(56);
    expect(w.stateOf(bot)).toBe("idle 29");
    await w.work(bot, [57]); await w.sweepOn(57);
    expect([w.stateOf(bot), readCuration(bot).invoice!.archived!.at]).toEqual(["archived 30", START + 57 * DAY]);
    noteSkillUse(bot, ["invoice"], START + 58 * DAY); await w.sweepOn(58);
    expect(w.stateOf(bot)).toBe("in use");
  });

  it("begins the count the first time it sees a skill, whatever the ledger holds", async () => {
    const bot = newBot(), w = world([bot]); learnSkill(bot, "invoice");
    forgetSkill(bot, "invoice");
    await w.work(bot, range(60, -60)); await w.sweepOn(1);
    expect(readCuration(bot).invoice).toEqual({ countedSince: START + DAY });
  });

  it("a day of side calls only is no working day", async () => {
    const bot = newBot(), w = world([bot]); skillFrom(bot);
    await w.work(bot, range(40), { turn: undefined }); await w.sweepOn(41);
    expect(w.stateOf(bot)).toBe("in use");
  });

  it("holds the bot's skills after a turn on an engine that is not proven, until the skill is used again", async () => {
    const bot = newBot(), w = world([bot]); skillFrom(bot);
    await w.work(bot, range(40)); await w.work(bot, [5], { driverKind: "piAgent" }); await w.sweepOn(41);
    expect(w.stateOf(bot)).toBe("in use");
    noteSkillUse(bot, ["invoice"], START + 6 * DAY); await w.sweepOn(42);
    expect(w.stateOf(bot)).toBe("archived 34");
  });

  it("touches only what the bot learned itself, and none that something protects", async () => {
    const bot = newBot(), w = world([bot]);
    for (const [name, options] of [["plain", {}], ["by-bot", { rulesBy: "bot", text: markPersonRules(learnedSkillMd("by-bot")) }], ["by-person", { rulesBy: "person" }], ["old-mark", { text: markPersonRules(learnedSkillMd("old-mark")) }],
      ["off", {}], ["proposed", {}], ["cited", {}], ["everywhere", {}], ["owned", { owner: "p_ana" }]] as const) skillFrom(bot, name, options);
    installSkill(bot, "https://github.com/x/imported", [{ path: "SKILL.md", content: learnedSkillMd("imported") }]); setSkillEnabled(bot, "imported", true);
    setSkillEnabled(bot, "off", false); setSharedSkillMark(bot, "everywhere", { store: "s", sha256: "x" });
    stageSkillWrite(bot, { action: "update", targetName: "proposed", files: [{ path: "SKILL.md", content: learnedSkillMd("proposed", "Better.") }] });
    w.state.cited[bot] = ["Each morning /cited, never /plain-other."];
    await w.work(bot, range(60)); await w.sweepOn(61);
    expect(listSkills(bot).filter((skill) => skill.archived).map((skill) => skill.name)).toEqual(["by-bot", "plain"]);
    expect(Object.values(readCuration(bot)).some((one) => one.idleDays)).toBe(false);
  });

  it("takes the idle note away once something protects the skill or someone switches it off", async () => {
    const bot = newBot(), w = world([bot]); skillFrom(bot); skillFrom(bot, "recap");
    await w.work(bot, range(20)); await w.sweepOn(20);
    expect([w.stateOf(bot), w.stateOf(bot, "recap")]).toEqual(["idle 20", "idle 20"]);
    w.state.cited[bot] = ["/invoice"]; setSkillEnabled(bot, "recap", false); await w.sweepOn(21);
    expect([w.stateOf(bot), w.stateOf(bot, "recap")]).toEqual(["in use", "in use"]);
  });

  it("archives nothing of a bot that cannot list what was archived, and counts from when it can again", async () => {
    const bot = newBot(), w = world([bot]); skillFrom(bot); noteSkillUse(bot, ["invoice"], START);
    w.state.unlisted.add(bot);
    await w.work(bot, range(60)); await w.sweepOn(61);
    expect([w.stateOf(bot), readCuration(bot).invoice]).toEqual(["in use", { countedSince: START + 61 * DAY }]);
    expect(await w.curator.preview()).toEqual([]);
    w.state.unlisted.clear();
    await w.work(bot, range(29, 62)); await w.sweepOn(91);
    expect(w.stateOf(bot)).toBe("idle 29");
    await w.work(bot, [92]); await w.sweepOn(92);
    expect(w.stateOf(bot)).toBe("archived 30");
  });

  it("does nothing while it is switched off", async () => {
    const bot = newBot(), w = world([bot]); skillFrom(bot); w.state.on = false;
    const before = readCuration(bot);
    await w.work(bot, range(40)); await w.sweepOn(41);
    expect([readCuration(bot), w.state.reads]).toEqual([before, 0]);
    // Switched on the same day, it does not wait for the next.
    w.state.on = true; await w.curator.sweep();
    expect(w.stateOf(bot)).toBe("archived 40");
  });

  it("changes nothing when the ledger cannot be read, and tries again the next hour", async () => {
    const bot = newBot(), w = world([bot]); skillFrom(bot);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mkdirSync(join(w.dataDir, "usage", "2026-02.jsonl"), { recursive: true });
    await w.work(bot, range(18)); await w.sweepOn(41);
    expect(w.stateOf(bot)).toBe("in use");
    rmdirSync(join(w.dataDir, "usage", "2026-02.jsonl"));
    await w.work(bot, range(22, 19)); w.state.now += HOUR; await w.curator.sweep();
    expect(w.stateOf(bot)).toBe("archived 40");
  });

  it("one bot's failure leaves the others done; it and a busy one are seen the next hour, the others not again that day", async () => {
    const [good, broken, busy] = [newBot(), newBot(), newBot()], w = world([broken, busy, good]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const bot of [good, broken, busy]) { skillFrom(bot); await w.work(bot, range(40)); }
    w.state.fail.add(broken); w.state.busy.add(busy); await w.sweepOn(41);
    expect([good, broken, busy].map((bot) => w.stateOf(bot))).toEqual(["archived 40", "in use", "in use"]);
    skillFrom(good, "later"); restartCount(good, "later", START);
    w.state.fail.clear(); w.state.busy.clear(); w.state.now += HOUR; await w.curator.sweep();
    expect([broken, busy].map((bot) => w.stateOf(bot))).toEqual(["archived 40", "archived 40"]);
    expect(w.stateOf(good, "later")).toBe("in use");
    await w.sweepOn(42);
    expect(w.stateOf(good, "later")).toBe("archived 40");
  });

  it("run again it changes nothing", async () => {
    const bot = newBot(), w = world([bot]); skillFrom(bot); skillFrom(bot, "recap"); noteSkillUse(bot, ["recap"], START + 20 * DAY);
    await w.work(bot, range(40)); await w.sweepOn(40);
    const before = readCuration(bot);
    const again = createSkillCurator({ dataDir: w.dataDir, bots: () => [bot], busy: () => false, enabled: () => true, now: () => w.state.now + HOUR, citations: () => [], lists: () => true });
    await again.sweep();
    expect(readCuration(bot)).toEqual(before);
    expect(Object.keys(before).map((name) => w.stateOf(bot, name))).toEqual(["archived 40", "idle 20"]);
  });

  it("reads the ledger once for 300 bots", async () => {
    const bots = Array.from({ length: 300 }, newBot), w = world(bots);
    for (const bot of bots) noteSkillUse(bot, ["invoice"], START);
    await w.work(bots[0]!, range(40)); await w.sweepOn(41);
    expect(w.state.reads).toBe(1);
  });

  it("first passes an hour after the start, then looks every hour, and stops", async () => {
    vi.useFakeTimers();
    const bot = newBot(); let asked = 0;
    const curator = createSkillCurator({ dataDir: newFolder(), bots: () => { asked += 1; return [bot]; }, busy: () => true, enabled: () => true, now: () => START, citations: () => [], lists: () => true });
    curator.start();
    await vi.advanceTimersByTimeAsync(HOUR - 1_000); expect(asked).toBe(0);
    await vi.advanceTimersByTimeAsync(2_000); expect(asked).toBeGreaterThan(0);
    const before = asked; curator.stop(); await vi.advanceTimersByTimeAsync(5 * HOUR); expect(asked).toBe(before);
  });
});

describe("the texts that keep a skill in use", () => {
  it("are the bot's instructions, its running automations, also in a room, the bulletins of its rooms and the channels that are on", () => {
    const routine = (more: object) => ({ enabled: true, botId: "other", prompt: "", ...more });
    const texts = skillCitations({ id: "b", soul: "Be kind. /from-soul", description: "/from-description" }, {
      routines: [routine({ botId: "b", prompt: "/own" }), routine({ botIds: ["other", "b"], prompt: "/lane" }), routine({ groupId: "g", prompt: "/room" }), routine({ botId: "b", enabled: false, prompt: "/off" }), routine({ prompt: "/elsewhere" })],
      webhooks: [{ enabled: true, botId: "b", prompt: "/hook" }, { enabled: false, botId: "b", prompt: "/hook-off" }], triggers: [{ enabled: true, botId: "b", prompt: "/app" }],
      channels: [{ state: "on", flow: { nodes: [{ instructions: "On a sale, /channel" }] } }, { state: "paused", flow: { instructions: "/channel-off" } }],
      groups: [{ id: "g", memberIds: ["b", "other"], bulletin: "Here we /from-bulletin" }, { id: "away", memberIds: ["other"], bulletin: "/from-other-room" }],
      shared: ["Rules for every bot: /for-all", "Purchasing always runs /for-the-group"],
      wired: [
        { bot: "b", enabled: true, pausedReason: null, instructions: "/by-trigger" }, { bot: "b", enabled: false, pausedReason: null, instructions: "/trigger-off" },
        { bot: "b", enabled: true, pausedReason: "author", instructions: "/trigger-paused" }, { bot: "other", enabled: true, pausedReason: null, instructions: "/trigger-of-other" },
      ],
    }).join("\n");
    expect([...texts.matchAll(/\/[a-z-]+/g)].map(String).sort()).toEqual(["/app", "/by-trigger", "/channel", "/for-all", "/for-the-group", "/from-bulletin", "/from-description", "/from-soul", "/hook", "/lane", "/own", "/room"]);
  });
});

describe("whether a bot can list what was archived", () => {
  it("only with skill writing connected, not turned off and not left out of its tools", () => {
    const connected = { connections: ["skill-authoring" as const] };
    expect(listsSkills(connected)).toBe(true);
    expect(listsSkills({})).toBe(false);
    expect(listsSkills({ ...connected, toolsOff: ["skill-authoring"] })).toBe(false);
    expect(listsSkills({ ...connected, toolScope: { deny: ["mcp:agents:skills_list"] } })).toBe(false);
    expect(listsSkills({ ...connected, toolScope: "nonsense" as never })).toBe(false);
    expect(listsSkills(undefined)).toBe(false);
  });
});
