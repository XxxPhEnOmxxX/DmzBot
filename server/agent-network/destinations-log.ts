// The destinations the agents reached in Livre (spec 2026-12-13-05, "Dados"): an NDJSON file per month, 0600, in its own
// folder, kept 90 days and outside the Audit log's hash chain. A line holds the host, the port, the bot and who asked,
// never a path or a query.
import { appendFileSync, chmodSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { DestinationEntry } from "./policy.ts";

export const DESTINATIONS_RETENTION_DAYS = 90;
const DAY_MS = 86_400_000;
const MONTH_FILE = /^(\d{4})-(\d{2})\.ndjson$/;
const MAX_LIMIT = 200;

export interface ReachedDestination extends DestinationEntry { count: number; lastAt: string }

export interface DestinationsLog {
  record(entry: DestinationEntry): void;
  list(opts: { cursor?: string; limit: number }): { destinations: ReachedDestination[]; next?: string };
  prune(): void;
}

const monthOf = (at: Date) => `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;

function parseLine(line: string): (DestinationEntry & { at: string }) | null {
  try {
    const value = JSON.parse(line) as Record<string, unknown>;
    if (typeof value.at !== "string" || Number.isNaN(Date.parse(value.at)) || typeof value.host !== "string" || !Number.isInteger(value.port)
      || typeof value.bot !== "string" || (value.person !== null && typeof value.person !== "string")) return null;
    return { at: value.at, host: value.host, port: value.port as number, bot: value.bot, person: value.person as string | null };
  } catch {
    return null;
  }
}

/** A position in the list, newest first: after the destination last reached at `at`, line `seq`. */
const encodeCursor = (at: string, seq: number) => Buffer.from(JSON.stringify([at, seq])).toString("base64url");
function decodeCursor(cursor: string | undefined): [string, number] | null {
  if (!cursor) return null;
  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as unknown;
    return Array.isArray(value) && typeof value[0] === "string" && Number.isInteger(value[1]) ? [value[0], value[1] as number] : null;
  } catch {
    return null;
  }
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
  return {
    record(entry) {
      ensureDir();
      const line = { at: now().toISOString(), host: entry.host, port: entry.port, bot: entry.bot, person: entry.person };
      const file = join(dir, `${monthOf(now())}.ndjson`);
      appendFileSync(file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
      chmodSync(file, 0o600);
    },
    list({ cursor, limit }) {
      const cutoff = now().getTime() - DESTINATIONS_RETENTION_DAYS * DAY_MS;
      const byKey = new Map<string, ReachedDestination & { seq: number }>();
      let seq = 0;
      for (const name of monthFiles()) {
        let text: string;
        try { text = readFileSync(join(dir, name), "utf8"); } catch { continue; }
        for (const line of text.split("\n")) {
          if (!line) continue;
          const read = parseLine(line);
          seq += 1;
          if (!read || Date.parse(read.at) < cutoff) continue;
          const key = JSON.stringify([read.host, read.port, read.bot, read.person]);
          const known = byKey.get(key);
          if (known) {
            known.count += 1;
            if (read.at >= known.lastAt) { known.lastAt = read.at; known.seq = seq; }
          } else {
            byKey.set(key, { host: read.host, port: read.port, bot: read.bot, person: read.person, count: 1, lastAt: read.at, seq });
          }
        }
      }
      const newestFirst = (a: { lastAt: string; seq: number }, b: { lastAt: string; seq: number }) => (a.lastAt === b.lastAt ? b.seq - a.seq : a.lastAt < b.lastAt ? 1 : -1);
      const sorted = [...byKey.values()].sort(newestFirst);
      const after = decodeCursor(cursor);
      const from = after ? sorted.filter((item) => newestFirst(item, { lastAt: after[0], seq: after[1] }) > 0) : sorted;
      const size = Math.min(Math.max(1, Math.floor(limit)), MAX_LIMIT);
      const page = from.slice(0, size);
      const last = page.at(-1);
      return {
        destinations: page.map(({ seq: _seq, ...item }) => item),
        ...(from.length > size && last ? { next: encodeCursor(last.lastAt, last.seq) } : {}),
      };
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
