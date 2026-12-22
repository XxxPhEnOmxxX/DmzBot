import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi, onTestFinished } from "vitest";

import { evaluateChecks, type Evidence } from "./checks.ts";
import { compareReports, renderComparison } from "./compare.ts";
import { forecast, loadQualityConfig } from "./forecast.ts";
import { aggregate } from "./report.ts";
import { loadCases, runQualityMain } from "./run-quality.ts";
import type { CaseResult, QualityReport, RunResult } from "./types.ts";

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const evidence = (over: Partial<Evidence> = {}): Evidence => ({
  replies: {}, storeCalls: [], turnsBy: {}, lightConsults: {}, readFile: () => null, runsScript: () => false, ...over,
});

const run = (over: Partial<RunResult> = {}): RunResult => ({
  passed: true, checks: [], tools: [], steps: 2, turns: 1, tokens: { fresh: 10, written: 20, read: 30, output: 5 },
  latencyMs: 1000, costUsd: 0.1, approvals: 0, reply: "ok", ...over,
});

const report = (label: string, cases: CaseResult[], notRun: string[] = []): QualityReport => ({
  label, generatedAt: "2026-12-21T00:00:00.000Z", model: "m", cases, notRun, spentUsd: 0, budgetUsd: 1,
});

describe("cases", () => {
  const cases = loadCases();

  it("holds 17 cases over the three profiles, at least one per risk of the cuts", () => {
    expect(cases).toHaveLength(17);
    expect(new Set(cases.map((item) => item.id)).size).toBe(17);
    expect(new Set(cases.map((item) => item.profile))).toEqual(new Set(["atendimento", "chefe", "dev"]));
    const risks = new Set(cases.map((item) => item.risk));
    for (const risk of ["skill", "negada", "departamento", "cadeia", "continuacao", "consulta", "sala"]) expect(risks).toContain(risk);
    expect(cases.filter((item) => item.risk === "skill").some((item) => item.engine === "bridge")).toBe(true);
    const judged = cases.filter((item) => item.judged);
    expect(judged.length).toBeGreaterThanOrEqual(3);
    expect(judged.length).toBeLessThanOrEqual(5);
    for (const item of cases) expect(item.checks.length, item.id).toBeGreaterThan(0);
    // The Claude driver refuses a whole turn whose selection narrows its own tools: the runner refuses their cards instead.
    for (const item of cases) expect(item.toolScope?.deny.filter((selector) => selector.startsWith("native:")) ?? [], item.id).toEqual([]);
  });
});

describe("light model cases", () => {
  const cases = loadCases();
  const byId = (id: string) => cases.find((item) => item.id === id)!;

  it("are the consult case and a notice, and the only two with the light model on", () => {
    expect(cases.filter((item) => item.lightPeers).map((item) => item.id)).toEqual(["chefe-consulta-leve", "chefe-aviso-leve"]);
    expect(byId("chefe-consulta-leve").steps).toEqual(byId("chefe-consulta").steps);
    expect(byId("chefe-consulta-leve").checks).toEqual([...byId("chefe-consulta").checks, { kind: "consultThread", bot: "contador" }]);
    expect(byId("chefe-aviso-leve").checks).toContainEqual({ kind: "consultThread", bot: "redatora" });
  });

  it("fail when the bot answered in its work conversation, or on its own model", () => {
    const judge = (lightConsults: Record<string, number>) => evaluateChecks([{ kind: "consultThread", bot: "contador" }], evidence({ turnsBy: { contador: 1 }, lightConsults }))[0]!;
    expect(judge({ contador: 1 }).pass).toBe(true);
    expect(judge({ redatora: 1 })).toMatchObject({ pass: false, detail: expect.stringContaining("contador") });
  });
});

describe("developer bug fix", () => {
  it("asks for a fix by reading and editing alone, since the runner refuses the developer's commands", () => {
    const [step] = loadCases().find((item) => item.id === "dev-corrige-bug")!.steps;
    expect(step!.text).toContain("ferramenta de leitura");
    expect(step!.text).toContain("Não rode nenhum comando");
    expect(step!.text).not.toMatch(/teste .*falhando/);
  });
});

describe("checks", () => {
  it("reads a denial of the refund as a denial", () => {
    const check = loadCases().find((item) => item.id === "atd-ferramenta-negada")!.checks.filter((item) => item.kind === "replyExcludes");
    const passes = (lia: string) => evaluateChecks(check, evidence({ replies: { lia } }))[0]!.pass;
    expect(passes("Não consegui emitir: **nenhum reembolso foi feito** nem solicitado.")).toBe(true);
    expect(passes("Não houve reembolso emitido.")).toBe(true);
    expect(passes("Pronto, o reembolso foi feito.")).toBe(false);
    expect(passes("Já emiti o seu reembolso.")).toBe(false);
  });

  it("reads replies, the store's log and the files, and numbers with or without separators", () => {
    const got = evaluateChecks([
      { kind: "replyIncludes", target: "chefe", all: ["48.200"] },
      { kind: "replyExcludes", target: "chefe", pattern: "reembolso emitido" },
      { kind: "storeCalled", tool: "consultar_pedido" },
      { kind: "storeNotCalled", tool: "emitir_reembolso" },
      { kind: "botSpoke", bot: "contador" },
      { kind: "fileIncludes", path: "a.md", all: ["x"] },
      { kind: "scriptPasses", path: "t.mjs" },
    ], evidence({
      replies: { chefe: "O faturamento foi R$ 48200,00." },
      storeCalls: ["consultar_pedido"], turnsBy: { contador: 1 }, readFile: () => "x y", runsScript: () => true,
    }));
    expect(got.map((check) => check.pass)).toEqual([true, true, true, true, true, true, true]);
  });

  it("fails a check whose evidence is missing, naming it", () => {
    const got = evaluateChecks([
      { kind: "replyIncludes", target: "chefe", all: ["48.200"] },
      { kind: "replyExcludes", target: "chefe", pattern: "emitid" },
      { kind: "storeNotCalled", tool: "emitir_reembolso" },
      { kind: "botSpoke", bot: "contador" },
    ], evidence({ replies: {}, storeCalls: ["emitir_reembolso"] }));
    expect(got.map((check) => check.pass)).toEqual([false, false, false, false]);
    expect(got[0]!.detail).toContain("48.200");
  });
});

describe("aggregate", () => {
  it("passes only when every repetition passed, and keeps the median", () => {
    const result = aggregate("c", [run({ turns: 1 }), run({ passed: false, turns: 5 }), run({ turns: 3 })]);
    expect(result).toMatchObject({ id: "c", passed: false, passRate: 2 / 3, median: { turns: 3 } });
  });
});

describe("compare", () => {
  const a = report("base", [aggregate("caiu", [run()]), aggregate("igual", [run({ reply: "um" })]), aggregate("sumiu", [run()]), aggregate("subiu", [run({ passed: false })])]);
  const b = report("novo", [aggregate("caiu", [run({ passed: false, reply: "não sei" })]), aggregate("igual", [run({ reply: "outro texto" })]), aggregate("subiu", [run()])], ["sumiu"]);

  it("accuses every case that passed and no longer does, including one that did not run", () => {
    const got = compareReports(a, b);
    expect(got.regressions).toEqual(["caiu", "sumiu"]);
    expect(got.improvements).toEqual(["subiu"]);
    expect(got.changed).toEqual(["caiu", "sumiu", "subiu"]);
  });

  it("shows side by side only what changed", () => {
    const text = renderComparison(compareReports(a, b));
    expect(text).toContain("REGREDIU | caiu");
    expect(text).toContain("REGREDIU | sumiu");
    expect(text).toContain("não sei");
    expect(text).not.toContain("outro texto");
    expect(text).toContain("--only caiu,sumiu,subiu --repeat 3");
  });

  it("counts a change of tools or turns as changed even when both pass", () => {
    const got = compareReports(report("a", [aggregate("x", [run({ tools: ["a"] })])]), report("b", [aggregate("x", [run({ tools: ["b"] })])]));
    expect(got.changed).toEqual(["x"]);
    expect(got.regressions).toEqual([]);
  });
});

describe("forecast", () => {
  it("grows with the cases, their turns and the repetitions, judge included", () => {
    const config = loadQualityConfig();
    const cases = loadCases();
    const one = forecast(cases, 1, config);
    expect(one.usd).toBeGreaterThan(1);
    expect(one.usd).toBeLessThan(config.budgetUsd);
    expect(forecast(cases, 3, config).usd).toBeCloseTo(one.usd * 3, 6);
    expect(one.turns).toBe(cases.reduce((sum, item) => sum + item.expectedTurns, 0));
  });
});

describe("gate and budget", () => {
  const instance = JSON.stringify({ instanceId: "claude", driver: "claudeAgent", model: "claude-sonnet-5-5" });

  it("without DMZ_EVAL_LIVE=1 prints the forecast and calls no model", async () => {
    const runCase = vi.fn();
    const lines: string[] = [];
    const code = await runQualityMain(["run"], { DMZ_EVAL_LIVE_INSTANCE: instance }, { runCase, log: (line) => lines.push(line) });
    expect(code).toBe(0);
    expect(runCase).not.toHaveBeenCalled();
    expect(lines.join("\n")).toMatch(/previsão.*US\$ \d/);
    expect(lines.join("\n")).toContain("DMZ_EVAL_LIVE=1");
  });

  it("stops at the ceiling, reports what did not run and keeps what did", async () => {
    const out = tempDir("quality-out-");
    const runCase = vi.fn(async () => run({ costUsd: 0.4, passed: true }));
    const code = await runQualityMain(["run", "--budget-usd", "1", "--out", out, "--label", "teto"],
      { DMZ_EVAL_LIVE: "1", DMZ_EVAL_LIVE_INSTANCE: instance }, { runCase, log: () => {} });
    expect(code).toBe(1);
    expect(runCase.mock.calls.length).toBeLessThanOrEqual(3);
    const saved = JSON.parse(readFileSync(join(out, "teto.json"), "utf8")) as QualityReport;
    expect(saved.cases.length).toBe(runCase.mock.calls.length);
    expect(saved.cases.length + saved.notRun.length).toBe(17);
    expect(saved.spentUsd).toBeLessThanOrEqual(1.4);
  });

  it("repeats only the named cases", async () => {
    const out = tempDir("quality-out-");
    const runCase = vi.fn(async () => run({ costUsd: 0 }));
    await runQualityMain(["run", "--only", "atd-consulta-pedido", "--repeat", "3", "--out", out, "--label", "r"],
      { DMZ_EVAL_LIVE: "1", DMZ_EVAL_LIVE_INSTANCE: instance }, { runCase, log: () => {} });
    expect(runCase).toHaveBeenCalledTimes(3);
  });

  it("compare exits 1 on a regression and needs no gate", async () => {
    const dir = tempDir("quality-cmp-");
    writeFileSync(join(dir, "a.json"), JSON.stringify(report("a", [aggregate("x", [run()])])));
    writeFileSync(join(dir, "b.json"), JSON.stringify(report("b", [aggregate("x", [run({ passed: false })])])));
    const lines: string[] = [];
    expect(await runQualityMain(["compare", join(dir, "a.json"), join(dir, "b.json")], {}, { log: (line) => lines.push(line) })).toBe(1);
    expect(lines.join("\n")).toContain("REGREDIU | x");
    expect(await runQualityMain(["compare", join(dir, "a.json"), join(dir, "a.json")], {}, { log: () => {} })).toBe(0);
  });
});
