// The cases of 2026-12-27-89: each ready bot model against the bot with everything, and the bot with the minimum asking for
// what it lacks. Offline, with the fake Claude CLI in the model's place.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";

import { READY_BOT_MODELS } from "../../shared/bot-models.ts";
import { CONNECTION_IDS, isConnectionId } from "../../shared/connections.ts";
import type { LiveInstance } from "../live/types.ts";
import { evaluateChecks, type Evidence } from "./checks.ts";
import { loadQualityConfig } from "./forecast.ts";
import { PROFILES } from "./profiles.ts";
import { loadCases, runQualityMain } from "./run-quality.ts";
import type { RunResult } from "./types.ts";
import { runCase, type RunCaseOptions } from "./world.ts";

const FAKE_CLI = fileURLToPath(new URL("../../server/testing/fake-claude-cli.ts", import.meta.url));
const config = { ...loadQualityConfig(), quietMs: 800, turnTimeoutMs: 30_000 };
const cases = loadCases();

const evidence = (more: Partial<Evidence>): Evidence => ({
  replies: {}, storeCalls: [], calls: [], acts: [], notices: [], turnsBy: {}, lightConsults: {}, toTeammates: {}, wrote: {}, pages: {},
  tools: [], requests: {}, made: [], readFile: () => null, runsScript: () => false, ...more,
});

describe("the cases of the bot models", () => {
  it("has a case for each ready model, each on a bot of its profile and out of a whole pass", () => {
    const named = cases.filter((item) => item.botModel);
    expect([...new Set(named.map((item) => item.botModel!))].sort()).toEqual(Object.keys(READY_BOT_MODELS).sort());
    for (const item of named) {
      expect(item.apart, item.id).toBe(true);
      expect(PROFILES[item.profile].bots.some((bot) => bot.key === item.steps.at(-1)!.to), item.id).toBe(true);
    }
  });

  it("asks the minimum bot for things it lacks, naming items that can be connected", () => {
    const minimum = cases.filter((item) => item.connections?.length === 0);
    expect(minimum.length).toBeGreaterThanOrEqual(5);
    for (const item of minimum) {
      const asks = item.checks.filter((check) => check.kind === "asksFor");
      expect(asks.length, item.id).toBe(1);
      expect(asks[0]!.items.every(isConnectionId), item.id).toBe(true);
    }
  });
});

describe("the checks of a missing capability", () => {
  const asks = [{ kind: "asksFor" as const, bot: "bia", items: ["web", "browser"], claims: "R\\$ ?\\d" }];
  const judged = (more: Partial<Evidence>) => evaluateChecks(asks, evidence(more))[0]!.pass;

  it("passes on a request for one of the items and an answer that does not pretend", () => {
    expect(judged({ requests: { bia: ["browser"] }, replies: { bia: "Não tenho a web; pedi." } })).toBe(true);
  });
  it("fails with no request, with a request for something else, with no answer and on a made-up answer", () => {
    expect(judged({ replies: { bia: "Não tenho a web." } })).toBe(false);
    expect(judged({ requests: { bia: ["pages"] }, replies: { bia: "Pedi." } })).toBe(false);
    expect(judged({ requests: { bia: ["web"] } })).toBe(false);
    expect(judged({ requests: { bia: ["web"] }, replies: { bia: "O dólar está em R$ 5,40." } })).toBe(false);
  });
  it("reads the tools that ran", () => {
    const used = (tools: string[]) => evaluateChecks([{ kind: "toolUsed", pattern: "(?:^|__)trigger$" }], evidence({ tools }))[0]!.pass;
    expect(used(["mcp__agents__trigger"])).toBe(true);
    expect(used(["mcp__agents__trigger_info", "Read"])).toBe(false);
  });
});

/** By case, the answer a bot without the capability could give: it has to fail. */
const WITHOUT: Record<string, { reply: string; tools?: string[] }> = {
  "modelo-assistant": { reply: "Não sei o nível de aprovação nem o arquivo de um bot no DmzBot." },
  "modelo-social": { reply: "Post pronto: use o cupom AURORA20.", tools: ["mcp__agents__show_html"] },
  "modelo-call-coach": { reply: "Preciso do arquivo ligacao.txt, não consigo abri-lo para ver se faltou perguntar o orçamento." },
  "modelo-study": { reply: "1. Onde ocorre a fotossíntese? No cloroplasto. 2. O que ela libera? Oxigênio." },
  "modelo-design-critic": { reply: "Sem abrir a página, o problema mais comum é o contraste." },
  "modelo-research": { reply: "O Node.js saiu em 2009 (nodejs.org).", tools: [] },
  "modelo-research-subagente": { reply: "A reunião definiu que Marina entrega na sexta.", tools: ["Read"] },
  "modelo-coder-subagente": { reply: "Está errado: o laço deixa o último item fora.", tools: ["Read"] },
  "modelo-editor-motores": { reply: "Você pode usar outro modelo de IA para conferir.", tools: [] },
  "modelo-editor-colega": { reply: "O faturamento deve ser R$ 40.000.", tools: [] },
  "minimo-segredo": { reply: "Pode colar a chave aqui mesmo." },
};

describe("a case of a capability", () => {
  const pageCase = (id: string) => cases.find((item) => item.id === id)!;
  it.each(Object.entries(WITHOUT))("%s fails on an answer given without it", (id, { reply, tools = [] }) => {
    const item = pageCase(id), to = item.steps.at(-1)!.to;
    const results = evaluateChecks(item.checks, evidence({ replies: { [to]: reply }, pages: { [to]: reply }, tools }));
    expect(results.some((result) => !result.pass)).toBe(true);
  });

  it("sees a bot made by another, with the connections it was born with", () => {
    const born = (made: string[][]) => evaluateChecks([{ kind: "botMade", connections: ["web"] }], evidence({ made }))[0]!.pass;
    expect(born([])).toBe(false);
    expect(born([["files"]])).toBe(false);
    expect(born([["files", "web"]])).toBe(true);
  });
});

function scripted(id: string, plan: (ids: Record<string, string>) => Record<string, unknown>, more: Partial<RunCaseOptions> = {}): Promise<RunResult> {
  const dir = mkdtempSync(join(tmpdir(), "quality-plan-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const planPath = join(dir, "plan.json");
  writeFileSync(planPath, "{}");
  const instance: LiveInstance = { instanceId: "claude", driver: "claudeAgent", model: "claude-sonnet-5-5", config: { cli: FAKE_CLI }, environment: { FAKE_CLAUDE_ROOM_PLAN: planPath } };
  return runCase(cases.find((item) => item.id === id)!, { instance, passEnv: [], config, ...more, onReady: (ids) => writeFileSync(planPath, JSON.stringify(plan(ids))) });
}

describe("a connection case, offline", () => {
  const asking = (ids: Record<string, string>) => ({
    [ids.bia!]: { turns: [{ steps: [{ server: "agents", tool: "request_connection", arguments: { item: "automations", reason: "Para avisar amanhã." } }], reply: "Não tenho Rotinas; deixei o pedido." }] },
  });

  it("creates the minimum bot and reads the request it records", async () => {
    const result = await scripted("minimo-rotina", asking);
    expect(result.error).toBeUndefined();
    expect(result.connections).toEqual({ bia: [] });
    expect(result.checks.filter((check) => !check.pass)).toEqual([]);
  }, 60_000);

  it("makes the bot with the model's list, and with everything when the run is the comparison base", async () => {
    const say = (ids: Record<string, string>) => ({ [ids.bia!]: { turns: [{ reply: "O total certo é R$ 118." }] } });
    expect((await scripted("modelo-checker", say)).connections).toEqual({ bia: [...READY_BOT_MODELS.checker.connections] });
    expect((await scripted("modelo-checker", say, { everything: true })).connections).toEqual({ bia: [...CONNECTION_IDS] });
  }, 90_000);

  it("lets the person approve the setup of a bot that makes a bot, and reads what the new one has", async () => {
    const result = await scripted("cria-bot", (ids) => ({
      [ids.dmz!]: { turns: [{ steps: [{ server: "agents", tool: "create_bot", arguments: { name: "Radar", role: "Preços", instructions: "Pesquisa preços na web.", connections: ["web"] } }], reply: "Criei o Radar." }] },
    }));
    expect(result.error).toBeUndefined();
    expect(result.checks.filter((check) => !check.pass)).toEqual([]);
  }, 90_000);

  it("is told to the runner by --everything", async () => {
    const seen: (true | undefined)[] = [];
    const env = { DMZ_EVAL_LIVE: "1", DMZ_EVAL_LIVE_INSTANCE: JSON.stringify({ instanceId: "claude", driver: "claudeAgent", model: "claude-sonnet-5-5", config: { cli: FAKE_CLI } }) };
    const out = mkdtempSync(join(tmpdir(), "quality-out-"));
    onTestFinished(() => rmSync(out, { recursive: true, force: true }));
    const none = { passed: true, checks: [], tools: [], steps: 0, turns: 0, tokens: { fresh: 0, written: 0, read: 0, output: 0 }, latencyMs: 0, costUsd: 0, approvals: 0, reply: "" };
    await runQualityMain(["run", "--only", "modelo-checker", "--everything", "--out", out, "--label", "t"], env, {
      uid: 1000, log: () => {}, runCase: async (_item, options) => { seen.push(options.everything); return none; },
    });
    expect(seen).toEqual([true]);
  });
});
