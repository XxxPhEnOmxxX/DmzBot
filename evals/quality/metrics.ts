// What a case cost, read from the run's own data folder: the usage rows and the spans beside them. Fields a version does
// not record yet (sections, start) are left out, so an older version is read the same way.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LogEntry, RunResult, Tokens } from "./types.ts";

export interface Row {
  botId: string;
  threadId?: string;
  model?: string;
  input?: number;
  output?: number;
  cachedInput?: number;
  cacheWrite?: number;
  costUsd?: number | null;
  steps?: number;
  trigger?: { kind?: string };
  start?: { how?: string };
  sections?: Record<string, [number, string]>;
}

function jsonLines<T>(folder: string, pattern: RegExp): T[] {
  let names: string[];
  try { names = readdirSync(folder); } catch { return []; }
  return names.filter((name) => pattern.test(name)).sort().flatMap((name) =>
    readFileSync(join(folder, name), "utf8").split("\n").flatMap((line) => {
      try { return line ? [JSON.parse(line) as T] : []; } catch { return []; }
    }));
}

export const usageRows = (dataDir: string): Row[] => jsonLines<Row>(join(dataDir, "usage"), /^\d{4}-\d{2}\.jsonl$/);

const number = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

export function spentUsd(rows: readonly Row[]): number | null {
  const priced = rows.filter((row) => typeof row.costUsd === "number");
  return priced.length ? priced.reduce((sum, row) => sum + row.costUsd!, 0) : null;
}

/** A turn of a bot: not a job of the helper model, nor the call that writes a session's short state after each turn, which the
 * ledger books under a thread of its own (server/side-jobs.ts). Both still count in what the case cost. */
const isTurn = (row: Row): boolean => row.trigger?.kind !== "helper" && !row.threadId?.startsWith("line-state-");

export function rowMetrics(rows: readonly Row[]): Pick<RunResult, "turns" | "steps" | "tokens" | "costUsd" | "starts" | "sections"> {
  const tokens: Tokens = { fresh: 0, written: 0, read: 0, output: 0 };
  const sections: Record<string, number> = {};
  const starts: string[] = [];
  for (const row of rows) {
    const read = number(row.cachedInput), written = number(row.cacheWrite);
    // The ledger's input already holds what was read from and written to the cache.
    tokens.fresh += Math.max(0, number(row.input) - read - written);
    tokens.written += written;
    tokens.read += read;
    tokens.output += number(row.output);
    if (row.start?.how) starts.push(row.start.how);
    for (const [id, [bytes]] of Object.entries(row.sections ?? {})) sections[id] = Math.max(sections[id] ?? 0, bytes);
  }
  return {
    turns: rows.filter(isTurn).length,
    steps: rows.reduce((sum, row) => sum + number(row.steps), 0),
    tokens,
    costUsd: spentUsd(rows),
    ...(starts.length ? { starts } : {}),
    ...(Object.keys(sections).length ? { sections } : {}),
  };
}

/** `ran`: leaves out the calls that were refused, failed or never ended. */
export function toolNames(dataDir: string, ran = false): string[] {
  const spans = jsonLines<{ id: string; kind: string; name?: string; status?: string; startedAt: number }>(join(dataDir, "usage", "spans"), /^\d{4}-\d{2}-\d{2}\.jsonl$/);
  return [...new Map(spans.map((span) => [span.id, span])).values()]
    .filter((span) => span.kind === "tool" && span.name && (!ran || span.status === "ok"))
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((span) => span.name!);
}

interface Line { role: string; kind?: string; text?: string; from?: { botId?: string } | null; tool?: { name?: string } }

/** A thread's bot lines and tool calls; `keys` maps bot ids to the profile's names, and a line with no author is the thread's. */
export function authored(thread: string, messages: readonly Line[], keys: Record<string, string>): LogEntry[] {
  return messages.flatMap((message): LogEntry[] => {
    if (message.role !== "bot") return [];
    const bot = keys[message.from?.botId ?? ""] ?? thread;
    if (message.kind === "activity") return message.tool?.name ? [{ bot, thread, tool: message.tool.name }] : [];
    const text = (message.kind ?? "text") === "text" ? message.text?.trim() : undefined;
    return text ? [{ bot, thread, text }] : [];
  });
}
