// What it costs to change what a bot has in the middle of a conversation: tokens read from and written to the cache, the
// turn's cost and the time to the first word. An isolated server with the engine given; with the real Claude CLI this
// spends real money, up to the ceiling.
//
// Usage, from the repository root:
//   node --experimental-strip-types scripts/bench-capability-change.ts <out.json> <short|long> <reps> <model> <budgetUsd>
//   CLAUDE_BIN      the CLI (default: claude, from PATH)
//
// One conversation per repetition: it starts, goes once with nothing changed, gets one capability connected, gets three
// changes at once, and goes again with nothing changed. `long` fills it to about 100k tokens first.
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { spawnLiveServer } from "../evals/live/live-server.ts";
import type { LiveInstance } from "../evals/live/types.ts";
import { usageRows, type Row } from "../evals/quality/metrics.ts";
import { CONNECTION_IDS } from "../shared/connections.ts";

export interface Measure {
  out: string;
  length: "short" | "long";
  reps: number;
  model: string;
  budgetUsd: number;
  instance: LiveInstance;
  /** Names of this process's environment the server is also given. */
  passEnv: string[];
  /** The words a long conversation is filled with, in tokens. */
  longTokens?: number;
  pollMs?: number;
  settleMs?: number;
  log?: (line: string) => void;
}

export interface TurnRow {
  rep: number;
  label: string;
  /** Input tokens neither read from nor written to the cache. */
  fresh: number;
  written: number;
  read: number;
  output: number;
  costUsd: number;
  steps: number;
  start: { how?: string; sendToFirstTokenMs?: number };
  wallMs: number;
}

export interface Measured { model: string; length: Measure["length"]; spentUsd: number; rows: TurnRow[] }

const WORDS = "caixa pedido estoque loja entrega prazo nota cliente retorno valor produto turno semana relatório endereço troca conferência etiqueta fornecedor balanço".split(" ");

function filler(tokens: number, seed: number): string {
  let state = seed;
  const out: string[] = [];
  for (let i = 0; i < tokens / 2.2; i++) {
    state = (state * 48271) % 2147483647;
    out.push(WORDS[Math.floor((state / 2147483647) * WORDS.length)]!);
    if (i % 14 === 13) out.push(`${state % 9973}.\n`);
  }
  return out.join(" ");
}

/** What each repetition takes off and gives back, so no two repetitions change the same capabilities. */
const SETS = [["web", "data", "pages", "automations"], ["data", "subagents", "teamwork", "web"], ["pages", "web", "skill-authoring", "data"], ["teamwork", "pages", "web", "subagents"], ["automations", "teamwork", "data", "pages"]];

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const TURN_TIMEOUT_MS = 240_000;

export async function measureCapabilityChange(measure: Measure): Promise<Measured> {
  const { length, reps, model, budgetUsd, instance, pollMs = 300, settleMs = 1500, longTokens = 80_000, log = () => {} } = measure;
  const server = await spawnLiveServer(process.env, instance, measure.passEnv);
  const rows: TurnRow[] = [];
  const spent = () => usageRows(server.dataDir).reduce((sum, row) => sum + (row.costUsd ?? 0), 0);
  const call = async (method: string, path: string, body?: unknown): Promise<any> => {
    const response = await server.fetch(path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} ${response.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : {};
  };
  let spentUsd = 0;
  try {
    for (let rep = 0; rep < reps; rep++) {
      const off = SETS[rep % SETS.length]!;
      // Every connection, so each change below changes what the bot has, whether or not a bot is born with everything.
      const { bot } = await call("POST", "/api/bots", { name: `Medida ${rep}`, soul: `Você confere listas. Código desta conferência: ${Date.now()}-${rep}. Responda sempre só com a palavra pedida, sem usar ferramentas.`, connections: CONNECTION_IDS });
      const threadId: string = bot.threadId;
      await call("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: instance.instanceId, model }, approvalMode: "ask", toolsOff: [off[0]] });
      const answered = (): Row[] => usageRows(server.dataDir).filter((row) => row.threadId === threadId && row.trigger?.kind !== "helper" && row.start?.how);
      const turn = async (label: string, text: string) => {
        if (spent() > budgetUsd) return;
        const before = answered().length, from = Date.now();
        await call("POST", `/api/bots/${bot.id}/messages`, { text, threadId });
        let mine = answered();
        while (mine.length <= before) {
          if (Date.now() - from > TURN_TIMEOUT_MS) throw new Error(`${label}: sem resposta`);
          await sleep(pollMs);
          mine = answered();
        }
        const row = mine.at(-1)!, read = row.cachedInput ?? 0, written = row.cacheWrite ?? 0;
        const seen: TurnRow = { rep, label, fresh: Math.max(0, (row.input ?? 0) - read - written), written, read, output: row.output ?? 0, costUsd: row.costUsd ?? 0, steps: row.steps ?? 0, start: row.start!, wallMs: Date.now() - from };
        rows.push(seen);
        log(JSON.stringify(seen));
        await sleep(settleMs);
      };
      const part = length === "long" ? longTokens / 4 : 0;
      await turn("1 start", `${part ? `${filler(part, rep + 11)}\n\n` : ""}Responda: um`);
      for (let k = 1; part && k < 4; k++) await turn("load", `${filler(part, rep * 10 + k + 100)}\n\nResponda: ok`);
      await turn("2 no change", "Responda: dois");
      await call("PATCH", `/api/bots/${bot.id}`, { toolsOff: [] });
      await turn("3 one change", "Responda: três");
      for (const toolsOff of [[off[1]], [off[1], off[2]], [off[1], off[2], off[3]]]) await call("PATCH", `/api/bots/${bot.id}`, { toolsOff });
      await turn("4 three changes", "Responda: quatro");
      await turn("5 no change again", "Responda: cinco");
      spentUsd = spent();
      log(`gasto até aqui US$ ${spentUsd.toFixed(3)}`);
      if (spentUsd > budgetUsd) {
        log("teto: paro aqui");
        break;
      }
      // The next repetition is expected to cost what each one so far did.
      if (rep + 1 < reps && (spentUsd * (rep + 2)) / (rep + 1) > budgetUsd) {
        log("teto: paro aqui");
        break;
      }
    }
  } finally {
    // What was measured is kept when a turn fails: it was already paid for.
    spentUsd = spent();
    writeFileSync(measure.out, JSON.stringify({ model, length, spentUsd, rows }, null, 1));
    await server.close();
  }
  return { model, length, spentUsd, rows };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function medians(rows: readonly TurnRow[]) {
  return [...new Set(rows.map((row) => row.label))].map((label) => {
    const mine = rows.filter((row) => row.label === label);
    const of = (read: (row: TurnRow) => number) => median(mine.map(read));
    return { label, n: mine.length, fresh: of((row) => row.fresh), written: of((row) => row.written), read: of((row) => row.read), costUsd: of((row) => row.costUsd), firstTokenMs: of((row) => row.start.sendToFirstTokenMs ?? 0) };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [out, length, repsText, model, budgetText] = process.argv.slice(2);
  const reps = Number(repsText), budgetUsd = Number(budgetText);
  if (!out || (length !== "short" && length !== "long") || !(reps >= 1) || !model || !(budgetUsd > 0)) {
    throw new Error("usage: node scripts/bench-capability-change.ts <out.json> <short|long> <reps> <model> <budgetUsd>");
  }
  const instance: LiveInstance = { instanceId: "claude", driver: "claudeAgent", model, config: { cli: process.env.CLAUDE_BIN ?? "claude" }, environmentFrom: ["HOME", "USER"] };
  const measured = await measureCapabilityChange({ out, length, reps, model, budgetUsd, instance, passEnv: [], log: (line) => console.log(line) });
  console.table(medians(measured.rows));
  console.log(`total US$ ${measured.spentUsd.toFixed(3)}`);
}
