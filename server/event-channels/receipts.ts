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
    emit: db.prepare("INSERT INTO emissions (channel, subject, at) VALUES (?, ?, ?)"),
    emitted: db.prepare("SELECT at FROM emissions WHERE channel = ? AND subject = ? AND at > ? AND at <= ? ORDER BY at DESC LIMIT 1 OFFSET ?"),
    booked: db.prepare("SELECT min(at) AS at FROM emissions WHERE channel = ? AND subject = ? AND at > ?"),
    settle: db.prepare("UPDATE emissions SET at = ?3 WHERE channel = ?1 AND subject = ?2 AND at > ?3"),
    pruneEmissions: db.prepare("DELETE FROM emissions WHERE at <= ?"),
    pruneReleases: db.prepare("DELETE FROM releases WHERE at <= ?"),
  };
  const known = (channel: string, ref: string, now: number): boolean => rows.known.get(channel, ref, now - REPEAT_MS) !== undefined;
  const lastOf = (channel: string, subject: string, perDay: number, now: number, to: number): number | null => {
    const row = rows.emitted.get(channel, subject, now - DAY, to, perDay - 1) as { at: number } | undefined;
    return row ? row.at + DAY : null;
  };
  return {
    known,
    /** Whether it came in the last seven days; if not, from now on it did. */
    repeated(channel: string, ref: string, now: number): boolean {
      if (known(channel, ref, now)) return true;
      rows.add.run(channel, ref, now);
      return false;
    },
    /** When there is room for one more notice, and what it waits for; null when there is room now. `ahead`: how many of
     * the channel, and of the slot, go first. */
    full(channel: string, slot: string, subject: string | null, limits: { perMinute: number; perDay: number; perSubject: number }, now: number, ahead = { channel: 0, slot: 0 }): { until: number; why: FullWhy } | null {
      const daily = limits.perDay - 1 - ahead.channel, fast = limits.perMinute - 1 - ahead.slot;
      const day = daily < 0 ? { at: now } : rows.day.get(channel, now - DAY, daily) as { at: number } | undefined;
      if (day) return { until: day.at + DAY, why: "per-day" };
      const own = subject === null ? undefined : rows.subject.get(channel, subject, now - DAY, limits.perSubject - 1) as { at: number } | undefined;
      if (own) return { until: own.at + DAY, why: "per-subject" };
      const minute = fast < 0 ? { at: now } : rows.minute.get(channel, slot, now - MINUTE, fast) as { at: number } | undefined;
      return minute ? { until: minute.at + MINUTE, why: "per-minute" } : null;
    },
    release: (channel: string, slot: string, subject: string | null, now: number) => { rows.release.run(channel, slot, subject, now); },
    /** Counts an event from inside. One whose notice waits for this limit counts from when it may go, which is its place. */
    emitted(channel: string, subject: string, at: number): void { rows.emit.run(channel, subject, at); },
    /** When a subject has room for the notice of one more event from inside; null: now. */
    insideFull: (channel: string, subject: string, perDay: number, now: number): number | null => lastOf(channel, subject, perDay, now, Number.MAX_SAFE_INTEGER),
    /** When the notice that has a place waiting may go; null: now, or none has. */
    insideWait(channel: string, subject: string, perDay: number, now: number): number | null {
      const { at } = rows.booked.get(channel, subject, now) as { at: number | null };
      if (at === null) return null;
      const until = lastOf(channel, subject, perDay, now, now);
      return until === null ? null : Math.min(until, at);
    },
    /** That notice went, so what waited for its time counts from now. */
    insideGone(channel: string, subject: string, now: number): void { rows.settle.run(channel, subject, now); },
    prune(now: number): void { rows.prune.run(now - REPEAT_MS); rows.pruneReleases.run(now - DAY); rows.pruneEmissions.run(now - DAY); },
  };
}
