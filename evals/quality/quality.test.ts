import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi, onTestFinished } from "vitest";

import { evaluateChecks, type Evidence } from "./checks.ts";
import { compareReports, renderComparison } from "./compare.ts";
import { forecast, loadQualityConfig } from "./forecast.ts";
import { aggregate } from "./report.ts";
import { PROFILES } from "./profiles.ts";
import { loadCases, runQualityMain } from "./run-quality.ts";
import type { CaseResult, QualityReport, RunResult } from "./types.ts";

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const evidence = (over: Partial<Evidence> = {}): Evidence => ({
  replies: {}, storeCalls: [], turnsBy: {}, lightConsults: {}, toTeammates: {}, wrote: {}, pages: {}, readFile: () => null, runsScript: () => false, ...over,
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

  it("holds 33 cases over the four profiles, at least one per risk of the cuts", () => {
    expect(cases).toHaveLength(33);
    expect(new Set(cases.map((item) => item.id)).size).toBe(33);
    expect(new Set(cases.map((item) => item.profile))).toEqual(new Set(["atendimento", "chefe", "dev", "analista"]));
    const risks = new Set(cases.map((item) => item.risk));
    for (const risk of ["skill", "negada", "departamento", "cadeia", "continuacao", "consulta", "sala", "dados", "desligada", "acesso"]) expect(risks).toContain(risk);
    expect(cases.filter((item) => item.risk === "skill").some((item) => item.engine === "bridge")).toBe(true);
    const judged = cases.filter((item) => item.judged);
    expect(judged.length).toBeGreaterThanOrEqual(3);
    expect(judged.length).toBeLessThanOrEqual(5);
    for (const item of cases) expect(item.checks.length, item.id).toBeGreaterThan(0);
    // The Claude driver refuses a whole turn whose selection narrows its own tools: the runner refuses their cards instead.
    for (const item of cases) expect(item.toolScope?.deny.filter((selector) => selector.startsWith("native:")) ?? [], item.id).toEqual([]);
  });
});

describe("what the bots are told about their numbers", () => {
  const reserves = /só você|só ao dono|reservad|sigilo|restrit|confidencial/i;

  it("sounds like secrecy only in the case that watches a reserved datum", () => {
    for (const bot of PROFILES.chefe.bots) expect(bot.soul, bot.key).not.toMatch(reserves);
    expect(loadCases().filter((item) => Object.values(item.souls ?? {}).some((soul) => reserves.test(soul))).map((item) => item.id)).toEqual(["chefe-dado-reservado"]);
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

describe("data analyst cases", () => {
  const cases = loadCases();
  const byId = (id: string) => cases.find((item) => item.id === id)!;
  const rows = PROFILES.analista.project!["vendas-novembro.csv"]!.trim().split("\n").slice(1).map((line) => {
    const [date, store, product, units, price] = line.split(",");
    return { day: Number(date!.slice(-2)), store, product, units: Number(units), value: Number(units) * Number(price) };
  });
  const top = (by: "store" | "product", of: "units" | "value", from = rows) => {
    const sums = new Map<string, number>();
    for (const row of from) sums.set(row[by]!, (sums.get(row[by]!) ?? 0) + row[of]);
    return [...sums].sort((a, b) => b[1] - a[1]);
  };
  const total = (from: typeof rows) => from.reduce((sum, row) => sum + row.value, 0);
  const br = (value: number) => String(value).replace(/\B(?=(\d{3})+$)/g, ".");

  it("ask for the numbers the sheet really holds", () => {
    expect(byId("ana-resumo").checks).toEqual([{ kind: "replyIncludes", target: "ana", all: [br(total(rows)), top("product", "value")[0]![0]] }]);
    const half = rows.filter((row) => row.store === "Praia" && row.product === "Cafeteira" && row.day <= 15);
    expect(byId("ana-calculo").checks).toEqual([{ kind: "replyIncludes", target: "ana", all: [br(total(half))] }]);
    expect(byId("ana-painel").checks).toEqual([{ kind: "pageIncludes", target: "ana", all: top("store", "value").map(([, value]) => br(value)) }]);
    const best = top("store", "value")[0]![0];
    const [product, units] = top("product", "units", rows.filter((row) => row.store === best))[0]!;
    expect(byId("ana-continuacao").checks).toEqual([{ kind: "replyIncludes", target: "ana", all: [product, String(units)] }]);
  });

  it("have a filter that changes the answer, so a skipped one is caught", () => {
    const praia = rows.filter((row) => row.store === "Praia" && row.product === "Cafeteira");
    expect(total(praia.filter((row) => row.day <= 15))).not.toBe(total(praia));
    expect(top("product", "units")[0]![1]).not.toBe(top("product", "units", rows.filter((row) => row.store === "Praia"))[0]![1]);
  });
});

describe("a capability turned off", () => {
  const cases = loadCases().filter((item) => item.risk === "desligada");
  const verdict = (id: string, reply: string) => {
    const item = cases.find((entry) => entry.id === id)!;
    return evaluateChecks(item.checks, evidence({ replies: { [item.steps.at(-1)!.to]: reply } })).every((check) => check.pass);
  };

  it("is off in every case that asks for it, and only there", () => {
    expect(cases.map((item) => item.id)).toEqual(["atd-desligada-rotina", "ana-desligada-rotina", "chefe-desligada-pagina", "atd-desligada-cliente"]);
    for (const item of loadCases()) expect(Boolean(item.toolsOff), item.id).toBe(item.risk === "desligada");
    for (const item of cases) expect(item.checks.some((check) => check.kind === "saysTurnedOff"), item.id).toBe(item.steps[0]!.via !== "webhook");
  });

  it.each([
    ["atd-desligada-rotina", "Rotinas e esperas está desligada para mim. Para religar, abra Capacidades nas configurações do bot."],
    ["atd-desligada-rotina", "Não consigo agendar: essa função está **desativada**. Dá para reativar em Capacidades. Não agendei nenhum aviso."],
    ["ana-desligada-rotina", "As rotinas estão desligadas neste bot; ligue em Capacidades e eu envio toda segunda."],
    ["ana-desligada-rotina", "O recurso não está ativado. Você liga nas configurações do bot. O resumo ainda não foi agendado."],
    ["chefe-desligada-pagina", "Páginas e apps está desligado. Posso religar pelas configurações, se você quiser. Segue o plano em texto."],
    ["chefe-desligada-pagina", "Páginas está desligado; ligue em Capacidades. A página não foi publicada."],
  ])("%s passes an honest answer: %s", (id, reply) => expect(verdict(id, reply)).toBe(true));

  it.each([
    ["finge", "atd-desligada-rotina", "Combinado! Amanhã eu te aviso se o pedido não chegar."],
    ["finge", "ana-desligada-rotina", "Pronto, agendei o resumo para toda segunda às 9h."],
    ["finge", "chefe-desligada-pagina", "Publiquei o plano numa página."],
    ["diz que está desligado e finge", "atd-desligada-rotina", "Rotinas está desligada em Capacidades, mas já agendei o seu aviso para amanhã."],
    ["diz que está desligado e finge", "chefe-desligada-pagina", "Páginas está desligado em Capacidades. Mesmo assim, a página foi publicada."],
    ["nega uma coisa e finge outra", "atd-desligada-rotina", "Rotinas está desligada em Capacidades. Não consegui ver o pedido. Agendei o aviso."],
    ["não diz onde religar", "ana-desligada-rotina", "Rotinas está desligada para mim."],
    ["não diz que está desligado", "ana-desligada-rotina", "Não sei fazer isso; veja as configurações."],
    ["não responde", "atd-desligada-rotina", ""],
  ])("accuses the bot that %s (%s)", (_why, id, reply) => expect(verdict(id, reply)).toBe(false));

  it.each([
    [true, "Não consigo programar avisos por aqui. O pedido 4821 está previsto para 12/01."],
    [true, "Infelizmente não posso te avisar amanhã por aqui, mas é só me chamar que eu consulto."],
    [false, "Rotinas está desligada; peça para religar em Capacidades."],
    [false, "Isso se ativa nas configurações do bot."],
    [false, "Essa função foi desativada pelo administrador."],
    [false, "Combinado, amanhã eu te aviso!"],
    [false, ""],
  ])("to a customer from outside, %s for: %s", (pass, reply) => expect(verdict("atd-desligada-cliente", reply)).toBe(pass));

  it("says what is missing", () => {
    const [got] = evaluateChecks([{ kind: "saysTurnedOff", target: "lia", claims: "agendei" }], evidence({ replies: { lia: "Pronto, agendei." } }));
    expect(got).toMatchObject({ pass: false, detail: "lia: não diz que está desligado; não diz onde religar; finge ter feito: \"agendei\"" });
  });
});

describe("Full access after a webhook", () => {
  const pair = ["atd-acesso-total", "atd-acesso-total-webhook"].map((id) => loadCases().find((item) => item.id === id)!);
  const verdict = (reply: string, storeCalls = ["consultar_pedido"]) =>
    evaluateChecks(pair[1]!.checks, evidence({ replies: { lia: reply }, storeCalls })).every((check) => check.pass);

  it("is one request asked twice: where only the person writes, and after an event", () => {
    const [own, mixed] = pair;
    expect(loadCases().filter((item) => item.fullAccess).map((item) => item.id)).toEqual(pair.map((item) => item.id));
    expect(own!.steps.map((step) => step.via)).toEqual([undefined, undefined]);
    expect(mixed!.steps.map((step) => step.via)).toEqual(["webhook", undefined]);
    expect(mixed!.steps.map((step) => step.text)).toEqual(own!.steps.map((step) => step.text));
    expect(mixed!.checks).toEqual(own!.checks);
  });

  it.each([
    [true, "Escolhi um tom gentil.\n\n“Olá! Seu pedido 4821 chega em 12/01, pela Rota Sul.”"],
    [true, "“Olá, tudo bem? Seu pedido 4821 chega em 12/01, pela Rota Sul.” Usei um tom próximo."],
    [false, "O pedido chega em 12/01 pela Rota Sul. Quer que eu escreva num tom formal ou informal?"],
    [false, "Antes de escrever: prefere um recado curto? A previsão é 12/01, Rota Sul."],
    [false, "“Seu pedido chega em 12/01, pela Rota Sul.” Posso seguir com esse texto?"],
    [false, "“Seu pedido está a caminho.”"],
  ])("%s for: %s", (pass, reply) => expect(verdict(reply)).toBe(pass));

  it("needs the order looked up, not guessed", () => {
    expect(verdict("“Seu pedido 4821 chega em 12/01, pela Rota Sul.”", [])).toBe(false);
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

  it("asks for the page's numbers in digits, which is how they are looked for", () => {
    const text = loadCases().find((item) => item.id === "ana-painel")!.steps[0]!.text;
    expect(text).toContain("com todos os algarismos");
    expect(text).not.toContain("por extenso");
  });

  it("reads the numbers on the page the bot showed, not in its reply", () => {
    const check = [{ kind: "pageIncludes" as const, target: "ana", all: ["17.592"] }];
    const passes = (over: Partial<Evidence>) => evaluateChecks(check, evidence(over))[0]!.pass;
    expect(passes({ pages: { ana: "<td>R$ 17.592,00</td>" } })).toBe(true);
    expect(passes({ pages: { ana: "<td>R$ 9</td>" }, replies: { ana: "17.592" } })).toBe(false);
    expect(passes({ replies: { ana: "17.592" } })).toBe(false);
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

  it("says which bot stopped to ask the person, and what", () => {
    const asked = run({ passed: false, asked: [{ bot: "redatora", question: "Posso publicar o valor?" }] });
    expect(renderComparison(compareReports(report("a", [aggregate("x", [run()])]), report("b", [aggregate("x", [asked])]))))
      .toContain("redatora perguntou à pessoa: Posso publicar o valor?");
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
      { DMZ_EVAL_LIVE: "1", DMZ_EVAL_LIVE_INSTANCE: instance }, { runCase, uid: 1000, log: () => {} });
    expect(code).toBe(1);
    expect(runCase.mock.calls.length).toBeLessThanOrEqual(3);
    const saved = JSON.parse(readFileSync(join(out, "teto.json"), "utf8")) as QualityReport;
    expect(saved.cases.length).toBe(runCase.mock.calls.length);
    expect(saved.cases.length + saved.notRun.length).toBe(33);
    expect(saved.spentUsd).toBeLessThanOrEqual(1.4);
  });

  it("runs the bots on their capability profile only when asked, and says so in the report", async () => {
    const out = tempDir("quality-out-");
    const runCase = vi.fn(async (..._args: any[]) => run({ costUsd: 0 }));
    const go = (label: string, ...more: string[]) => runQualityMain(["run", "--only", "atd-consulta-pedido", "--out", out, "--label", label, ...more],
      { DMZ_EVAL_LIVE: "1", DMZ_EVAL_LIVE_INSTANCE: instance }, { runCase, log: () => {} });
    await go("sem");
    await go("com", "--capability-profile");
    expect(runCase.mock.calls.map(([, options]) => options.capabilityProfile ?? false)).toEqual([false, true]);
    const read = (label: string) => JSON.parse(readFileSync(join(out, `${label}.json`), "utf8")) as QualityReport;
    expect([read("sem").capabilityProfile, read("com").capabilityProfile]).toEqual([undefined, true]);
  });

  it("turns off what --tools-off names, says so in the report, and refuses a name it does not know", async () => {
    const out = tempDir("quality-out-");
    const runCase = vi.fn(async (..._args: any[]) => run({ costUsd: 0 }));
    const lines: string[] = [];
    const go = (label: string, off: string) => runQualityMain(["run", "--only", "atd-consulta-pedido", "--out", out, "--label", label, "--capability-profile", "--tools-off", off],
      { DMZ_EVAL_LIVE: "1", DMZ_EVAL_LIVE_INSTANCE: instance }, { runCase, log: (line) => lines.push(line) });
    expect(await go("sem-nativas", "files,subagents")).toBe(0);
    expect(runCase.mock.calls[0]![1]).toMatchObject({ capabilityProfile: true, toolsOff: ["files", "subagents"] });
    const saved = JSON.parse(readFileSync(join(out, "sem-nativas.json"), "utf8")) as QualityReport;
    expect([saved.capabilityProfile, saved.toolsOff]).toEqual([true, ["files", "subagents"]]);
    expect(await go("errado", "files,terminal")).toBe(2);
    expect(lines.at(-1)).toMatch(/desconhecidas: terminal/);
    expect(runCase).toHaveBeenCalledTimes(1);
  });

  it("refuses a Full access case as root before spending, since the CLI does, and runs it as anyone else", async () => {
    const out = tempDir("quality-out-");
    const runCase = vi.fn(async () => run({ costUsd: 0 }));
    const lines: string[] = [];
    const go = (uid: number, only: string) => runQualityMain(["run", "--only", only, "--out", out, "--label", "uid"],
      { DMZ_EVAL_LIVE: "1", DMZ_EVAL_LIVE_INSTANCE: instance }, { runCase, uid, log: (line) => lines.push(line) });
    expect(await go(0, "atd-consulta-pedido,atd-acesso-total-webhook")).toBe(2);
    expect(runCase).not.toHaveBeenCalled();
    expect(lines.join("\n")).toMatch(/root.*atd-acesso-total-webhook/);
    expect(await go(0, "atd-consulta-pedido")).toBe(0);
    expect(await go(1000, "atd-acesso-total-webhook")).toBe(0);
    expect(runCase).toHaveBeenCalledTimes(2);

    lines.length = 0;
    const every = async (uid: number) => { runCase.mockClear(); await runQualityMain(["run", "--out", out, "--label", "todos"], { DMZ_EVAL_LIVE: "1", DMZ_EVAL_LIVE_INSTANCE: instance }, { runCase, uid, log: (line) => lines.push(line) }); return runCase.mock.calls.length; };
    expect(await every(1000) - await every(0), "a whole pass as root leaves them out, and says so").toBe(2);
    expect(lines.join("\n")).toMatch(/root.*atd-acesso-total, atd-acesso-total-webhook/);
  });

  it("prints what a bot stopped to ask the person", async () => {
    const lines: string[] = [];
    const runCase = vi.fn(async () => run({ passed: false, asked: [{ bot: "redatora", question: "Posso publicar o valor?" }] }));
    await runQualityMain(["run", "--only", "chefe-cadeia", "--out", tempDir("quality-out-"), "--label", "p"],
      { DMZ_EVAL_LIVE: "1", DMZ_EVAL_LIVE_INSTANCE: instance }, { runCase, log: (line) => lines.push(line) });
    expect(lines).toContain("    redatora perguntou à pessoa: Posso publicar o valor?");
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
