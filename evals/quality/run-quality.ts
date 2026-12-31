// The quality reference's runner. See README.md beside this file.
//   node --experimental-strip-types evals/quality/run-quality.ts run [--only a,b | --only-changed a.json,b.json] [--repeat n]
//     [--budget-usd x] [--server-root checkout] [--capability-profile] [--tools-off a,b] [--everything] [--extra-rules file.md] [--label name] [--out folder]
//   node --experimental-strip-types evals/quality/run-quality.ts compare before.json after.json [--out comparison.md]
// Without DMZ_EVAL_LIVE=1, `run` prints the cost forecast and calls no model.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";

import { CAPABILITY_IDS, type CapabilityId } from "../../shared/capabilities.ts";
import { loadLiveInstance } from "../live/run-live.ts";
import { liveInstanceSchema, type LiveInstance } from "../live/types.ts";
import { compareReports, renderComparison } from "./compare.ts";
import { caseUsd, DEFAULT_MODEL, forecast, loadQualityConfig, modelAllowed } from "./forecast.ts";
import { aggregate, askedLine } from "./report.ts";
import { caseSchema, type CaseDef, type QualityReport, type RunResult } from "./types.ts";
import { runCase } from "./world.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

export function loadCases(): CaseDef[] {
  return z.array(caseSchema).parse(JSON.parse(readFileSync(join(HERE, "cases.json"), "utf8")));
}

interface Deps { runCase?: typeof runCase; log?: (line: string) => void; uid?: number }

const readReport = (path: string): QualityReport => JSON.parse(readFileSync(path, "utf8")) as QualityReport;

function versionOf(root: string): string {
  try {
    return execFileSync("git", ["-C", root, "rev-parse", "--short=10", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "local";
  }
}

export async function runQualityMain(args: string[], env: Record<string, string | undefined>, deps: Deps = {}): Promise<number> {
  const log = deps.log ?? console.log;
  const option = (name: string) => { const at = args.indexOf(name); return at === -1 ? undefined : args[at + 1]; };
  const [command] = args;

  if (command === "compare") {
    const [, before, after] = args;
    if (!before || !after) { log("uso: compare antes.json depois.json [--out arquivo.md]"); return 2; }
    const comparison = compareReports(readReport(before), readReport(after));
    const text = renderComparison(comparison);
    const out = option("--out");
    if (out) writeFileSync(out, text);
    log(text);
    return comparison.regressions.length ? 1 : 0;
  }
  if (command !== "run") { log("uso: run | compare (ver evals/quality/README.md)"); return 2; }

  const config = loadQualityConfig();
  const all = loadCases();
  let wanted = option("--only")?.split(",");
  const pair = option("--only-changed")?.split(",");
  if (pair) wanted = compareReports(readReport(pair[0]!), readReport(pair[1]!)).changed;
  const unknown = wanted?.filter((id) => !all.some((item) => item.id === id)) ?? [];
  if (unknown.length) { log(`casos desconhecidos: ${unknown.join(", ")}`); return 2; }
  const asRoot = env.DMZ_EVAL_LIVE === "1" && (deps.uid ?? process.getuid?.()) === 0;
  const refused = asRoot ? all.filter((item) => item.fullAccess && (!wanted || wanted.includes(item.id))).map((item) => item.id) : [];
  if (refused.length) log(`a CLI do Claude recusa Acesso total como root; rode com outro usuário: ${refused.join(", ")}`);
  if (refused.length && wanted) return 2;
  const selected = all.filter((item) => (wanted ? wanted.includes(item.id) : !item.apart) && !refused.includes(item.id));
  if (!selected.length) { log("nenhum caso mudou: nada a rodar"); return 0; }
  const repeat = Number(option("--repeat") ?? (pair ? 3 : 1));
  const budgetUsd = Number(option("--budget-usd") ?? config.budgetUsd);
  if (!Number.isInteger(repeat) || repeat < 1 || !(budgetUsd > 0)) { log("--repeat e --budget-usd precisam ser positivos"); return 2; }

  const off = option("--tools-off")?.split(",") ?? [];
  const strange = off.filter((id) => !(CAPABILITY_IDS as readonly string[]).includes(id));
  if (strange.length) { log(`capacidades desconhecidas: ${strange.join(", ")}`); return 2; }

  const rulesPath = option("--extra-rules");
  let rules = "";
  try { rules = rulesPath ? readFileSync(rulesPath, "utf8").trim() : ""; } catch { /* reported below */ }
  if (args.includes("--extra-rules") && !rules) { log(`--extra-rules: arquivo vazio ou ilegível: ${rulesPath ?? ""}`); return 2; }

  const live = env.DMZ_EVAL_LIVE === "1";
  let instance: LiveInstance | undefined, bridge: LiveInstance | undefined;
  if (live || env.DMZ_EVAL_LIVE_INSTANCE?.trim() || env.DMZ_EVAL_LIVE_CONFIG?.trim()) {
    try {
      instance = loadLiveInstance(env);
      const override = env.DMZ_EVAL_QUALITY_BRIDGE_INSTANCE?.trim();
      bridge = override ? liveInstanceSchema.parse(JSON.parse(override)) : instance;
    } catch (error) {
      log(error instanceof Error ? error.message : String(error));
      return 2;
    }
    if (![instance, bridge].every((item) => item.driver === "claudeAgent" && modelAllowed(item.model, config))) {
      log(`a referência de qualidade roda só com o motor do Claude e um destes modelos: ${Object.keys(config.pricePerMTok).join(", ")}`);
      return 2;
    }
  }
  const model = instance?.model ?? DEFAULT_MODEL;

  const estimate = forecast(selected, repeat, config, model);
  log(`previsão: ${estimate.cases} rodada(s) de caso, ~${estimate.turns} turno(s), ~US$ ${estimate.usd.toFixed(2)} (teto US$ ${budgetUsd.toFixed(2)})`);
  if (!live || !instance || !bridge) {
    log("nada foi rodado: cada caso usa um modelo real; rode com DMZ_EVAL_LIVE=1 só com autorização");
    return 0;
  }

  const passEnv = (env.DMZ_EVAL_LIVE_PASS_ENV ?? "").split(/[:,]/).map((name) => name.trim()).filter(Boolean);

  const serverRoot = option("--server-root");
  const capabilityProfile = args.includes("--capability-profile") ? { capabilityProfile: true as const } : {};
  const toolsOff = off.length ? { toolsOff: off as CapabilityId[] } : {};
  const extraRules = rules ? { extraRules: rules } : {};
  const everything = args.includes("--everything") ? { everything: true as const } : {};
  const label = option("--label") ?? versionOf(serverRoot ? resolve(serverRoot) : join(HERE, "..", ".."));
  const out = option("--out") ?? join(HERE, "..", "reports", "runs", "quality");
  mkdirSync(out, { recursive: true });
  const file = join(out, `${label}.json`);
  const report: QualityReport = { label, generatedAt: new Date().toISOString(), model: instance.model, cases: [], notRun: [], spentUsd: 0, budgetUsd, ...capabilityProfile, ...toolsOff, ...extraRules, ...everything };
  const save = () => writeFileSync(file, JSON.stringify(report, null, 2) + "\n");

  for (const item of selected) {
    const runs: RunResult[] = [];
    const usd = caseUsd(item, config, item.engine === "bridge" ? bridge.model : model);
    for (let at = 0; at < repeat; at += 1) {
      if (report.spentUsd + usd > budgetUsd) break;
      let result: RunResult;
      try {
        result = await (deps.runCase ?? runCase)(item, {
          instance: item.engine === "bridge" ? bridge : instance, passEnv, config,
          budgetLeftUsd: budgetUsd - report.spentUsd,
          ...capabilityProfile, ...toolsOff, ...extraRules, ...everything,
          ...(serverRoot ? { serverRoot: resolve(serverRoot) } : {}),
        });
      } catch (error) {
        result = {
          passed: false, checks: [], tools: [], steps: 0, turns: 0, tokens: { fresh: 0, written: 0, read: 0, output: 0 },
          latencyMs: 0, costUsd: null, approvals: 0, reply: "", error: error instanceof Error ? error.message : String(error),
        };
      }
      runs.push(result);
      // A run that booked no price still spent: it counts as forecast.
      report.spentUsd += (result.costUsd ?? usd) + (result.judgeCostUsd ?? 0);
      log(`${result.passed ? "passou" : "FALHOU"} ${item.id}: ${result.turns} turno(s), US$ ${(result.costUsd ?? 0).toFixed(3)}${result.error ? `, ${result.error}` : ""}`);
      for (const one of result.asked ?? []) log(`    ${askedLine(one)}`);
      for (const check of result.checks) if (!check.pass) log(`    ${check.kind}: ${check.detail}`);
      if (result.judge && !result.judge.pass) log(`    alerta do juiz: ${result.judge.detail}`);
      if (result.bridged === false) log("    aviso: a ponte find_tool/use_tool não foi usada neste caso");
    }
    // A case cut short by the ceiling is not known to pass.
    if (runs.length === repeat) report.cases.push(aggregate(item.id, runs));
    else report.notRun.push(item.id);
    save();
  }
  log(`gasto: US$ ${report.spentUsd.toFixed(2)}; relatório: ${file}`);
  if (report.notRun.length) log(`o teto parou a rodada; não rodaram: ${report.notRun.join(", ")}`);
  return report.notRun.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runQualityMain(process.argv.slice(2), process.env);
}
