import type { DatabaseSync } from "node:sqlite";

const REPEAT_MS = 7 * 86_400_000, MINUTE = 60_000, DAY = 86_400_000;

export type FullWhy = "per-minute" | "per-day" | "per-subject" | "inside";

/** The events a channel already took, and the notices it let go. */
export function receiptRows(db: DatabaseSync) {
  const rows = {
    known: db.prepare("SELECT 1 FROM receipts WHERE channel = ? AND ref = ? AND at > ?"),
    add: db.prepare("INSERT OR REPLACE INTO receipts (channel, ref, at) VALUES (?, ?, ?)"),
    prune: db.prepare("DELETE FROM receipts WHERE at <= ?"),
    release: db.prepare("INSERT INTO releases (channel, slot, subject, at) VALUES (?, ?, ?, ?)"),
    minute: db.prepare("SELECT at FROM releases WHERE channel = ? AND slot = ? AND at > ? ORDER BY at DESC LIMIT 1 OFFSET ?"),
    day: db.prepare("SELECT at FROM releases WHERE channel = ? AND at > ? ORDER BY at DESC LIMIT 1 OFFSET ?"),
    subject: db.prepare("SELECT at FROM releases WHERE channel = ? AND subject = ? AND at > ? ORDER BY at DESC LIMIT 1 OFFSET ?"),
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
    full(channel: string, slot: string, subject: string | null, limits: { perMinute: number; perDay: number; perSubject: number }, now: number): { until: number; why: FullWhy } | null {
      const day = rows.day.get(channel, now - DAY, limits.perDay - 1) as { at: number } | undefined;
      if (day) return { until: day.at + DAY, why: "per-day" };
      const own = subject === null ? undefined : rows.subject.get(channel, subject, now - DAY, limits.perSubject - 1) as { at: number } | undefined;
      if (own) return { until: own.at + DAY, why: "per-subject" };
      const minute = rows.minute.get(channel, slot, now - MINUTE, limits.perMinute - 1) as { at: number } | undefined;
      return minute ? { until: minute.at + MINUTE, why: "per-minute" } : null;
    },
    release: (channel: string, slot: string, subject: string | null, now: number) => { rows.release.run(channel, slot, subject, now); },
    prune(now: number): void { rows.prune.run(now - REPEAT_MS); rows.pruneReleases.run(now - DAY); },
  };
}
