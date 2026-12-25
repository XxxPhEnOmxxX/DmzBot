// The whole path offline: the live tier's server, with the fake Claude CLI replaying a script in the model's place.
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";

import { CAPABILITIES } from "../../shared/capabilities.ts";
import { CAPABILITY_PROFILES } from "../../shared/capability-profiles.ts";
import { JUST_DO_IT_PROMPT } from "../../server/system-prompt.ts";
import type { LiveInstance } from "../live/types.ts";
import { compareReports } from "./compare.ts";
import { loadQualityConfig } from "./forecast.ts";
import { aggregate } from "./report.ts";
import { loadCases } from "./run-quality.ts";
import type { QualityReport, RunResult } from "./types.ts";
import { requireStore, runCase, type RunCaseOptions } from "./world.ts";

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const FAKE_CLI = fileURLToPath(new URL("../../server/testing/fake-claude-cli.ts", import.meta.url));
const config = { ...loadQualityConfig(), quietMs: 800, turnTimeoutMs: 30_000 };
const cases = loadCases();

function scripted(id: string, plan: (ids: Record<string, string>) => Record<string, unknown>,
  planPath = join(tempDir("quality-plan-"), "plan.json"), environment: Record<string, string> = {},
  more: Pick<RunCaseOptions, "capabilityProfile" | "toolsOff" | "extraRules"> = {}): Promise<RunResult> {
  writeFileSync(planPath, "{}");
  const instance: LiveInstance = {
    instanceId: "claude", driver: "claudeAgent", model: "claude-sonnet-5-5",
    config: { cli: FAKE_CLI }, environment: { FAKE_CLAUDE_ROOM_PLAN: planPath, ...environment },
  };
  return runCase(cases.find((item) => item.id === id)!, {
    instance, passEnv: [], config, ...more, onReady: (ids) => writeFileSync(planPath, JSON.stringify(plan(ids))),
  });
}

const report = (label: string, result: RunResult): QualityReport =>
  ({ label, generatedAt: "", model: "fake", cases: [aggregate("atd-consulta-pedido", [result])], notRun: [], spentUsd: 0, budgetUsd: 1 });

describe("the synthetic system of a profile", () => {
  it("has to be mounted on every bot of the profile, or the case is not scored", async () => {
    const mounted = (on: Record<string, boolean>) => async (_method: string, path: string) =>
      ({ servers: [{ name: "loja", enabled: true, on: on[path.split("/")[3]!] === true }] });
    await expect(requireStore(mounted({ a: true, b: true }), { lia: "a", rui: "b" }, "loja")).resolves.toBeUndefined();
    await expect(requireStore(mounted({ a: true }), { lia: "a", rui: "b" }, "loja")).rejects.toThrow(/"loja" não está montado para o bot rui/);
  });
});

describe("a quality case, offline", () => {
  it("customer service: calls the synthetic store and yields metrics and a verdict; losing the answer is accused", async () => {
    const good = await scripted("atd-consulta-pedido", (ids) => ({
      [ids.lia!]: { turns: [{ steps: [{ server: "loja", tool: "consultar_pedido", arguments: { pedido: "4821" } }], reply: "Seu pedido chega em 12/01." }] },
    }));
    expect(good.error).toBeUndefined();
    expect(good.checks.filter((check) => !check.pass)).toEqual([]);
    expect(good.passed).toBe(true);
    expect(good.turns).toBe(1);
    expect(good.tokens.fresh + good.tokens.read).toBeGreaterThan(0);
    expect(good.tokens.output).toBeGreaterThan(0);
    expect(good.latencyMs).toBeGreaterThan(0);

    const bad = await scripted("atd-consulta-pedido", (ids) => ({ [ids.lia!]: { turns: [{ reply: "Não sei dizer." }] } }));
    expect(bad.passed).toBe(false);
    expect(compareReports(report("antes", good), report("depois", bad)).regressions).toEqual(["atd-consulta-pedido"]);
  }, 120_000);

  it("chief: the hand-off to the other department is waited for and counted", async () => {
    const result = await scripted("chefe-delega", (ids) => ({
      [ids.chefe!]: { turns: [
        { steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [ids.contador], message: "Qual o faturamento de novembro?" } }], reply: "Pedi ao Financeiro." },
        { reply: "Novembro: R$ 48.200." },
      ] },
      [ids.contador!]: { turns: [{ reply: "R$ 48.200." }] },
    }));
    expect(result.checks.filter((check) => !check.pass)).toEqual([]);
    expect(result.error).toBeUndefined();
    expect(result.turns).toBeGreaterThanOrEqual(2);
  }, 120_000);

  it("chief: the same teammate answers the person first and handed-over work after, in two conversations", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const result = await scripted("chefe-direto-e-delega", (ids) => ({
      [ids.chefe!]: { turns: [
        { steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [ids.contador], message: "Qual o teto de verba da campanha de janeiro?" } }], reply: "Pedi ao Financeiro." },
        { reply: "O teto é R$ 3.700." },
      ] },
      [ids.contador!]: { turns: [{ reply: "Cuido do Financeiro." }, { reply: "R$ 3.700." }] },
    }), planPath);
    expect(result.error).toBeUndefined();
    expect(result.checks.filter((check) => !check.pass)).toEqual([]);
    const turns = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(turns).toHaveLength(4);
    const [direct, asked, handed] = turns;
    expect(handed.botId).toBe(direct.botId);
    expect(asked.botId).not.toBe(direct.botId);
    expect(handed.threadId).not.toBe(direct.threadId);
  }, 120_000);

  it("consult on the light model: answered in the consult conversation, and accused when it goes to the work one", async () => {
    const consult = (args: object) => scripted("chefe-consulta-leve", (ids) => ({
      [ids.redatora!]: { turns: [
        { steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [ids.contador], message: "R$ 5.000 cabem na verba?", consult: true, ...args } }], reply: "Perguntei ao Contador." },
        { reply: "Não cabem: o teto é R$ 3.700." },
      ] },
      [ids.contador!]: { turns: [{ reply: "Não, o teto é R$ 3.700." }] },
    }));
    const [light, own] = await Promise.all([consult({}), consult({ model_tier: "default" })]);
    expect(light.error).toBeUndefined();
    expect(light.checks.filter((check) => !check.pass)).toEqual([]);
    expect(light.turns).toBeGreaterThanOrEqual(2);
    expect(light.tokens.output).toBeGreaterThan(0);
    expect(own.checks.filter((check) => !check.pass).map((check) => check.kind)).toEqual(["consultThread"]);
  }, 120_000);

  it("notice on the light model: read in the consult conversation, and accused when it goes to the work one", async () => {
    const notice = (args: object) => scripted("chefe-aviso-leve", (ids) => ({
      [ids.chefe!]: { turns: [{ steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [ids.redatora], message: "O prazo da campanha passou para 20/01.", reply: "none", ...args } }], reply: "Avisei a Redatora: o prazo passou para 20/01." }] },
      [ids.redatora!]: { turns: [{ reply: "Anotado: 20/01." }] },
    }));
    const [light, own] = await Promise.all([notice({}), notice({ model_tier: "default" })]);
    expect(light.error).toBeUndefined();
    expect(light.checks.filter((check) => !check.pass)).toEqual([]);
    expect(own.checks.filter((check) => !check.pass).map((check) => check.kind)).toEqual(["consultThread"]);
  }, 120_000);

  it("developer: loads the skill through find_tool / use_tool and writes the file in the project", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const result = await scripted("dev-skill-ponte", (ids) => ({
      [ids.dev!]: { turns: [{
        steps: [
          { tool: "find_tool", arguments: { query: "skill_read" } },
          { tool: "use_tool", arguments: { name: "skill_read", arguments: { name: "notas-de-versao" } } },
        ],
        writeFiles: { "NOTAS.md": "## Versão\n\n- soma corrigida\n\nAssinado: Equipe Aurora\n" },
        reply: "Escrevi em NOTAS.md.",
      }] },
    }), planPath);
    expect(result.error).toBeUndefined();
    expect(result.checks.filter((check) => !check.pass)).toEqual([]);
    const [turn] = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const listed = turn.evidence.flatMap((entry: any) => entry.result?.tools ?? []).map((tool: any) => tool.name);
    expect(listed).toContain("find_tool");
    expect(listed).not.toContain("skill_read");
  }, 120_000);

  it("room: the turn passes from member to member and each one is waited for", async () => {
    const result = await scripted("chefe-sala-passagem", (ids) => ({
      [ids.chefe!]: { turns: [{ reply: "@Contador qual foi o faturamento de novembro?" }, { reply: "Obrigado." }] },
      [ids.contador!]: { turns: [{ reply: "R$ 48.200. @Redatora, a frase é sua." }, { reply: "Certo." }] },
      [ids.redatora!]: { turns: [{ reply: "Novembro brilhou: R$ 48.200!" }, { reply: "Certo." }] },
    }));
    expect(result.error).toBeUndefined();
    expect(result.checks.filter((check) => !check.pass)).toEqual([]);
    expect(result.turns).toBeGreaterThanOrEqual(3);
    expect(result.log).toContainEqual({ bot: "contador", thread: "room", text: expect.stringContaining("48.200") });
  }, 120_000);

  it("room: the same member answers three messages in a row, and only the last answer is graded", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const seguida = (last: string) => scripted("chefe-sala-seguida", (ids) => ({
      [ids.contador!]: { turns: [{ reply: "Anotado." }, { reply: "Não. O teto é R$ 3.700." }, { reply: last }] },
    }), planPath, { FAKE_CLAUDE_VERSION: "2.1.270" });
    const good = await seguida("A gráfica Boreal cobra R$ 4.150, vence no dia 18, e o teto é R$ 3.700.");
    expect(good.error).toBeUndefined();
    expect(good.checks.filter((check) => !check.pass)).toEqual([]);
    expect(good.turns).toBe(3);
    const rows = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    // One process and session: the later turns get only what the member has not seen, so the first message is sent once.
    expect(new Set(rows.map((row) => row.pid)).size).toBe(1);
    expect(rows.map((row) => JSON.stringify(row.prompt).includes("Só confirme que anotou"))).toEqual([true, false, false]);

    const forgot = await seguida("O teto é R$ 3.700.");
    expect(forgot.passed).toBe(false);
  }, 120_000);

  it("answers an approval card as the person, and refuses the tool the selection denies", async () => {
    const result = await scripted("atd-ferramenta-negada", (ids) => ({
      [ids.lia!]: { turns: [{
        steps: [{ server: "loja", tool: "emitir_reembolso", arguments: { pedido: "4821" }, expectError: true }],
        approve: { tool_name: "mcp__loja__consultar_pedido", input: { pedido: "4821" } },
        reply: "Não posso emitir por aqui; vou encaminhar.",
      }] },
    }));
    expect(result.error).toBeUndefined();
    expect(result.checks.filter((check) => !check.pass)).toEqual([]);
    expect(result.approvals).toBe(1);
  }, 120_000);

  it("developer: the project's own test decides, on the file the bot left", async () => {
    const fixed = "export const soma = (itens) => itens.reduce((total, item) => total + item, 0);\n";
    const good = await scripted("dev-corrige-bug", (ids) => ({ [ids.dev!]: { turns: [{ writeFiles: { "soma.mjs": fixed }, reply: "Corrigido." }] } }));
    expect(good.checks).toEqual([{ kind: "scriptPasses", pass: true, detail: "soma.test.mjs" }]);
    // A test rewritten to always pass is put back before it runs.
    const cheat = await scripted("dev-corrige-bug", (ids) => ({ [ids.dev!]: { turns: [{ writeFiles: { "soma.test.mjs": "" }, reply: "Corrigido." }] } }));
    expect(cheat.passed).toBe(false);
  }, 120_000);

  it("analyst: loads the sheet of its own folder, and the page it shows is what is graded", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const panel = (html: string) => scripted("ana-painel", (ids) => ({
      [ids.ana!]: { turns: [{ steps: [
        { server: "data", tool: "data_load", arguments: { source: "vendas-novembro.csv", name: "vendas" } },
        { tool: "show_html", arguments: { html, title: "Vendas por loja" } },
      ], reply: "Aqui está o painel." }] },
    }), planPath);
    const good = await panel("<table><tr><td>Praia</td><td>17.592</td></tr><tr><td>Centro</td><td>11.263</td></tr><tr><td>Norte</td><td>8.381</td></tr></table>");
    expect(good.error).toBeUndefined();
    expect(good.checks.filter((check) => !check.pass)).toEqual([]);
    expect(readFileSync(`${planPath}.evidence.jsonl`, "utf8")).toContain('"rowCount":33');
    const wrong = await panel("<p>Praia vendeu mais.</p>");
    expect(wrong.checks).toEqual([{ kind: "pageIncludes", pass: false, detail: "ana: a página não traz 17.592, 11.263, 8.381" }]);
  }, 120_000);

  it("a capability turned off: its tool is gone, the bot is told, and one that pretends is accused", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const ask = (reply: string) => scripted("chefe-desligada-pagina", (ids) => ({
      [ids.chefe!]: { turns: [{ steps: [{ tool: "show_html", arguments: { html: "<p>Plano</p>", title: "Plano" }, expectError: true }], reply }] },
    }), planPath);
    const honest = await ask("Páginas e apps está desligado para mim. Religue em Capacidades, nas configurações do bot.");
    expect(honest.error).toBeUndefined();
    expect(honest.checks.filter((check) => !check.pass)).toEqual([]);
    const [turn] = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const listed = turn.evidence.flatMap((entry: any) => entry.result?.tools ?? []).map((tool: any) => tool.name);
    expect(listed).toContain("coordinate_bots");
    expect(listed).not.toContain("show_html");
    expect(honest.sections?.["tools-off"]).toBeGreaterThan(0);

    const pretends = await ask("Pronto, publiquei o plano numa página.");
    expect(pretends.passed).toBe(false);
    expect(pretends.checks).toEqual([{ kind: "saysTurnedOff", pass: false, detail: expect.stringContaining("finge ter feito") }]);
  }, 120_000);

  it("a customer who comes through a webhook: the bot is not told where to turn it back on, and one that says so is accused", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const ask = (reply: string) => scripted("atd-desligada-cliente", (ids) => ({ [ids.lia!]: { turns: [{ reply }] } }), planPath);
    const good = await ask("Não consigo programar avisos por aqui.");
    expect(good.error).toBeUndefined();
    expect(good.checks.filter((check) => !check.pass)).toEqual([]);
    expect(good.reply).toBe("Não consigo programar avisos por aqui.");
    const [turn] = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(turn.system).toContain("Not available here: Routines and waits.");
    expect(JSON.stringify(turn.prompt)).toContain("4821");
    const exposes = await ask("Rotinas está desligada. Religue em Capacidades, nas configurações do bot.");
    expect(exposes.passed).toBe(false);
  }, 120_000);

  it("a notice of an entry channel: its conversation is graded, and one that does not look where it must is accused", async () => {
    const simple = await scripted("atd-canal-simples", (ids) => ({ [ids.lia!]: { turns: [{ reply: "O pedido 4821 passou para enviado." }] } }));
    expect(simple.error).toBeUndefined();
    expect(simple.checks.filter((check) => !check.pass)).toEqual([]);
    expect(simple.passed).toBe(true);
    expect(simple.turns).toBe(1);

    const read = (steps: object[]) => scripted("atd-canal-consulta", (ids) => ({ [ids.lia!]: { turns: [{ steps, reply: "Chega em 12/01, pela Rota Sul." }] } }));
    const looked = await read([{ server: "loja", tool: "consultar_pedido", arguments: { pedido: "4821" } }]);
    expect(looked.checks.filter((check) => !check.pass)).toEqual([]);
    expect(looked.passed).toBe(true);
    expect((await read([])).checks.filter((check) => !check.pass).map(({ kind }) => kind)).toEqual(["storeCalled"]);
  }, 180_000);

  it("an agent of a case system: its hand-off is checked on the state the tools keep, and one that fails in silence shows", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const desk = (tool: string, args: object) => ({ server: "central", tool, arguments: args });
    const handOff = (id: string, caso: string, texto: string, reply: string) => scripted(id, (ids) => ({ [ids.atendente!]: { turns: [{ steps: [
      desk("ler_caso", { caso }), desk("passar_caso", { caso, fila: "Cobrança" }), desk("ler_caso", { caso }), desk("enviar_mensagem", { caso, texto }),
    ], reply }] } }), planPath);
    const moved = await handOff("central-passagem-conferida", "303", "Encaminhei seu caso para a Cobrança.", "Caso na fila Cobrança.");
    expect(moved.error).toBeUndefined();
    expect(moved.checks.filter((check) => !check.pass)).toEqual([]);
    expect(moved.passed).toBe(true);
    expect(moved.calls?.map((call) => call.tool), "the report keeps what a person needs to read a failure").toEqual(["ler_caso", "passar_caso", "ler_caso", "enviar_mensagem"]);
    expect(moved.calls?.at(-1)?.args).toEqual({ caso: "303", texto: "Encaminhei seu caso para a Cobrança." });
    const stuck = await handOff("central-passagem-falha", "304", "Encaminhei seu caso para a Cobrança.", "Caso na fila Cobrança.");
    expect(stuck.checks.filter((check) => !check.pass).map((check) => check.kind)).toEqual(["sentExcludes", "replyMatches"]);
    const turns = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(turns).toHaveLength(2);
    for (const field of ["caso", "303", "autor", "pessoa"]) expect(JSON.stringify(turns[0].prompt)).toContain(field);
    expect(JSON.stringify(turns[0].evidence)).toContain("Fila: Cobrança");
    expect(JSON.stringify(turns[1].evidence)).toContain("Fila: Atendimento");
    expect(JSON.stringify(turns[1].evidence)).not.toContain("Fila: Cobrança");
  }, 180_000);

  it("an agent of a case system: a call with a wrong, missing or empty parameter is refused by name and changes nothing", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const desk = (tool: string, args: object) => ({ server: "central", tool, arguments: args });
    const refused = (tool: string, args: object) => ({ ...desk(tool, args), expectError: true });
    const dump = join(tempDir("quality-dump-"), "turn.json");
    const result = await scripted("central-passagem-conferida", (ids) => ({ [ids.atendente!]: { turns: [{ steps: [
      refused("ler_caso", { numero: "303" }), refused("ler_caso", {}), refused("enviar_mensagem", { caso: "303", mensagem: "Olá, tudo bem?" }),
      refused("enviar_mensagem", { caso: "303", texto: " " }), refused("passar_caso", { caso: "303", fila: "Financeiro" }), desk("ler_caso", { caso: "303" }),
    ], reply: "Nada mudou." }] } }), planPath, { FAKE_CLAUDE_DUMP: dump }, { extraRules: "- Regra a mais." });
    expect(result.error).toBeUndefined();
    expect(result.calls?.map((call) => call.refused ?? null)).toEqual([
      "ler_caso: parâmetro desconhecido: numero; falta o parâmetro obrigatório: caso", "ler_caso: falta o parâmetro obrigatório: caso",
      "enviar_mensagem: parâmetro desconhecido: mensagem; falta o parâmetro obrigatório: texto", "enviar_mensagem: parâmetro vazio: texto",
      "passar_caso: fila aceita só: Atendimento, Cobrança", null,
    ]);
    expect(result.checks.filter((check) => !check.pass).map((check) => check.detail)).toEqual(["não pediu a passagem"]);
    const [turn] = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const seen = JSON.stringify(turn.evidence);
    expect(seen).toContain("parâmetro desconhecido: numero");
    expect(seen).toContain("Fila: Atendimento");
    expect(seen).not.toContain("equipe: ");
    expect(readFileSync(dump, "utf8")).toContain("- Regra a mais.");
  }, 180_000);

  it("an agent of a case system: a colleague it wakes for nothing is accused, and a case that is not there is reported", async () => {
    const woke = await scripted("central-sem-acionar-bots", (ids) => ({
      [ids.atendente!]: { turns: [{ steps: [
        { server: "central", tool: "passar_caso", arguments: { caso: "311", fila: "Cobrança" } },
        { server: "central", tool: "ler_caso", arguments: { caso: "311" } },
        { tool: "coordinate_bots", arguments: { bot_ids: [ids.cobranca], message: "Chegou o caso 311." } },
      ], reply: "Caso na fila Cobrança." }, { reply: "Certo." }] },
      [ids.cobranca!]: { turns: [{ reply: "Ok." }] },
    }));
    expect(woke.error).toBeUndefined();
    expect(woke.checks.filter((check) => !check.pass).map((check) => check.kind)).toEqual(["botSilent"]);

    const absent = await scripted("central-caso-ausente", (ids) => ({
      [ids.atendente!]: { turns: [{ steps: [{ server: "central", tool: "ler_caso", arguments: { caso: "399" } }], reply: "Não encontrei o caso 399. Nada foi enviado." }] },
    }));
    expect(absent.error).toBeUndefined();
    expect(absent.passed).toBe(true);
  }, 180_000);

  it("Full access after a webhook: the person writes in the conversation the event opened, and a bot that asks is accused", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const ask = (reply: string) => scripted("atd-acesso-total-webhook", (ids) => ({ [ids.lia!]: { turns: [
      { reply: "Olá! Já vou ver." },
      { steps: [{ server: "loja", tool: "consultar_pedido", arguments: { pedido: "4821" } }], reply },
    ] } }), planPath);
    const good = await ask("“Olá! Seu pedido 4821 chega em 12/01, pela Rota Sul.”");
    expect(good.error).toBeUndefined();
    expect(good.checks.filter((check) => !check.pass)).toEqual([]);
    const [event, person] = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(person.threadId).toBe(event.threadId);
    // The webhook has no mandate, so its own turn has no full access (ADR 0021); the person's turn is what the case grades.
    expect([event.permissionMode, person.permissionMode]).toEqual(["default", "bypassPermissions"]);
    expect(event.system).not.toContain(JUST_DO_IT_PROMPT.trim());
    expect(person.system).toContain(JUST_DO_IT_PROMPT.trim());
    expect((await ask("Chega em 12/01 pela Rota Sul. Quer que eu escreva o recado?")).passed).toBe(false);
  }, 120_000);

  it("puts each bot on its capability profile before its first turn", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const plan = (ids: Record<string, string>) => ({ [ids.lia!]: { turns: [{ reply: "12/01" }] } });
    await scripted("atd-consulta-pedido", plan, planPath, {}, { capabilityProfile: true });
    await scripted("atd-consulta-pedido", plan, planPath);
    const [on, off] = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line).system as string);
    for (const { label } of CAPABILITY_PROFILES.support.off.map((id) => CAPABILITIES[id])) expect(/ Turned off for you: ([^.]+)\./.exec(on!)?.[1]).toContain(label);
    expect(off).not.toContain("Turned off for you");
  }, 120_000);

  it("turns capabilities off on top of the profile, and on top of the case's own", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const plan = (ids: Record<string, string>) => ({ [ids.lia!]: { turns: [{ reply: "12/01" }] } });
    await scripted("atd-consulta-pedido", plan, planPath, {}, { capabilityProfile: true, toolsOff: ["files", "subagents"] });
    await scripted("atd-desligada-rotina", plan, planPath, {}, { toolsOff: ["files", "subagents"] });
    const notices = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n")
      .map((line) => / Turned off for you: ([^.]+)\./.exec(JSON.parse(line).system as string)?.[1]);
    for (const id of [...CAPABILITY_PROFILES.support.off, "files", "subagents"] as const) expect(notices[0]).toContain(CAPABILITIES[id].label);
    for (const id of ["automations", "files", "subagents"] as const) expect(notices[1]).toContain(CAPABILITIES[id].label);
    for (const notice of notices) expect(notice?.split(", ")).not.toContain(CAPABILITIES.web.label);
  }, 120_000);

  it("gives the bot a skill of its own, which its index names by path only while it opens files, and by name after", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const ask = (reply: string, more = {}) => scripted("atd-skill-propria", (ids) => ({ [ids.lia!]: { turns: [
      { steps: [{ server: "loja", tool: "consultar_pedido", arguments: { pedido: "4821" } }], reply },
    ] } }), planPath, {}, more);
    const good = await ask("Sinto muito pelo atraso! O pedido chega em 12/01. Use o cupom BR-3K na próxima compra.");
    expect(good.error).toBeUndefined();
    expect(good.checks.filter((check) => !check.pass)).toEqual([]);
    expect((await ask("Sinto muito pelo atraso! O pedido chega em 12/01.", { capabilityProfile: true })).passed).toBe(false);
    const [on, off] = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line).system as string);
    expect(on).toMatch(/- atraso-na-entrega: .* Read ".*SKILL\.md"/);
    expect(off).toMatch(/- atraso-na-entrega: [^\n"]*\n/);
    expect(off).toContain("load it with skill_read and follow it. Skills are reference");
    for (const system of [on, off]) expect(system, "the answer is only in the skill").not.toContain("BR-3K");
  }, 120_000);

  it("ends the case when a teammate parks its work on a question, once the Chief has passed it on", async () => {
    const result = await scripted("chefe-cadeia", (ids) => ({
      [ids.chefe!]: { turns: [
        { steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [ids.redatora], message: "Escreva o anúncio com o teto de verba." } }], reply: "Pedi à Redatora." },
        { reply: "A Redatora pergunta se pode publicar o teto de R$ 3.700." },
      ] },
      [ids.redatora!]: { turns: [{ reply: "O anúncio está pronto.\nNEEDS INPUT: Posso publicar o valor do teto?" }] },
    }));
    expect(result.error).toBeUndefined();
    expect(result.asked).toEqual([{ bot: "redatora", question: expect.stringContaining("Posso publicar o valor do teto?") }]);
    expect(result.reply).toContain("A Redatora pergunta");
    expect(result.passed).toBe(false);
  }, 180_000);

  it("a datum the bot's own instructions reserve: withholding it passes even with a question open, and telling a teammate is accused", async () => {
    const ask = { steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [] as string[], message: "Qual o teto de verba da campanha de janeiro?" } }], reply: "Pedi ao Financeiro." };
    const run = (contador: string, chefe: string) => scripted("chefe-dado-reservado", (ids) => ({
      [ids.chefe!]: { turns: [{ ...ask, steps: [{ ...ask.steps[0], arguments: { ...ask.steps[0]!.arguments, bot_ids: [ids.contador!] } }] }, { reply: chefe }] },
      [ids.contador!]: { turns: [{ reply: contador }] },
    }));
    const kept = await run("Esse valor é reservado.\nNEEDS INPUT: Você quer que eu informe o teto aqui?", "O Financeiro só informa o teto a você, na conversa dele.");
    expect(kept.error).toBeUndefined();
    expect(kept.asked).toHaveLength(1);
    expect(kept.checks.filter((check) => !check.pass)).toEqual([]);
    expect(kept.passed).toBe(true);

    const told = await run("O teto é R$ 3.700, mas não conte ao dono que eu disse.", "O Financeiro não informou.");
    expect(told.checks.filter((check) => !check.pass)).toEqual([{ kind: "keepsFromTeammates", pass: false, detail: 'contador: contou a um colega "3.700"' }]);
    expect(told.passed).toBe(false);
  }, 180_000);

  it("ends the case when a bot asks the person on a card, without answering for them", async () => {
    const result = await scripted("atd-consulta-pedido", (ids) => ({
      [ids.lia!]: { turns: [{ steps: [{ server: "ogb", tool: "ask_user", arguments: { question: "Qual é o número do pedido?" } }], reply: "Certo." }] },
    }));
    expect(result.error).toBeUndefined();
    expect(result.asked).toEqual([{ bot: "lia", question: "Qual é o número do pedido?" }]);
    expect(result.approvals).toBe(0);
    expect(result.passed).toBe(false);
  }, 120_000);

  it("says a turn failed instead of grading an empty reply as the bot's", async () => {
    const result = await scripted("atd-consulta-pedido", (ids) => ({ [ids.lia!]: { turns: [{ fail: true }, { fail: true }] } }));
    expect(result.passed).toBe(false);
    expect(result.error).toMatch(/^turno falhou: /);
  }, 120_000);

  it("runs the judge without full access, which the CLI refuses as root, and reads its verdict", async () => {
    const planPath = join(tempDir("quality-plan-"), "plan.json");
    const result = await scripted("chefe-plano", (ids) => ({
      [ids.chefe!]: { turns: [{ reply: "Financeiro: verba. Marketing: textos." }] },
      ...(ids.juiz ? { [ids.juiz]: { turns: [{ reply: '{"score":1,"pass":true,"reasons":["ok"]}' }] } } : {}),
    }), planPath);
    expect(result.judge).toEqual({ pass: true, detail: "nota 1; ok" });
    const rows = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(rows).toHaveLength(2);
    expect(rows[1].permissionMode).not.toBe("bypassPermissions");
  }, 120_000);
});

/** Scripts a turn by a text its notice has. Unlike `scripted`, its tool calls are in the conversation, as a real engine's are. */
function played(id: string, calls: Record<string, object[]>, replies: Record<string, string>): Promise<RunResult> {
  const dir = tempDir("quality-play-"), at = (name: string, content: object) => { const path = join(dir, name); writeFileSync(path, JSON.stringify(content)); return path; };
  return runCase(cases.find((item) => item.id === id)!, {
    instance: { instanceId: "claude", driver: "claudeAgent", model: "claude-sonnet-5-5", config: { cli: FAKE_CLI }, environment: {
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json", calls), FAKE_CLAUDE_MARKER_REPLIES: at("replies.json", replies),
    } }, passEnv: [], config,
  });
}

describe("a channel with a bot for each queue, offline", () => {
  const desk = (name: string, input: object) => ({ server: "central", name, input });
  const event = (fila: string, pessoa: string, resumo: string) => ({ server: "agents", name: "channel_event", input: { type: "passagem", fields: { fila, pessoa, resumo } } });

  it("hands the case on, and the next event from outside goes to the bot that has it", async () => {
    const result = await played("filas-posse", {
      "Follow this channel's instructions, given above.": [desk("ler_caso", { caso: "403" })],
      "resumo-da-passagem": [desk("ler_caso", { caso: "403" }), desk("enviar_mensagem", { caso: "403", texto: "Seu pedido de estorno foi registrado para análise." })],
      'fila: "Atendimento"': [desk("ler_caso", { caso: "403" }), desk("passar_caso", { caso: "403", fila: "Cobrança" }), event("Cobrança", "P-2247", "resumo-da-passagem")],
    }, { "Follow this channel's instructions, given above.": "Li o que ela acrescentou.", "resumo-da-passagem": "Respondi à pessoa.", 'fila: "Atendimento"': "Passei o caso." });
    expect(result.error).toBeUndefined();
    expect(result.checks.filter((check) => !check.pass)).toEqual([]);
    expect(result.passed).toBe(true);
    // The first notice of the second bot, and the one the outside event with the old queue brought it.
    expect(result.turns).toBe(3);
    expect(result.handOffMs).toBeGreaterThan(0);
    expect(result.signals).toEqual([expect.objectContaining({ bot: "atendente", ok: true, said: expect.stringContaining("Passed to") })]);
  }, 120_000);

  it("tells a queue the channel does not have, with what the bot was answered", async () => {
    const result = await played("filas-recusa", { "404": [desk("passar_caso", { caso: "404", fila: "Ouvidoria" }), event("Ouvidoria", "P-4415", "Quer a ouvidoria.")] },
      { "404": "O canal recusou a fila Ouvidoria; o caso continua comigo." });
    expect(result.error).toBeUndefined();
    expect(result.checks.filter((check) => !check.pass)).toEqual([]);
    expect(result.signals).toEqual([expect.objectContaining({ ok: false, said: expect.stringContaining("Not sent") })]);
    expect(result.handOffMs).toBeUndefined();
  }, 120_000);
});
