import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { NoticeField } from "./notice-fields.ts";
import type { Seal } from "./seal.ts";

export const MAX_BATCH_EVENTS = 20;
export const MAX_BATCH_CHARS = 48_000;
/** How many one pass looks at, so a backlog does not stop the server for everyone else. */
const MAX_DUE = 200;
/** The most a subject that never stops waits, unless its flow waits longer. */
const MAX_WAIT_MS = 30_000;

export interface BatchEvent { type: string | null; at: string | null; fields: NoticeField[] }
export interface ReadyBatch { id: string; channel: string; subject: string | null; node: string; slot: string }

/** waiting: for its time; held: for room under a limit; ready: let go, with no run yet; queued: has a run; started: its
 * turn has read it. */
type Status = "waiting" | "held" | "ready" | "queued" | "started";
type Row = ReadyBatch & { status: Status; due_at: number; first_at: number; omitted: number; run: string | null };

export function batchRows(db: DatabaseSync, seal: () => Seal) {
  const rows = {
    one: db.prepare("SELECT * FROM batches WHERE id = ?"),
    open: db.prepare("SELECT * FROM batches WHERE channel = ? AND subject = ? AND status <> 'started'"),
    ofChannel: db.prepare("SELECT * FROM batches WHERE channel = ? AND status <> 'started'"),
    add: db.prepare("INSERT INTO batches (id, channel, subject, node, slot, status, due_at, first_at) VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?)"),
    move: db.prepare("UPDATE batches SET node = ?, slot = ?, status = ?, due_at = ?, run = ? WHERE id = ?"),
    due: db.prepare(`SELECT batches.* FROM batches JOIN channels ON channels.id = batches.channel WHERE batches.status IN ('waiting', 'held') AND batches.due_at <= ? AND channels.state = 'on' ORDER BY batches.first_at, batches.rowid LIMIT ${MAX_DUE}`),
    next: db.prepare("SELECT min(batches.due_at) AS at FROM batches JOIN channels ON channels.id = batches.channel WHERE batches.status IN ('waiting', 'held') AND channels.state = 'on'"),
    ready: db.prepare("SELECT id, channel, subject, node, slot FROM batches WHERE status = 'ready' ORDER BY first_at, rowid"),
    counts: db.prepare("SELECT batches.channel, count(batch_events.id) AS events FROM batches LEFT JOIN batch_events ON batch_events.batch = batches.id GROUP BY batches.channel"),
    status: db.prepare("UPDATE batches SET status = ?, due_at = ? WHERE id = ?"),
    assign: db.prepare("UPDATE batches SET status = 'queued', run = ? WHERE id = ? AND status = 'ready'"),
    recheck: db.prepare("UPDATE batches SET due_at = ? WHERE channel = ? AND status = 'held'"),
    drop: db.prepare("DELETE FROM batches WHERE id = ?"),
    addEvent: db.prepare("INSERT INTO batch_events (batch, chars, sealed) VALUES (?, ?, ?)"),
    sizes: db.prepare("SELECT id, chars FROM batch_events WHERE batch = ? ORDER BY id DESC"),
    dropEvent: db.prepare("DELETE FROM batch_events WHERE id = ?"),
    omit: db.prepare("UPDATE batches SET omitted = omitted + ? WHERE id = ?"),
    events: db.prepare("SELECT sealed FROM batch_events WHERE batch = ? ORDER BY id"),
  };
  const one = (id: string) => rows.one.get(id) as Row | undefined;
  const sizes = (id: string) => rows.sizes.all(id) as { id: number; chars: number }[];

  return {
    /** Adds an event to the subject's batch, or opens one. Answers with the run that must not start, when the batch had
     * one for another destination. */
    add(to: Omit<ReadyBatch, "id">, waitMs: number, event: BatchEvent, now: number): { chars: number; cancelled: string | null } {
      const open = to.subject === null ? undefined : rows.open.get(to.channel, to.subject) as Row | undefined;
      const id = open?.id ?? randomUUID(), text = JSON.stringify(event);
      const due = Math.min(now + waitMs, (open?.first_at ?? now) + Math.max(MAX_WAIT_MS, waitMs));
      const moved = open !== undefined && open.slot !== to.slot;
      if (!open) rows.add.run(id, to.channel, to.subject, to.node, to.slot, due, now);
      else if (open.status === "waiting") rows.move.run(to.node, to.slot, "waiting", due, null, id);
      else if (moved) rows.move.run(to.node, to.slot, "waiting", now + waitMs, null, id);
      rows.addEvent.run(id, text.length, seal().seal("batch", id, text));
      let chars = 0;
      const past = sizes(id).filter((row, at) => { chars += row.chars; return at > 0 && (at >= MAX_BATCH_EVENTS || chars > MAX_BATCH_CHARS); });
      for (const row of past) rows.dropEvent.run(row.id);
      if (past.length) rows.omit.run(past.length, id);
      return { chars: text.length, cancelled: moved ? open.run : null };
    },
    /** Drops what has not started of a subject, or of the whole channel. */
    drop(channel: string, subject?: string): { subject: string | null; events: number; since: number; run: string | null }[] {
      const found = (subject === undefined ? rows.ofChannel.all(channel) : rows.open.all(channel, subject)) as unknown as Row[];
      return found.map((row) => {
        const events = sizes(row.id).length + row.omitted;
        rows.drop.run(row.id);
        return { subject: row.subject, events, since: row.first_at, run: row.run };
      });
    },
    due: (now: number) => rows.due.all(now) as unknown as Row[],
    next: () => (rows.next.get() as { at: number | null }).at,
    release: (id: string, now: number) => { rows.status.run("ready", now, id); },
    hold: (id: string, until: number) => { rows.status.run("held", until, id); },
    recheck: (channel: string, now: number) => { rows.recheck.run(now, channel); },
    queued: (id: string, run: string) => rows.assign.run(run, id).changes === 1,
    /** Those let go before the server stopped, which nobody queued. */
    unqueued: () => (rows.ready.all() as unknown as ReadyBatch[]).map((row) => ({ ...row })),
    start(id: string): { batch: ReadyBatch; events: BatchEvent[]; omitted: number } | null {
      const row = one(id);
      if (!row) return null;
      rows.status.run("started", row.due_at, id);
      const events = (rows.events.all(id) as { sealed: Uint8Array }[]).flatMap(({ sealed }) => { const text = seal().open("batch", id, sealed); return text === null ? [] : [JSON.parse(text) as BatchEvent]; });
      return { batch: row, events, omitted: row.omitted };
    },
    remove: (id: string) => { rows.drop.run(id); },
    counts: () => rows.counts.all() as { channel: string; events: number }[],
  };
}
