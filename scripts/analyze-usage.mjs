// Reads a data folder's usage rows and spans and prints totals as JSON. It only reads, and prints counts, sizes and
// identifiers: never a bot's name, a tool's arguments or detail, or any other text from a conversation.
//   node scripts/analyze-usage.mjs <data folder>
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Codex and ACP agents name a shell step after its command line, so only an identifier is printed. */
const IDENTIFIER = /^[\w.:-]{1,80}$/;
const SKILL_TOOL = /(?:^|__)(?:skill_read|Skill)$/;
/** The usual estimate for turning a token count into bytes of text. */
const BYTES_PER_TOKEN = 4;

function jsonLines(folder, pattern) {
  let names;
  try { names = readdirSync(folder); } catch { return []; }
  return names.filter((name) => pattern.test(name)).sort().flatMap((name) =>
    readFileSync(join(folder, name), "utf8").split("\n").flatMap((line) => {
      try { return line ? [JSON.parse(line)] : []; } catch { return []; }
    }));
}

const number = (value) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const identifier = (value) => (typeof value === "string" && IDENTIFIER.test(value) ? value : "other");
const count = (into, key) => { into[key] = (into[key] ?? 0) + 1; };

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

function rowTotals(rows) {
  const turns = { all: rows.length, withSections: 0, input: 0, output: 0, cachedInput: 0, costUsd: 0 };
  const sections = new Map();
  const starts = new Map();
  const injected = {};
  const efforts = {};
  for (const row of rows) {
    for (const key of ["input", "output", "cachedInput", "costUsd"]) turns[key] += number(row[key]);
    if (row.sections) turns.withSections += 1;
    for (const [id, [bytes, digest]] of Object.entries(row.sections ?? {})) {
      const section = sections.get(identifier(id)) ?? { turns: 0, bytes: 0, digests: new Set() };
      section.turns += 1;
      section.bytes += number(bytes);
      section.digests.add(digest);
      sections.set(identifier(id), section);
    }
    for (const skill of row.skills ?? []) count(injected, identifier(skill));
    if (row.effort) count(efforts, identifier(row.effort));
    if (row.start) {
      const how = identifier(row.start.how ?? "unknown");
      const start = starts.get(how) ?? { turns: 0, firstTokenMs: [], sendToFirstTokenMs: [] };
      start.turns += 1;
      for (const key of ["firstTokenMs", "sendToFirstTokenMs"]) if (typeof row.start[key] === "number") start[key].push(row.start[key]);
      starts.set(how, start);
    }
  }
  return {
    turns,
    sections: Object.fromEntries([...sections].map(([id, s]) => [id, { turns: s.turns, meanBytes: Math.round(s.bytes / s.turns), versions: s.digests.size }])),
    starts: Object.fromEntries([...starts].map(([how, s]) => [how, {
      turns: s.turns,
      ...(s.firstTokenMs.length ? { medianFirstTokenMs: median(s.firstTokenMs) } : {}),
      ...(s.sendToFirstTokenMs.length ? { medianSendToFirstTokenMs: median(s.sendToFirstTokenMs) } : {}),
    }])),
    injected,
    efforts,
  };
}

/** What a tool returned is read off the context: what the next AI step holds beyond the step before it and its answer,
 * shared between the calls made in between. It includes whatever else came in there, such as a steered message. */
function toolTotals(spans) {
  const turns = new Map();
  for (const span of new Map(spans.map((span) => [span.id, span])).values()) {
    const key = `${span.threadId}:${span.turnId}`;
    const turn = turns.get(key) ?? { steps: [], tools: [] };
    (span.kind === "step" ? turn.steps : turn.tools).push(span);
    turns.set(key, turn);
  }
  const tools = {};
  const loaded = {};
  for (const turn of turns.values()) {
    const results = new Map();
    const steps = turn.steps.filter((step) => step.contextTokens !== undefined).sort((a, b) => a.startedAt - b.startedAt);
    for (let at = 1; at < steps.length; at++) {
      const before = steps[at - 1], next = steps[at];
      const calls = turn.tools.filter((tool) => tool.startedAt >= before.startedAt && tool.startedAt < next.startedAt);
      const added = next.contextTokens - before.contextTokens - number(before.tokens?.output);
      // A smaller context was compacted in between: it says nothing about these calls.
      if (next.contextTokens >= before.contextTokens) for (const call of calls) results.set(call, Math.max(0, added) / calls.length);
    }
    for (const call of turn.tools) {
      const tool = (tools[identifier(call.name)] ??= { calls: 0, errors: 0, measured: 0, resultTokens: 0, resultBytes: 0 });
      tool.calls += 1;
      if (call.status === "error") tool.errors += 1;
      const tokens = results.get(call);
      if (tokens !== undefined) {
        tool.measured += 1;
        tool.resultTokens += Math.round(tokens);
        tool.resultBytes += Math.round(tokens) * BYTES_PER_TOKEN;
      }
      if (SKILL_TOOL.test(call.name) && call.detail) count(loaded, identifier(call.detail));
    }
  }
  return { tools, loaded };
}

export function analyzeUsage(dataDir) {
  const usage = join(dataDir, "usage");
  const rows = jsonLines(usage, /^\d{4}-\d{2}\.jsonl$/).filter((row) => typeof row?.at === "string");
  const { turns, sections, starts, injected, efforts } = rowTotals(rows);
  const { tools, loaded } = toolTotals(jsonLines(join(usage, "spans"), /^\d{4}-\d{2}-\d{2}\.jsonl$/).filter((span) => span?.id));
  return { turns, sections, tools, skills: { injected, loaded }, starts, efforts };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dataDir = process.argv[2];
  if (!dataDir) {
    console.error("usage: node scripts/analyze-usage.mjs <data folder>");
    process.exit(1);
  }
  console.log(JSON.stringify(analyzeUsage(dataDir), null, 2));
}
