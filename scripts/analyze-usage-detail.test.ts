import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { detailUsage, parseArguments } from "./analyze-usage.mjs";

const T0 = Date.parse("2026-12-20T10:00:00.000Z");
const DAY = 86_400_000;
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

type Extra = Record<string, unknown>;
const row = (turnId: string, extra: Extra = {}) => ({
  at: new Date(T0 + 60_000).toISOString(), startedAt: new Date(T0).toISOString(), botId: "bot-1", botName: "PRIVATE BOT", threadId: "th", turnId,
  driverKind: "claudeAgent", model: "m-1", input: 0, output: 0, costUsd: 0.5, trigger: { kind: "user", email: "PRIVATE@acme.test", label: "PRIVATE" },
  sections: { persona: [400, "aaaaaaaa"], memory: [80, "bbbbbbbb"] }, ...extra,
});
const step = (turnId: string, n: number, tokens?: Extra, contextTokens?: number) => ({
  kind: "step", id: `${turnId}-s${n}`, threadId: "th", turnId, startedAt: T0 + n * 1000, endedAt: T0 + n * 1000 + 400,
  ...(tokens ? { tokens: { cachedInput: 0, ...tokens } } : {}), ...(contextTokens === undefined ? {} : { contextTokens }),
});
const tool = (turnId: string, n: number, name: string, at = 500, extra: Extra = {}) => ({
  kind: "tool", id: `${turnId}-t${n}-${name}`, threadId: "th", turnId, name, detail: "PRIVATE DETAIL", error: "PRIVATE ERROR",
  startedAt: T0 + n * 1000 + at, status: "ok", timedBy: "engine", ...extra,
});

function data(rows: unknown[], spans: unknown[], routines?: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "dmz-analyze-detail-"));
  dirs.push(dir);
  mkdirSync(join(dir, "usage", "spans"), { recursive: true });
  const lines = (values: unknown[]) => values.map((value) => `${JSON.stringify(value)}\n`).join("");
  writeFileSync(join(dir, "usage", "2026-12.jsonl"), lines(rows));
  writeFileSync(join(dir, "usage", "spans", "2026-12-20.jsonl"), lines(spans));
  if (routines) writeFileSync(join(dir, "routines.json"), JSON.stringify(routines));
  return dir;
}

/** Two tools called together, then one more: contexts of 1,000, 1,650 and 2,000 tokens. */
const threeSteps = (turnId: string) => [
  step(turnId, 0, { input: 1000, cachedInput: 700, cacheWrite: 200, output: 50 }, 1000),
  tool(turnId, 0, "Read"), tool(turnId, 0, "Bash", 600, { status: "error" }),
  step(turnId, 1, { input: 1650, output: 30 }, 1650),
  tool(turnId, 1, "Read"),
  step(turnId, 2, { input: 2000, output: 20 }, 2000),
];

describe("one turn in detail", () => {
  it("gives each AI step its tokens and each tool what it added to the context", () => {
    const report = detailUsage(data([row("a", { input: 4650, output: 100 }), row("b")], threeSteps("a")), { turn: "a" });
    expect(report.turns).toEqual({ matched: 1, withSteps: 1, measured: 1 });
    expect(report.turn).toMatchObject({ turnId: "a", botId: "bot-1", trigger: "user", model: "m-1", costUsd: 0.5 });
    // 1,650 less 1,000 and its answer of 50 came in with two calls; 2,000 less 1,650 and 30 with the third.
    expect(report.turn!.steps).toEqual([
      { input: 1000, cachedInput: 700, cacheWrite: 200, output: 50, ms: 400, tools: [{ name: "Read", status: "ok", addedTokens: 300 }, { name: "Bash", status: "error", addedTokens: 300 }] },
      { input: 1650, cachedInput: 0, output: 30, ms: 400, tools: [{ name: "Read", status: "ok", addedTokens: 320 }] },
      { input: 2000, cachedInput: 0, output: 20, ms: 400, tools: [] },
    ]);
    expect(report.tools).toEqual({
      Read: { calls: 2, errors: 0, measured: 2, addedTokens: 620 },
      Bash: { calls: 1, errors: 1, measured: 1, addedTokens: 300 },
    });
  });

  it("splits the input into instructions, tool results, the turn's own answers and what nothing explains", () => {
    const report = detailUsage(data([row("a", { input: 4650, output: 100 })], threeSteps("a")), { turn: "a" });
    expect(report.sections).toEqual({
      persona: { turns: 1, meanBytes: 400, estimatedTokens: 100, inputTokens: 300 },
      memory: { turns: 1, meanBytes: 80, estimatedTokens: 20, inputTokens: 60 },
    });
    // 600 tokens of results are sent again in two steps and 320 in one; the answers of 50 and 30 likewise.
    expect(report.input).toEqual({ total: 4650, sections: 360, toolResults: 1520, ownAnswers: 130, unexplained: 2640 });
    expect(report.turn!.firstStep).toEqual({ input: 1000, sections: 120, unexplained: 880 });
    expect(report.notes.join(" ")).toMatch(/unexplained.*tool definitions.*history/i);
  });

  it("does not split the input of a turn whose engine reports one sum for several calls", () => {
    const summed = [step("a", 0), tool("a", 0, "Read"), step("a", 1, { input: 5000, output: 90 })];
    const merged = [step("b", 0, { input: 5000, output: 90 }, 1800)];
    const report = detailUsage(data([row("a", { input: 5000 }), row("b", { input: 5000 })], [...summed, ...merged]), { bot: "bot-1" });
    expect(report.turns).toEqual({ matched: 2, withSteps: 2, measured: 0 });
    expect(report.input).toBeNull();
    expect(report.tools).toEqual({ Read: { calls: 1, errors: 0, measured: 0, addedTokens: 0 } });
    expect(report.sections.persona).toEqual({ turns: 2, meanBytes: 400, estimatedTokens: 100, inputTokens: 0 });
  });

  it("reads the prompt off the step where the engine counts the answer in its context", () => {
    const spans = [step("a", 0, { input: 1000, output: 50 }, 1050), tool("a", 0, "Read"), step("a", 1, { input: 1350, output: 10 }, 1360)];
    expect(detailUsage(data([row("a")], spans), { turn: "a" }).tools.Read!.addedTokens).toBe(300);
  });

  it("measures no tool across a compaction, and keeps the last line of a repeated step", () => {
    const spans = [step("a", 0, { input: 1, output: 1 }, 1), step("a", 0, { input: 9000, output: 50 }, 9000), tool("a", 0, "Read"), step("a", 1, { input: 2000, output: 10 }, 2000)];
    const report = detailUsage(data([row("a")], spans), { turn: "a" });
    expect(report.turn!.steps.map((one) => one.input)).toEqual([9000, 2000]);
    expect(report.turn!.steps[0]!.tools).toEqual([{ name: "Read", status: "ok" }]);
    expect(report.input).toBeNull();
  });

  it("still gives the sections of a turn whose steps are gone", () => {
    const report = detailUsage(data([row("a", { input: 70 })], []), { turn: "a" });
    expect(report.turns).toEqual({ matched: 1, withSteps: 0, measured: 0 });
    expect(report.turn!.steps).toEqual([]);
    expect(report.turn).not.toHaveProperty("firstStep");
    expect(report.sections.persona!.estimatedTokens).toBe(100);
    expect(report.tokens.input).toBe(70);
  });
});

describe("a selection of turns", () => {
  const routine = (runId: string, routineId = runId) => ({ trigger: { kind: "routine", routineId, runId, label: "PRIVATE ROUTINE" } });
  const store = { routines: [], runs: [
    { id: "run-c", routineId: "ch", triggerSource: "webhook", webhookId: "ch", batchRef: "batch", prompt: "PRIVATE PROMPT" },
    { id: "run-w", routineId: "wh", triggerSource: "webhook", webhookId: "wh" },
    { id: "run-s", routineId: "rt", triggerSource: "schedule" },
  ] };
  const rows = [
    row("person", { costUsd: 0.1 }), row("channel", { ...routine("run-c", "ch"), costUsd: 0.9 }), row("webhook", routine("run-w", "wh")), row("schedule", routine("run-s", "rt")),
    // Only the newest runs are kept: an older one is known by its channel.
    row("old-channel", { ...routine("gone", "ch"), botId: "bot-2", startedAt: new Date(T0 - 3 * DAY).toISOString(), costUsd: 0.2 }),
    row("unknown", routine("gone-too", "deleted")),
    { ...row("side"), turnId: undefined, trigger: { kind: "helper" } },
  ];
  const ids = (filter: Parameters<typeof detailUsage>[1]) => detailUsage(data(rows, [], store), filter).costliest!.map((one) => one.turnId).sort();

  it("tells an entry channel and a webhook from a routine", () => {
    expect(ids({ trigger: "channel" })).toEqual(["channel", "old-channel"]);
    expect(ids({ trigger: "webhook" })).toEqual(["webhook"]);
    expect(ids({ trigger: "routine" })).toEqual(["schedule", "unknown"]);
    expect(ids({ trigger: "user" })).toEqual(["person"]);
  });

  it("narrows by bot and by UTC day, together", () => {
    expect(ids({ bot: "bot-2" })).toEqual(["old-channel"]);
    expect(ids({ to: "2026-12-17" })).toEqual(["old-channel"]);
    expect(ids({ trigger: "channel", from: "2026-12-20", to: "2026-12-20" })).toEqual(["channel"]);
  });

  it("lists the costliest turns first, with the id that opens each", () => {
    const report = detailUsage(data(rows, [], store), { trigger: "channel" });
    expect(report.costliest).toEqual([
      { turnId: "channel", botId: "bot-1", trigger: "channel", input: 0, output: 0, costUsd: 0.9 },
      { turnId: "old-channel", botId: "bot-2", trigger: "channel", input: 0, output: 0, costUsd: 0.2 },
    ]);
    expect(report.tokens.costUsd).toBeCloseTo(1.1);
    expect(report).not.toHaveProperty("turn");
  });
});

describe("the command", () => {
  const script = fileURLToPath(new URL("./analyze-usage.mjs", import.meta.url));
  const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });

  it("reads its options and refuses what it does not know", () => {
    expect(parseArguments(["folder"])).toEqual({ dataDir: "folder", filter: null });
    expect(parseArguments(["--bot", "b", "folder", "--trigger", "channel", "--from", "2026-12-01"])).toEqual({ dataDir: "folder", filter: { bot: "b", trigger: "channel", from: "2026-12-01" } });
    for (const bad of [[], ["a", "b"], ["a", "--bto", "x"], ["a", "--bot"], ["a", "--trigger", "canal"], ["a", "--from", "2026-02-31"], ["a", "--from", "2026-12-02", "--to", "2026-12-01"]]) {
      expect(() => parseArguments(bad), bad.join(" ")).toThrow();
    }
  });

  it("prints no text of a conversation, a person or a routine, and writes nothing", () => {
    const dir = data([row("a", { outcome: { status: "error", reason: "PRIVATE REASON" } })], [...threeSteps("a"), tool("a", 1, "cat PRIVATE.txt", 700)], { runs: [{ id: "x", prompt: "PRIVATE" }] });
    const files = () => readdirSync(dir, { recursive: true }).map(String).sort().map((name) => name.endsWith("l") || name.endsWith("n") ? name + readFileSync(join(dir, name), "utf8") : name);
    const before = files();
    for (const args of [["--turn", "a"], ["--bot", "bot-1"]]) {
      const { status, stdout } = run(dir, ...args);
      expect(status).toBe(0);
      expect(JSON.parse(stdout).turns.matched).toBe(1);
      expect(stdout).not.toContain("PRIVATE");
    }
    expect(files()).toEqual(before);
  });

  it("fails when no turn matches", () => {
    const { status, stderr } = run(data([row("a")], []), "--turn", "nope");
    expect(status).toBe(1);
    expect(stderr).toMatch(/no turn/i);
  });
});
