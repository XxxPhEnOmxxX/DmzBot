// The destinations the agents reached in Livre (spec 2026-12-13-05, "Dados"): an NDJSON file per month, 0600, in its own
// folder, kept 90 days and outside the Audit log's hash chain. A line holds the host, the port, the bot and who asked,
// never a path or a query.
import { appendFileSync, chmodSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";

import type { DestinationEntry } from "./policy.ts";

export const DESTINATIONS_RETENTION_DAYS = 90;
/** How long what was read for a listing stays in memory without another one. */
export const DESTINATIONS_IDLE_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
const MONTH_FILE = /^(\d{4})-(\d{2})\.ndjson$/;
const MAX_LIMIT = 200;
const READ_CHUNK = 1 << 20;

export interface ReachedDestination extends DestinationEntry { count: number; lastAt: string }
export interface DestinationsPage { destinations: ReachedDestination[]; next?: string }

export interface DestinationsLog {
  record(entry: DestinationEntry): void;
  list(opts: { cursor?: string; limit: number }): Promise<DestinationsPage>;
  prune(): void;
}

const monthOf = (at: Date) => `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;

function parseLine(line: string): (DestinationEntry & { at: number }) | null {
  try {
    const value = JSON.parse(line) as Record<string, unknown>;
    const at = typeof value.at === "string" ? Date.parse(value.at) : NaN;
    if (Number.isNaN(at) || typeof value.host !== "string" || !Number.isInteger(value.port)
      || typeof value.bot !== "string" || (value.person !== null && typeof value.person !== "string")) return null;
    return { at, host: value.host, port: value.port as number, bot: value.bot, person: value.person as string | null };
  } catch {
    return null;
  }
}

/** A position in the list, newest first: after the destination last reached at `at`, line `seq`. */
const encodeCursor = (at: number, seq: number) => Buffer.from(JSON.stringify([new Date(at).toISOString(), seq])).toString("base64url");
function decodeCursor(cursor: string | undefined): [number, number] | null {
  if (!cursor) return null;
  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as unknown;
    if (!Array.isArray(value) || typeof value[0] !== "string" || !Number.isInteger(value[1])) return null;
    const at = Date.parse(value[0]);
    return Number.isNaN(at) ? null : [at, value[1] as number];
  } catch {
    return null;
  }
}

/** What was read of a month's file: up to `offset`, `lines` lines, and of each good one its time, destination and number. */
interface Month { ino: number; offset: number; lines: number; at: number[]; id: number[]; seq: number[] }
/** The files read so far, and each destination in them once: a line refers to it by its position in `items`. */
interface Read { months: Map<string, Month>; ids: Map<string, number>; items: DestinationEntry[] }

const emptyRead = (): Read => ({ months: new Map(), ids: new Map(), items: [] });

function take(read: Read, month: Month, text: string) {
  if (!text) return;
  month.lines += 1;
  const line = parseLine(text);
  if (!line) return;
  const { at, ...destination } = line;
  const key = JSON.stringify([destination.host, destination.port, destination.bot, destination.person]);
  let id = read.ids.get(key);
  if (id === undefined) {
    id = read.items.push(destination) - 1;
    read.ids.set(key, id);
  }
  month.at.push(at);
  month.id.push(id);
  month.seq.push(month.lines);
}

/** Reads what a month's file gained since the last time, a chunk at a time so the server goes on in between. A line still
 * without its newline is left for the next time. */
async function catchUpMonth(read: Read, name: string, file: string, chunk: Buffer) {
  const handle = await open(file, "r");
  try {
    const { ino, size } = await handle.stat();
    let month = read.months.get(name);
    if (!month || month.ino !== ino || size < month.offset) {
      month = { ino, offset: 0, lines: 0, at: [], id: [], seq: [] };
      read.months.set(name, month);
    }
    let rest = Buffer.alloc(0);
    let position = month.offset;
    while (position < size) {
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, position);
      if (!bytesRead) break;
      position += bytesRead;
      const data = Buffer.concat([rest, chunk.subarray(0, bytesRead)]);
      const end = data.lastIndexOf("\n") + 1;
      for (const line of data.toString("utf8", 0, end).split("\n")) take(read, month, line);
      month.offset += end;
      rest = data.subarray(end);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  } finally {
    await handle.close();
  }
}

/** Each destination once, counting the lines from `cutoff` on, newest first: the `limit` after the cursor. */
function pageOf(read: Read, cutoff: number, cursor: string | undefined, limit: number): DestinationsPage {
  const { items } = read;
  const count = new Uint32Array(items.length);
  const lastAt = new Float64Array(items.length);
  const lastSeq = new Float64Array(items.length);
  let before = 0;
  for (const name of [...read.months.keys()].sort()) {
    const month = read.months.get(name)!;
    for (let i = 0; i < month.at.length; i++) {
      const at = month.at[i]!;
      if (at < cutoff) continue;
      const id = month.id[i]!;
      count[id]! += 1;
      if (at >= lastAt[id]!) {
        lastAt[id] = at;
        lastSeq[id] = before + month.seq[i]!;
      }
    }
    before += month.lines;
  }

  const newer = (a: number, b: number) => lastAt[a]! > lastAt[b]! || (lastAt[a] === lastAt[b] && lastSeq[a]! > lastSeq[b]!);
  const [afterAt, afterSeq] = decodeCursor(cursor) ?? [Infinity, Infinity];
  const size = Math.min(Math.max(1, Math.floor(limit)), MAX_LIMIT);
  // Only the page is kept in order, never the whole list.
  const top: number[] = [];
  let matching = 0;
  for (let id = 0; id < items.length; id++) {
    if (!count[id] || !(lastAt[id]! < afterAt || (lastAt[id] === afterAt && lastSeq[id]! < afterSeq))) continue;
    matching += 1;
    if (top.length === size && !newer(id, top[size - 1]!)) continue;
    let low = 0;
    let high = top.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (newer(id, top[mid]!)) high = mid;
      else low = mid + 1;
    }
    top.splice(low, 0, id);
    if (top.length > size) top.pop();
  }

  const last = top.at(-1);
  return {
    destinations: top.map((id) => ({ ...items[id]!, count: count[id]!, lastAt: new Date(lastAt[id]!).toISOString() })),
    ...(matching > size && last !== undefined ? { next: encodeCursor(lastAt[last]!, lastSeq[last]!) } : {}),
  };
}

export function openDestinationsLog(dir: string, now: () => Date): DestinationsLog {
  const ensureDir = () => {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
  };
  const monthFiles = () => {
    try {
      return readdirSync(dir).filter((name) => MONTH_FILE.test(name)).sort();
    } catch {
      return [];
    }
  };

  let kept = emptyRead();
  let release: NodeJS.Timeout | undefined;
  /** One listing reads at a time, so no line is taken twice. */
  let reading: Promise<unknown> = Promise.resolve();

  const catchUp = async () => {
    const names = monthFiles();
    // A month gone (prune) takes its destinations with it: start over.
    if ([...kept.months.keys()].some((name) => !names.includes(name))) kept = emptyRead();
    const read = kept;
    const chunk = Buffer.alloc(READ_CHUNK);
    for (const name of names) {
      try {
        await catchUpMonth(read, name, join(dir, name), chunk);
      } catch {
        read.months.delete(name);
      }
    }
    return read;
  };

  return {
    record(entry) {
      ensureDir();
      const line = { at: now().toISOString(), host: entry.host, port: entry.port, bot: entry.bot, person: entry.person };
      const file = join(dir, `${monthOf(now())}.ndjson`);
      appendFileSync(file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
      chmodSync(file, 0o600);
    },
    list({ cursor, limit }) {
      clearTimeout(release);
      const page = reading.then(async () => {
        const read = await catchUp();
        return pageOf(read, now().getTime() - DESTINATIONS_RETENTION_DAYS * DAY_MS, cursor, limit);
      });
      reading = page.catch(() => {}).then(() => {
        clearTimeout(release);
        release = setTimeout(() => { kept = emptyRead(); }, DESTINATIONS_IDLE_MS);
        release.unref();
      });
      return page;
    },
    prune() {
      const cutoff = now().getTime() - DESTINATIONS_RETENTION_DAYS * DAY_MS;
      for (const name of monthFiles()) {
        const [, year, month] = MONTH_FILE.exec(name)!;
        if (Date.UTC(Number(year), Number(month), 1) < cutoff) rmSync(join(dir, name), { force: true });
      }
    },
  };
}
