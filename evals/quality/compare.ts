import { askedLine, median } from "./report.ts";
import type { CaseResult, QualityReport } from "./types.ts";

export interface ComparedCase {
  id: string;
  before?: CaseResult;
  after?: CaseResult;
  verdict: "regrediu" | "melhorou" | "mudou" | "igual" | "novo";
}

export interface Comparison {
  before: string;
  after: string;
  cases: ComparedCase[];
  regressions: string[];
  improvements: string[];
  /** Worth reading side by side and repeating: a verdict, the tools, the turns or the judge changed. */
  changed: string[];
}

/** What a case did, without what varies from one run of the same version to the next: wording, tokens, time. */
const behavior = (result: CaseResult) => JSON.stringify(result.runs.map((run) => [run.passed, run.tools, run.turns, run.judge?.pass ?? null]).sort());

export function compareReports(before: QualityReport, after: QualityReport): Comparison {
  const byId = (report: QualityReport) => new Map(report.cases.map((item) => [item.id, item]));
  const old = byId(before), now = byId(after);
  const cases = [...new Set([...old.keys(), ...now.keys()])].map((id): ComparedCase => {
    const a = old.get(id), b = now.get(id);
    // A case that passed and is missing now is not known to pass: it counts against the new version.
    const verdict = !a ? "novo" : (b?.passRate ?? 0) < a.passRate ? "regrediu" : !b ? "mudou" : b.passRate > a.passRate ? "melhorou"
      : behavior(a) === behavior(b) ? "igual" : "mudou";
    return { id, before: a, after: b, verdict };
  });
  const ids = (keep: (item: ComparedCase) => boolean) => cases.filter(keep).map((item) => item.id);
  return {
    before: before.label,
    after: after.label,
    cases,
    regressions: ids((item) => item.verdict === "regrediu"),
    improvements: ids((item) => item.verdict === "melhorou"),
    changed: ids((item) => item.verdict !== "igual"),
  };
}

const ORDER = ["regrediu", "melhorou", "mudou", "novo", "igual"] as const;

function cell(result: CaseResult | undefined): string {
  if (!result) return "não rodou";
  const { turns, steps, tokens, latencyMs, costUsd } = result.median;
  return `${result.passed ? "passou" : "falhou"} ${Math.round(result.passRate * 100)}%, ${turns} turno(s), ${steps} passo(s), ${median(result.runs.map((run) => run.tools.length))} ferramenta(s), `
    + `tokens ${tokens.fresh}/${tokens.written}/${tokens.read}/${tokens.output}, ${(latencyMs / 1000).toFixed(1)}s, US$ ${costUsd.toFixed(3)}`;
}

function side(result: CaseResult | undefined): string[] {
  if (!result) return ["não rodou"];
  return result.runs.flatMap((run, at) => [
    `Rodada ${at + 1}: ${run.passed ? "passou" : "falhou"}; ferramentas: ${run.tools.join(", ") || "nenhuma"}`,
    ...(run.error ? [`Erro: ${run.error}`] : []),
    ...(run.asked ?? []).map(askedLine),
    ...run.checks.filter((check) => !check.pass).map((check) => `Falhou ${check.kind}: ${check.detail}`),
    ...(run.judge ? [`Juiz (só alerta): ${run.judge.pass ? "ok" : "ALERTA"}, ${run.judge.detail}`] : []),
    "", ...run.reply.split("\n").map((line) => `> ${line}`), "",
  ]);
}

export function renderComparison(comparison: Comparison): string {
  const sorted = [...comparison.cases].sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict));
  const lines = [
    `# ${comparison.before} x ${comparison.after}`,
    "",
    `Regrediram: ${comparison.regressions.length}. Melhoraram: ${comparison.improvements.length}. Mudaram: ${comparison.changed.length} de ${comparison.cases.length}.`,
    "Tokens: novos/escritos no cache/lidos do cache/saída.",
    "",
    `| veredito | caso | ${comparison.before} | ${comparison.after} |`,
    "| --- | --- | --- | --- |",
    ...sorted.map((item) => `| ${item.verdict === "regrediu" ? "REGREDIU" : item.verdict} | ${item.id} | ${cell(item.before)} | ${cell(item.after)} |`),
  ];
  for (const item of sorted.filter((entry) => entry.verdict !== "igual")) {
    lines.push("", `## ${item.id}`, "", `### ${comparison.before}`, "", ...side(item.before), "", `### ${comparison.after}`, "", ...side(item.after));
  }
  if (comparison.changed.length) lines.push("", `Para repetir só o que mudou, nas duas versões: \`run --only ${comparison.changed.join(",")} --repeat 3\``);
  return lines.join("\n") + "\n";
}
