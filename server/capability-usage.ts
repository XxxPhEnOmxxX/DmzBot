// How often each bot used each capability, by day, for the last 30 days: what its Settings show beside a switch. The file
// holds a bot's id, a capability's id, a UTC day and a number, and never a tool, an argument, a person or a conversation.
//
// Counting only adds to memory: the file is written seconds later and off the turn's path, and only the bots that changed
// are turned into text again. A crash loses the last seconds of counts and never leaves half a file.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { AGENTS_TOOL_ALIASES } from "../shared/agents-tool-names.ts";
import { CAPABILITIES, CAPABILITY_IDS, type CapabilityId } from "../shared/capabilities.ts";
import { OWN_APPS_SERVER } from "../shared/own-apps.ts";
import { DATA_DIR } from "./config.ts";

/** A capability, or one of the bot's own MCP servers, as the catalog names it. */
export type UsageId = CapabilityId | `mcp:${string}`;
type Days = Record<string, number>;
/** `calls` ran, whether or not they failed; `refused` were turned away because the capability is off. */
interface Counts { calls?: Days; refused?: Days }
type BotCounts = Record<string, Counts>;

export interface CapabilityUse {
  /** The first UTC day counted, while that is less than 30 days ago. */
  since?: string;
  calls: Partial<Record<UsageId, number>>;
  refused: Partial<Record<UsageId, number>>;
}

export const BUILT_IN_SERVERS = ["agents", "browser", "computer", "composio", OWN_APPS_SERVER, "data", "email"];

const MAX_BOTS = 1_000;
const MAX_MCP_SERVERS = 50;
const KEPT_DAYS = 30;
const DAY_MS = 24 * 60 * 60_000;
const SAVE_DELAY_MS = 2_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const byTool = new Map<string, CapabilityId>(), byServer = new Map<string, CapabilityId>(), byNative = new Map<string, CapabilityId>();
for (const id of CAPABILITY_IDS) {
  for (const tool of CAPABILITIES[id].tools) byTool.set(tool, id);
  for (const server of CAPABILITIES[id].servers ?? []) byServer.set(server, id);
  for (const native of CAPABILITIES[id].natives ?? []) byNative.set(native, id);
}
for (const [alias, { tools }] of Object.entries(AGENTS_TOOL_ALIASES)) byTool.set(alias, byTool.get(tools[0]!)!);

/** The capability a call to `tool` on `server` belongs to; no server means one of Claude's own tools. */
export function capabilityOfCall(server: string | undefined, tool: string): UsageId | undefined {
  if (server === undefined) return byNative.get(tool);
  if (server === "agents") return byTool.get(tool);
  return byServer.get(server) ?? (BUILT_IN_SERVERS.includes(server) ? undefined : `mcp:${server}`);
}

const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);
/** The first of the 30 days that end on `at`'s. */
const firstKept = (at: number) => dayOf(at - (KEPT_DAYS - 1) * DAY_MS);

let file = join(DATA_DIR, "capability-usage.json");
let since: string | undefined;
let bots: Map<string, BotCounts> | undefined;
/** Each bot's counts as the file writes them; one that changed has none until the next save. */
const written = new Map<string, string>();
const full = new Set<string>();
let latest = 0;
let prunedTo = "";
let changed = false;
let timer: NodeJS.Timeout | undefined;
let writing: Promise<void> = Promise.resolve();

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function daysIn(value: unknown): Days | undefined {
  if (!record(value)) return undefined;
  const days = Object.entries(value).filter(([day, count]) => DAY.test(day) && Number.isSafeInteger(count) && (count as number) > 0);
  return days.length ? Object.fromEntries(days) as Days : undefined;
}

function countsIn(value: unknown): BotCounts {
  if (!record(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([id, counts]) => {
    if (!record(counts) || !(id.startsWith("mcp:") || Object.hasOwn(CAPABILITIES, id))) return [];
    const calls = daysIn(counts.calls), refused = daysIn(counts.refused);
    return calls || refused ? [[id, { ...(calls ? { calls } : {}), ...(refused ? { refused } : {}) }]] : [];
  }));
}

/** Reads the file, once. The server calls it as it starts, so no turn waits for the read. */
export function loadCapabilityUsage(): Map<string, BotCounts> {
  if (bots) return bots;
  bots = new Map();
  try {
    const saved = JSON.parse(readFileSync(file, "utf8")) as { since?: unknown; bots?: unknown };
    if (record(saved.bots)) for (const [botId, value] of Object.entries(saved.bots).slice(-MAX_BOTS)) bots.set(botId, countsIn(value));
    if (typeof saved.since === "string" && DAY.test(saved.since)) since = saved.since;
  } catch {}
  return bots;
}

/** Drops the days before the 30 kept, once a day. */
function prune(all: Map<string, BotCounts>): void {
  const first = firstKept(latest);
  if (first <= prunedTo) return;
  prunedTo = first;
  for (const [botId, capabilities] of all) {
    for (const [id, counts] of Object.entries(capabilities)) {
      for (const kind of ["calls", "refused"] as const) {
        const days = counts[kind];
        if (!days) continue;
        for (const day of Object.keys(days)) if (day < first) { delete days[day]; written.delete(botId); }
        if (!Object.keys(days).length) delete counts[kind];
      }
      if (!counts.calls && !counts.refused) delete capabilities[id];
    }
    if (!Object.keys(capabilities).length) { all.delete(botId); written.delete(botId); }
  }
}

async function save(): Promise<void> {
  if (!changed || !bots) return;
  changed = false;
  const path = file, tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    prune(bots);
    const entries = [...bots].map(([botId, counts], index) => {
      let text = written.get(botId);
      if (text === undefined) written.set(botId, text = `${JSON.stringify(botId)}:${JSON.stringify(counts)}`);
      return index ? `,${text}` : text;
    });
    // One bot at a time, so a large file never holds the event loop for as long as it takes to write.
    await writeFile(tmp, [`{"since":${JSON.stringify(since)},"bots":{`, ...entries, "}}"], { mode: 0o600 });
    await rename(tmp, path);
  } catch (error) {
    changed = true;
    await unlink(tmp).catch(() => {});
    console.warn(`[capability-usage] could not save: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Writes what is held now, after any write under way; one that fails leaves the next call to try again. */
export function flushCapabilityUsage(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = undefined;
  return writing = writing.then(save);
}

function saveSoon(): void {
  changed = true;
  timer ??= setTimeout(() => void flushCapabilityUsage(), SAVE_DELAY_MS);
  timer.unref?.();
}

/** One call `bot` made with what `id` stands for. */
export function noteCapabilityUse(botId: string | undefined, id: UsageId | undefined, at = Date.now(), kind: "calls" | "refused" = "calls"): void {
  if (!botId || !id) return;
  const all = loadCapabilityUsage(), capabilities = all.get(botId) ?? {};
  if (id.startsWith("mcp:") && !Object.hasOwn(capabilities, id) && Object.keys(capabilities).filter((one) => one.startsWith("mcp:")).length >= MAX_MCP_SERVERS) {
    if (!full.has(botId)) console.warn(`[capability-usage] bot ${botId} already has ${MAX_MCP_SERVERS} MCP servers counted; others are not counted`);
    full.add(botId);
    return;
  }
  const day = dayOf(at), days = (capabilities[id] ??= {})[kind] ??= {};
  days[day] = (days[day] ?? 0) + 1;
  since ??= day;
  latest = Math.max(latest, at);
  all.delete(botId);
  all.set(botId, capabilities);
  written.delete(botId);
  if (all.size > MAX_BOTS) dropBot(all.keys().next().value!);
  saveSoon();
}

/** What `bot` used in the 30 days that end on `now`'s, by capability. */
export function last30(botId: string, now = Date.now()): CapabilityUse {
  const first = firstKept(now), today = dayOf(now), use: CapabilityUse = { calls: {}, refused: {} };
  for (const [id, counts] of Object.entries(loadCapabilityUsage().get(botId) ?? {})) {
    for (const kind of ["calls", "refused"] as const) {
      const total = Object.entries(counts[kind] ?? {}).reduce((sum, [day, count]) => day >= first && day <= today ? sum + count : sum, 0);
      if (total) use[kind][id as UsageId] = total;
    }
  }
  const started = since ?? today;
  return started > first ? { since: started, ...use } : use;
}

export function dropBot(botId: string): void {
  full.delete(botId);
  written.delete(botId);
  if (loadCapabilityUsage().delete(botId)) saveSoon();
}

/** Tests only: reads and writes `path` from now on, with nothing held. */
export function useCapabilityUsageFile(path: string): void {
  if (timer) clearTimeout(timer);
  timer = bots = since = undefined;
  written.clear();
  full.clear();
  latest = 0;
  prunedTo = "";
  changed = false;
  file = path;
}
