import type { DatabaseSync } from "node:sqlite";

import type { SubjectState } from "./engine.ts";
import type { Seal } from "./seal.ts";

type Row = { status: SubjectState["status"]; sealed: Uint8Array; idle_ms: number | null; last_at: number };
/** What the flow says of a subject, kept with it. `apart`: each notice has a conversation of its own. */
export interface SubjectRules { idleMs: number | null; apart: boolean }
/** A subject with a batch not finished is in use, however long ago its last event came. */
const IDLE = "status <> 'closed' AND idle_ms IS NOT NULL AND last_at + idle_ms <= ? AND NOT EXISTS (SELECT 1 FROM batches WHERE batches.channel = subjects.channel AND batches.subject = subjects.ref)";

export function subjectRows(db: DatabaseSync, seal: () => Seal) {
  const rows = {
    one: db.prepare("SELECT status, sealed, idle_ms, last_at FROM subjects WHERE channel = ? AND ref = ?"),
    idle: db.prepare(`SELECT 1 FROM subjects WHERE channel = ? AND ref = ? AND ${IDLE}`),
    put: db.prepare("INSERT INTO subjects (channel, ref, status, sealed, idle_ms, apart, last_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (channel, ref) DO UPDATE SET status = excluded.status, sealed = excluded.sealed, idle_ms = excluded.idle_ms, apart = excluded.apart, last_at = excluded.last_at"),
    place: db.prepare("UPDATE subjects SET bot = ?, slot = ? WHERE channel = ? AND ref = ?"),
    placed: db.prepare("SELECT bot, slot FROM subjects WHERE channel = ? AND ref = ? AND bot IS NOT NULL"),
    open: db.prepare("SELECT bot, count(*) AS count FROM subjects WHERE channel = ? AND status = 'open' AND bot IS NOT NULL GROUP BY bot"),
    close: db.prepare(`UPDATE subjects SET status = 'closed', bot = NULL, slot = NULL, last_at = ?1 WHERE ${IDLE.replaceAll("?", "?1")} RETURNING channel, ref AS subject`),
    prune: db.prepare("DELETE FROM subjects WHERE status = 'closed' AND last_at < ?"),
    miss: db.prepare("INSERT INTO missed (channel, subject, count, first_at, node, slot) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (channel, subject) DO UPDATE SET count = count + excluded.count, first_at = min(first_at, excluded.first_at), node = iif(excluded.slot = '', node, excluded.node), slot = iif(excluded.slot = '', slot, excluded.slot)"),
    unmiss: db.prepare("DELETE FROM missed WHERE channel = ? AND subject = ? RETURNING count, first_at AS since"),
    missed: db.prepare("SELECT subject, count, first_at AS since, node, slot FROM missed WHERE channel = ? AND slot <> '' ORDER BY first_at, subject"),
    pruneMissed: db.prepare("DELETE FROM missed WHERE first_at < ?"),
  };
  const bound = (channel: string, ref: string) => `${channel}/${ref}`;
  return {
    read(channel: string, ref: string, now: number): SubjectState | null {
      const row = rows.one.get(channel, ref) as Row | undefined, text = row && seal().open("subject", bound(channel, ref), row.sealed);
      if (!row || !text) return null;
      return { ...JSON.parse(text) as Omit<SubjectState, "status">, status: rows.idle.get(channel, ref, now) ? "closed" : row.status };
    },
    write(channel: string, ref: string, { status, order, memory }: SubjectState, { idleMs, apart }: SubjectRules, now: number): void {
      rows.put.run(channel, ref, status, seal().seal("subject", bound(channel, ref), JSON.stringify({ order, memory })), idleMs, Number(apart), now);
    },
    /** Which bot of a group has it, and from which slot; null once it ended. */
    place(channel: string, ref: string, to: { bot: string; slot: string } | null): void { rows.place.run(to?.bot ?? null, to?.slot ?? null, channel, ref); },
    placed: (channel: string, ref: string) => (rows.placed.get(channel, ref) as { bot: string; slot: string } | undefined) ?? null,
    /** How many open subjects each bot of a group has. */
    open: (channel: string) => new Map((rows.open.all(channel) as { bot: string; count: number }[]).map(({ bot, count }) => [bot, count])),
    closeIdle: (now: number) => (rows.close.all(now) as { channel: string; subject: string }[]).map((row) => ({ ...row })),
    prune(before: number): void { rows.prune.run(before); rows.pruneMissed.run(before); },
    /** Counts notices a pause kept from a subject, with where the last would have gone; "" stands for events without one. */
    miss(channel: string, subject: string | null, count: number, at: number, to: { node: string; slot: string }): void { rows.miss.run(channel, subject ?? "", count, at, to.node, to.slot); },
    /** Counts what a silence keeps from a subject, 0 as it starts. It has no slot: its next turn is told, and the author,
     * whose flow asked for the silence, is not. */
    silence(channel: string, subject: string, count: number, at: number): void { rows.miss.run(channel, subject, count, at, "", ""); },
    unmiss(channel: string, subject: string): { count: number; since: number } | null {
      const row = rows.unmiss.get(channel, subject) as { count: number; since: number } | undefined;
      return row ? { ...row } : null;
    },
    missed: (channel: string) => (rows.missed.all(channel) as { subject: string; count: number; since: number; node: string; slot: string }[]).map((row) => ({ ...row, subject: row.subject || null })),
  };
}
