import type { DatabaseSync } from "node:sqlite";

/** The items still listed are marked as seen this often; between, a round with the same list writes only its hour. */
const SEEN_MS = 86_400_000;
const CLEARED_AT_ONCE = 100;
const DUE = "CASE WHEN asked_at IS NULL THEN 0 ELSE asked_at + max(every_ms, wait_ms) END";
const ASKING = "FROM polls JOIN channels ON channels.id = polls.channel WHERE channels.state IN ('on', 'watching')";

/** When each channel asks its system, and what it compares the next answer with. Every write runs inside the store's transaction. */
export function pollRows(db: DatabaseSync) {
  const rows = {
    set: db.prepare("INSERT INTO polls (channel, every_ms) VALUES (?, ?) ON CONFLICT (channel) DO UPDATE SET every_ms = excluded.every_ms, wait_ms = 0, failures = 0, denied = 0"),
    drop: db.prepare("DELETE FROM polls WHERE channel = ?"),
    due: db.prepare(`SELECT channel ${ASKING} AND ${DUE} <= ? ORDER BY ${DUE}, channel`),
    next: db.prepare(`SELECT min(${DUE}) AS at ${ASKING}`),
    last: db.prepare("SELECT failures, denied, basis, cursor, summary, compared_at FROM polls WHERE channel = ?"),
    same: db.prepare("UPDATE polls SET asked_at = ?1, read_at = ?1, wait_ms = 0, failures = 0, denied = 0 WHERE channel = ?2"),
    left: db.prepare("UPDATE polls SET cursor = ? WHERE channel = ?"),
    begin: db.prepare("UPDATE polls SET summary = NULL, basis = CASE WHEN ? THEN NULL ELSE basis END WHERE channel = ?"),
    read: db.prepare("UPDATE polls SET asked_at = ?1, read_at = ?1, compared_at = ?1, wait_ms = 0, failures = 0, denied = 0, basis = ?2, summary = ?3, cursor = ?4 WHERE channel = ?5"),
    failed: db.prepare("UPDATE polls SET asked_at = ?, wait_ms = ?, failures = ?, denied = ? WHERE channel = ?"),
    retry: db.prepare("UPDATE polls SET asked_at = CASE WHEN failures > 0 THEN NULL ELSE asked_at END, wait_ms = 0, failures = 0, denied = 0 WHERE channel = ?"),
    item: db.prepare("SELECT compared, seen_at FROM polled WHERE channel = ? AND ref = ?"),
    keep: db.prepare("INSERT OR REPLACE INTO polled (channel, ref, compared, seen_at) VALUES (?, ?, ?, ?)"),
    forgetItems: db.prepare("DELETE FROM polled WHERE channel = ?"),
    clear: db.prepare(`DELETE FROM polled WHERE rowid IN (SELECT rowid FROM polled WHERE channel = ? LIMIT ${CLEARED_AT_ONCE})`),
    forget: db.prepare("UPDATE polls SET basis = NULL, cursor = NULL, summary = NULL WHERE channel = ?"),
    prune: db.prepare("DELETE FROM polled WHERE seen_at < (SELECT read_at FROM polls WHERE polls.channel = polled.channel) - ?"),
    secret: db.prepare("SELECT sealed FROM call_secrets WHERE channel = ? AND name = ?"),
    secrets: db.prepare("SELECT name, sealed FROM call_secrets WHERE channel = ? ORDER BY name"),
    setSecret: db.prepare("INSERT OR REPLACE INTO call_secrets (channel, name, sealed) VALUES (?, ?, ?)"),
  };
  return {
    set: (channel: string, everyMs: number) => { rows.set.run(channel, everyMs); },
    drop: (channel: string) => { rows.drop.run(channel); rows.forgetItems.run(channel); },
    due: (now: number): string[] => (rows.due.all(now) as { channel: string }[]).map(({ channel }) => channel),
    next: (): number | null => (rows.next.get() as { at: number | null }).at,
    last: (channel: string) => rows.last.get(channel) as { failures: number; denied: number; basis: string | null; cursor: Uint8Array | null; summary: string | null; compared_at: number | null } | undefined,
    /** Whether the list is the one last compared whole, and not so long ago that its items would be taken for gone. */
    same(channel: string, basis: string, summary: string, at: number): boolean {
      const last = this.last(channel);
      if (last?.basis !== basis || last.summary !== summary || at - last.compared_at! >= SEEN_MS) return false;
      rows.same.run(at, channel);
      return true;
    },
    /** What the next round is handed, when it changed though the list did not. */
    left: (channel: string, sealed: Uint8Array | null) => { rows.left.run(sealed, channel); },
    /** Until `read`, a stop leaves no summary to trust, nor, in a first reading, anything to compare with. */
    begin: (channel: string, first: boolean) => { rows.begin.run(first ? 1 : 0, channel); },
    read: (channel: string, { basis, summary, cursor, at }: { basis: string; summary: string; cursor: Uint8Array | null; at: number }) => { rows.read.run(at, basis, summary, cursor, channel); },
    /** Forgets some of the channel's items; false when none is left. */
    clear: (channel: string): boolean => Number(rows.clear.run(channel).changes) === CLEARED_AT_ONCE,
    failed: (channel: string, { failures, denied, waitMs, at }: { failures: number; denied: number; waitMs: number; at: number }) => { rows.failed.run(at, waitMs, failures, denied, channel); },
    /** What failed no longer counts, and it asks at once. */
    retry: (channel: string) => { rows.retry.run(channel); },
    /** Whether the item is as it was; if not, from now on it is. */
    keep(channel: string, ref: string, compared: string, at: number): boolean {
      const last = rows.item.get(channel, ref) as { compared: string; seen_at: number } | undefined, same = last?.compared === compared;
      if (!same || at - last!.seen_at >= SEEN_MS) rows.keep.run(channel, ref, compared, at);
      return same;
    },
    forgetItems: (channel: string) => { rows.forgetItems.run(channel); },
    /** The next reading is a first one again: of this channel, or of all. */
    forget(channel?: string): void {
      if (channel === undefined) { db.exec("DELETE FROM polled; UPDATE polls SET basis = NULL, cursor = NULL, summary = NULL"); return; }
      rows.forgetItems.run(channel);
      rows.forget.run(channel);
    },
    /** Counted from the channel's last reading, so a long pause forgets nothing still listed. */
    prune: (keepMs: number) => { rows.prune.run(keepMs); },
    secret: (channel: string, name: string) => (rows.secret.get(channel, name) as { sealed: Uint8Array } | undefined)?.sealed ?? null,
    secrets: (channel: string) => rows.secrets.all(channel) as { name: string; sealed: Uint8Array }[],
    setSecret: (channel: string, name: string, sealed: Uint8Array) => { rows.setSecret.run(channel, name, sealed); },
  };
}
