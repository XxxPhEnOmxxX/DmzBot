// Reads a data folder's usage rows and spans and prints totals as JSON. It only reads, and prints counts, sizes and
// identifiers: never a bot's name, a tool's arguments or detail, or any other text from a conversation.
//   node scripts/analyze-usage.mjs <data folder>
// With a filter it details those turns instead: each AI step, what each tool added, each prompt section, and what is left.
//   node scripts/analyze-usage.mjs <data folder> [--turn ID] [--bot ID] [--trigger KIND] [--from YYYY-MM-DD] [--to YYYY-MM-DD]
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
const startOf = (row) => Date.parse(row.startedAt ?? row.at);
const count = (into, key) => { into[key] = (into[key] ?? 0) + 1; };

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

function rowTotals(rows) {
  const turns = { all: rows.length, withSections: 0, input: 0, output: 0, cachedInput: 0, cacheWrite: 0, costUsd: 0 };
  const sections = new Map();
  const starts = new Map();
  const injected = {};
  const efforts = {};
  for (const row of rows) {
    for (const key of ["input", "output", "cachedInput", "cacheWrite", "costUsd"]) turns[key] += number(row[key]);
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

/** Turns by whether they opened their bot's conversation, with what started them. A conversation older than the ledger
 * counts as new at its first row. A side job's row is not a turn, and one with no turn id, from before turns were traced or
 * from a side job on a thread of its own, only says the conversation existed. A changed section is one whose bytes or digest differ
 * from the bot's turn before, in any conversation, or that only one of the two has. */
function conversationTotals(rows) {
  const seen = new Set();
  const lastSections = new Map();
  const conversations = { new: {}, continued: {} };
  const changedSections = { new: { compared: 0, sections: {} }, continued: { compared: 0, sections: {} } };
  for (const row of rows.filter((row) => row.trigger?.kind !== "helper").sort((a, b) => startOf(a) - startOf(b))) {
    const conversation = JSON.stringify([row.botId, row.threadId]);
    const which = seen.has(conversation) ? "continued" : "new";
    seen.add(conversation);
    if (!row.turnId) continue;
    const total = (conversations[which][identifier(row.trigger?.kind)] ??= { turns: 0, input: 0, cachedInput: 0, cacheWrite: 0, withCacheWrite: 0, starts: {} });
    total.turns += 1;
    for (const key of ["input", "cachedInput", "cacheWrite"]) total[key] += number(row[key]);
    if (typeof row.cacheWrite === "number") total.withCacheWrite += 1;
    if (row.start) count(total.starts, identifier(row.start.how ?? "unknown"));
    if (!row.sections) continue;
    const before = lastSections.get(row.botId);
    lastSections.set(row.botId, row.sections);
    if (!before) continue;
    changedSections[which].compared += 1;
    for (const id of new Set([...Object.keys(before), ...Object.keys(row.sections)])) {
      if (String(before[id]) !== String(row.sections[id])) count(changedSections[which].sections, identifier(id));
    }
  }
  return { conversations, changedSections };
}

const turnKey = (one) => `${one.threadId}:${one.turnId}`;

/** Each turn's steps and tool calls, in order; the last line written for an id wins. */
function turnsOf(spans) {
  const turns = new Map();
  for (const span of new Map(spans.map((span) => [span.id, span])).values()) {
    const turn = turns.get(turnKey(span)) ?? { steps: [], tools: [] };
    (span.kind === "step" ? turn.steps : turn.tools).push(span);
    turns.set(turnKey(span), turn);
  }
  for (const turn of turns.values()) for (const list of [turn.steps, turn.tools]) list.sort((a, b) => a.startedAt - b.startedAt);
  return turns;
}

/** What a step was sent. Some engines count its answer in the context, others add several calls into one step's input. */
const promptOf = (step) => (number(step.tokens?.input) > 0 ? Math.min(step.tokens.input, step.contextTokens) : step.contextTokens);

/** What a tool returned is read off the context: what the next AI step holds beyond the step before it and its answer,
 * shared between the calls made in between. It includes whatever else came in there, such as a steered message. */
function addedByTools({ steps, tools }) {
  const added = new Map();
  const sized = steps.filter((step) => step.contextTokens !== undefined);
  for (let at = 1; at < sized.length; at++) {
    const before = sized[at - 1], next = sized[at];
    const calls = tools.filter((tool) => tool.startedAt >= before.startedAt && tool.startedAt < next.startedAt);
    const grown = promptOf(next) - promptOf(before) - number(before.tokens?.output);
    // A smaller context was compacted in between: it says nothing about these calls.
    if (promptOf(next) >= promptOf(before)) for (const call of calls) added.set(call, Math.max(0, grown) / calls.length);
  }
  return added;
}

function toolTotals(turns) {
  const tools = {};
  const loaded = {};
  for (const turn of turns.values()) {
    const results = addedByTools(turn);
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

const usageRows = (dataDir) => jsonLines(join(dataDir, "usage"), /^\d{4}-\d{2}\.jsonl$/).filter((row) => typeof row?.at === "string");
const usageSpans = (dataDir) => jsonLines(join(dataDir, "usage", "spans"), /^\d{4}-\d{2}-\d{2}\.jsonl$/).filter((span) => span?.id);

export function analyzeUsage(dataDir) {
  const rows = usageRows(dataDir);
  const { turns, sections, starts, injected, efforts } = rowTotals(rows);
  const { tools, loaded } = toolTotals(turnsOf(usageSpans(dataDir)));
  return { turns, ...conversationTotals(rows), sections, tools, skills: { injected, loaded }, starts, efforts };
}

const TRIGGERS = ["user", "owner", "routine", "webhook", "channel", "bot", "helper"];
const COSTLIEST = 20;
const NOTES = [
  "Tool and section tokens are estimates: a tool's from how the context grew after it, a section's from its bytes divided by 4.",
  "unexplained is input the records cannot attribute: tool definitions, the conversation's history and message, and the engine's own instructions. It also takes the error of the estimates, so it can be negative.",
  "input covers only the measured turns: those whose engine reported every AI step on its own, with no compaction.",
  "A trigger is what started the turn itself: a teammate's turn that a channel's or a routine's turn asked for counts as bot.",
];
const MODEL = /^[\w.:/@[\]-]{1,80}$/;

/** What started a turn. The ledger books an entry channel's and a webhook's turns as a routine's: the saved run tells
 * them apart, or, once that run was dropped, another run of the same channel or webhook. Only ids are read. */
function triggers(dataDir) {
  let runs = [];
  try { runs = JSON.parse(readFileSync(join(dataDir, "routines.json"), "utf8")).runs ?? []; } catch { /* No routines: none to tell apart. */ }
  const byRun = new Map();
  const bySource = new Map();
  for (const run of runs) {
    const kind = run.batchRef !== undefined ? "channel" : run.webhookId !== undefined ? "webhook" : "routine";
    byRun.set(run.id, kind);
    bySource.set(run.routineId, kind);
  }
  return ({ trigger }) => (trigger?.kind === "routine" ? byRun.get(trigger.runId) ?? bySource.get(trigger.routineId) ?? "routine" : identifier(trigger?.kind));
}

/** The turn's booked rows as one, with its steps and what each tool added. */
function turnDetail(rows, spans, trigger) {
  const row = rows[0];
  const { steps, tools } = spans ?? { steps: [], tools: [] };
  const counted = steps.filter((step) => step.tokens);
  // One sum over several model calls says nothing about each: such a turn has steps without tokens before the sum, or a
  // step whose input is more than its context. Only the last step may have none: the turn ended there.
  const perCall = counted.length > 0 && counted.every((step, at) => step === steps[at] && step.contextTokens !== undefined &&
    step.tokens.input <= step.contextTokens && (at === 0 || promptOf(step) >= promptOf(counted[at - 1]))) && steps.length - counted.length <= 1;
  const sum = (key) => rows.reduce((total, one) => total + number(one[key]), 0);
  return {
    row, trigger, steps, tools, counted, perCall, added: addedByTools({ steps, tools }),
    sections: Object.entries(row.sections ?? {}).map(([id, [bytes]]) => ({ id: identifier(id), bytes: number(bytes), tokens: Math.round(number(bytes) / BYTES_PER_TOKEN) })),
    tokens: Object.fromEntries(["input", "cachedInput", "cacheWrite", "output", "costUsd"].map((key) => [key, sum(key)])),
  };
}

const total = (values) => values.reduce((sum, value) => sum + value, 0);
/** What came in at a step is sent again in each later one. */
const sentAgain = (turn, startedAt) => turn.counted.filter((step) => step.startedAt > startedAt).length;

/** Where a measured turn's input went, over all its steps. */
function inputOf(turn) {
  const input = total(turn.counted.map((step) => step.tokens.input));
  const sections = total(turn.sections.map((section) => section.tokens)) * turn.counted.length;
  const toolResults = Math.round(total([...turn.added].map(([call, tokens]) => tokens * sentAgain(turn, call.startedAt))));
  const ownAnswers = total(turn.counted.map((step) => step.tokens.output * sentAgain(turn, step.startedAt)));
  return { total: input, sections, toolResults, ownAnswers, unexplained: input - sections - toolResults - ownAnswers };
}

function oneTurn(turn) {
  const { row } = turn;
  const sections = total(turn.sections.map((section) => section.tokens));
  const first = turn.perCall ? turn.counted[0].tokens.input : null;
  return {
    turnId: identifier(row.turnId), botId: identifier(row.botId), trigger: turn.trigger,
    model: MODEL.test(row.model) ? row.model : "other", engine: identifier(row.driverKind), startedAt: new Date(startOf(row)).toISOString(), costUsd: turn.tokens.costUsd,
    ...(first === null ? {} : { firstStep: { input: first, sections, unexplained: first - sections } }),
    steps: turn.steps.map((step, at) => {
      const until = turn.steps[at + 1]?.startedAt ?? Infinity;
      return {
        ...(step.tokens ? Object.fromEntries(["input", "cachedInput", "cacheWrite", "output", "reasoning"].filter((key) => typeof step.tokens[key] === "number").map((key) => [key, step.tokens[key]])) : {}),
        ...(step.endedAt === undefined ? {} : { ms: step.endedAt - step.startedAt }),
        tools: turn.tools.filter((call) => (at === 0 || call.startedAt >= step.startedAt) && call.startedAt < until).map((call) => ({
          name: identifier(call.name), status: identifier(call.status),
          ...(turn.added.has(call) ? { addedTokens: Math.round(turn.added.get(call)) } : {}),
        })),
      };
    }),
  };
}

/** The turns `filter` selects, days in UTC: where their tokens went, and one turn step by step when it names one.
 * @param {string} dataDir
 * @param {{ turn?: string, bot?: string, trigger?: string, from?: string, to?: string }} filter */
export function detailUsage(dataDir, filter) {
  const triggerOf = triggers(dataDir);
  const booked = new Map();
  for (const row of usageRows(dataDir)) {
    // A side job's row has no turn of its own.
    if (!row.turnId || (filter.turn && row.turnId !== filter.turn) || (filter.bot && row.botId !== filter.bot)) continue;
    const day = new Date(startOf(row)).toISOString().slice(0, 10);
    if ((filter.from && day < filter.from) || (filter.to && day > filter.to) || (filter.trigger && triggerOf(row) !== filter.trigger)) continue;
    booked.set(turnKey(row), [...(booked.get(turnKey(row)) ?? []), row]);
  }
  const spans = turnsOf(usageSpans(dataDir).filter((span) => booked.has(turnKey(span))));
  const turns = [...booked].map(([key, rows]) => turnDetail(rows, spans.get(key), triggerOf(rows[0])));
  const measured = turns.filter((turn) => turn.perCall);

  const tools = {};
  const sections = {};
  for (const turn of turns) {
    for (const call of turn.tools) {
      const tool = (tools[identifier(call.name)] ??= { calls: 0, errors: 0, measured: 0, addedTokens: 0 });
      tool.calls += 1;
      if (call.status === "error") tool.errors += 1;
      if (turn.added.has(call)) { tool.measured += 1; tool.addedTokens += turn.added.get(call); }
    }
    for (const { id, bytes, tokens } of turn.sections) {
      const section = (sections[id] ??= { turns: 0, meanBytes: 0, estimatedTokens: 0, inputTokens: 0 });
      section.turns += 1;
      section.meanBytes += bytes;
      if (turn.perCall) section.inputTokens += tokens * turn.counted.length;
    }
  }
  for (const tool of Object.values(tools)) tool.addedTokens = Math.round(tool.addedTokens);
  for (const section of Object.values(sections)) {
    section.meanBytes = Math.round(section.meanBytes / section.turns);
    section.estimatedTokens = Math.round(section.meanBytes / BYTES_PER_TOKEN);
  }
  const ranked = (of, key) => Object.fromEntries(Object.entries(of).sort(([, a], [, b]) => b[key] - a[key]));
  const inputs = measured.map(inputOf);
  const add = (all) => Object.fromEntries(Object.keys(all[0]).map((key) => [key, total(all.map((one) => one[key]))]));

  return {
    turns: { matched: turns.length, withSteps: turns.filter((turn) => turn.steps.length).length, measured: measured.length },
    tokens: Object.fromEntries(["input", "cachedInput", "cacheWrite", "output", "costUsd"].map((key) => [key, total(turns.map((turn) => turn.tokens[key]))])),
    input: inputs.length ? add(inputs) : null,
    tools: ranked(tools, "addedTokens"),
    sections: ranked(sections, "meanBytes"),
    ...(filter.turn && turns.length ? { turn: oneTurn(turns[0]) } : {
      costliest: [...turns].sort((a, b) => b.tokens.costUsd - a.tokens.costUsd || b.tokens.input - a.tokens.input).slice(0, COSTLIEST).map(({ row, trigger, tokens }) => ({
        turnId: identifier(row.turnId), botId: identifier(row.botId), trigger, input: tokens.input, output: tokens.output, costUsd: tokens.costUsd,
      })),
    }),
    notes: NOTES,
  };
}

const USAGE = `usage: node scripts/analyze-usage.mjs <data folder> [--turn ID] [--bot ID] [--trigger ${TRIGGERS.join("|")}] [--from YYYY-MM-DD] [--to YYYY-MM-DD]`;

/** @param {string[]} args */
export function parseArguments(args) {
  const filter = {};
  const folders = [];
  for (let at = 0; at < args.length; at++) {
    const option = /^--(turn|bot|trigger|from|to)$/.exec(args[at])?.[1];
    if (!option) { folders.push(args[at]); continue; }
    const value = args[++at];
    if (!value || value.startsWith("--")) throw new Error(`--${option} needs a value`);
    if (option === "trigger" && !TRIGGERS.includes(value)) throw new Error(`--trigger is one of ${TRIGGERS.join(", ")}`);
    if ((option === "from" || option === "to") && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(`${value}T00:00:00Z`).getUTCDate() !== Number(value.slice(8)))) throw new Error(`--${option} is a day, YYYY-MM-DD`);
    filter[option] = value;
  }
  if (folders.length !== 1 || folders[0].startsWith("--")) throw new Error(USAGE);
  if (filter.from && filter.to && filter.from > filter.to) throw new Error("--from is after --to");
  return { dataDir: folders[0], filter: Object.keys(filter).length ? filter : null };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { dataDir, filter } = parseArguments(process.argv.slice(2));
    const report = filter ? detailUsage(dataDir, filter) : analyzeUsage(dataDir);
    if (filter && !report.turns.matched) throw new Error("no turn matches");
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
