import type { DatabaseSync } from "node:sqlite";

const REPEAT_MS = 7 * 86_400_000, MINUTE = 60_000, DAY = 86_400_000;

/** The events a channel already took, and the notices it let go. */
export function receiptRows(db: DatabaseSync) {
  const rows = {
    known: db.prepare("SELECT 1 FROM receipts WHERE channel = ? AND ref = ? AND at > ?"),
    add: db.prepare("INSERT OR REPLACE INTO receipts (channel, ref, at) VALUES (?, ?, ?)"),
    prune: db.prepare("DELETE FROM receipts WHERE at <= ?"),
    release: db.prepare("INSERT INTO releases (channel, slot, at) VALUES (?, ?, ?)"),
    minute: db.prepare("SELECT at FROM releases WHERE channel = ? AND slot = ? AND at > ? ORDER BY at DESC LIMIT 1 OFFSET ?"),
    day: db.prepare("SELECT at FROM releases WHERE channel = ? AND at > ? ORDER BY at DESC LIMIT 1 OFFSET ?"),
    pruneReleases: db.prepare("DELETE FROM releases WHERE at <= ?"),
  };
  return {
    /** Whether it came in the last seven days; if not, from now on it did. */
    repeated(channel: string, ref: string, now: number): boolean {
      if (rows.known.get(channel, ref, now - REPEAT_MS)) return true;
      rows.add.run(channel, ref, now);
      return false;
    },
    /** When there is room for one more notice, and what it waits for; null when there is room now. */
    full(channel: string, slot: string, limits: { perMinute: number; perDay: number }, now: number): { until: number; why: "per-minute" | "per-day" } | null {
      const day = rows.day.get(channel, now - DAY, limits.perDay - 1) as { at: number } | undefined;
      if (day) return { until: day.at + DAY, why: "per-day" };
      const minute = rows.minute.get(channel, slot, now - MINUTE, limits.perMinute - 1) as { at: number } | undefined;
      return minute ? { until: minute.at + MINUTE, why: "per-minute" } : null;
    },
    release: (channel: string, slot: string, now: number) => { rows.release.run(channel, slot, now); },
    prune(now: number): void { rows.prune.run(now - REPEAT_MS); rows.pruneReleases.run(now - DAY); },
  };
}
