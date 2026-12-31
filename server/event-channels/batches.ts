import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { NoticeField } from "./notice-fields.ts";
import type { Seal } from "./seal.ts";

export const MAX_BATCH_EVENTS = 20;
export const MAX_BATCH_BYTES = 12_000;
/** Room for the words that say a text was cut. */
const CUT_ROOM = 60;
/** How many one pass looks at, so a backlog does not stop the server for everyone else. */
const MAX_DUE = 200;
/** The most a subject that never stops waits, unless its flow waits longer. */
const MAX_WAIT_MS = 30_000;

/** `outside`: a system sent it. Absent on what a bot or the server made, and on what was saved before this was kept. */
export interface BatchEvent { type: string | null; at: string | null; fields: NoticeField[]; outside?: true }
/** `round` goes up when the batch leaves a run behind, so its next run is another delivery. */
export interface ReadyBatch { id: string; channel: string; subject: string | null; node: string; slot: string; round: number; /** Whom a group gave it to; absent where one bot fills the slot. */ bot?: string }
/** What a pause or a silence kept from a subject, since when: a silence may have kept nothing. */
export interface MissedCount { count: number; since: number }

/** waiting: for its time; held: for room under a limit; unassigned: for a bot of its
 * group to be free; ready: let go, with no run yet; queued: has a run; started: its
 * turn has read it. */
/** `interrupted`: somebody stopped it, which is neither a failure nor an end its questions outlive. */
export type RunFinish = "ended" | "failed" | "interrupted";
export type RunState = "live" | RunFinish | "gone";
type Status = "waiting" | "held" | "unassigned" | "ready" | "queued" | "started";
/** Where the events of a batch came from, the strongest first: one from outside among them makes it one from outside. */
const ORIGINS = ["outside", "bot", "server"] as const;
export type BatchOrigin = (typeof ORIGINS)[number];
/** `waits`: it was not let go yet, and looks for room at `due`; `anew`: a notice of its own, or one that was held. */
export interface Added { id: string; bytes: number; origin: BatchOrigin; due: number; waits: boolean; anew: boolean; /** The run that must not start, when the batch had one for another destination. */ cancelled: string | null }
type Row = Omit<ReadyBatch, "bot"> & { origin: BatchOrigin; passed: number; bot: string | null; unassigned_at: number | null; told: number; status: Status; due_at: number; first_at: number; omitted: number; run: string | null; missed: number | null; missed_since: number | null };

/** The event as text within a batch's size: past it, the longest text is cut, and says by how much. */
function fitted(event: BatchEvent): string {
  const fields = event.fields.map((field) => ({ ...field }));
  for (;;) {
    const text = JSON.stringify({ ...event, fields }), over = Buffer.byteLength(text) - MAX_BATCH_BYTES;
    const long = fields.reduce<{ value: string } | null>((most, field) => ("value" in field && typeof field.value === "string" && field.value.length > (most?.value.length ?? CUT_ROOM) ? field as { value: string } : most), null);
    if (over <= 0 || !long) return text;
    const bytes = Buffer.from(long.value), kept = bytes.subarray(0, Math.max(0, bytes.length - over - CUT_ROOM)).toString().replace(/\ufffd+$/, "");
    long.value = `${kept}… (cut: ${long.value.length - kept.length} characters left out)`;
  }
}

export function batchRows(db: DatabaseSync, seal: () => Seal) {
  const rows = {
    open: db.prepare("SELECT * FROM batches WHERE channel = ? AND subject = ? AND status <> 'started' ORDER BY rowid"),
    /** A batch that goes back to wait leaves a subject with two: what comes next joins the newer. */
    newest: db.prepare("SELECT * FROM batches WHERE channel = ? AND subject = ? AND status <> 'started' ORDER BY rowid DESC"),
    ofChannel: db.prepare("SELECT * FROM batches WHERE channel = ? AND status <> 'started'"),
    add: db.prepare("INSERT INTO batches (id, channel, subject, node, slot, status, due_at, first_at) VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?)"),
    move: db.prepare("UPDATE batches SET node = ?, slot = ?, status = 'waiting', due_at = ?, round = round + ?, run = NULL, bot = NULL, unassigned_at = NULL, told = 0 WHERE id = ?"),
    mark: db.prepare("UPDATE batches SET origin = ?, passed = ? WHERE id = ?"),
    loosen: db.prepare("UPDATE batches SET status = 'waiting', due_at = ? WHERE channel = ? AND subject = ? AND status = 'held' AND origin <> 'outside'"),
    ahead: db.prepare("SELECT count(*) AS channel, count(iif(slot = ?, 1, NULL)) AS slot FROM batches WHERE channel = ? AND id <> ? AND status IN ('waiting', 'held') AND due_at <= ?"),
    due: db.prepare(`SELECT batches.* FROM batches JOIN channels ON channels.id = batches.channel WHERE batches.status IN ('waiting', 'held', 'unassigned') AND batches.due_at <= ? AND channels.state = 'on' ORDER BY batches.first_at, batches.rowid LIMIT ${MAX_DUE}`),
    next: db.prepare("SELECT min(batches.due_at) AS at FROM batches JOIN channels ON channels.id = batches.channel WHERE batches.status IN ('waiting', 'held', 'unassigned') AND channels.state = 'on'"),
    ready: db.prepare("SELECT id, channel, subject, node, slot, round, bot FROM batches WHERE status = 'ready' ORDER BY first_at, rowid"),
    counts: db.prepare("SELECT batches.channel, count(batch_events.id) AS events FROM batches LEFT JOIN batch_events ON batch_events.batch = batches.id GROUP BY batches.channel"),
    waitAgain: db.prepare("UPDATE batches SET status = 'waiting', due_at = ?, round = round + 1, run = NULL, bot = NULL WHERE run = ? AND status IN ('queued', 'started')"),
    release: db.prepare("UPDATE batches SET status = 'ready', due_at = ?, bot = ? WHERE id = ?"),
    hold: db.prepare("UPDATE batches SET status = 'held', due_at = ?, unassigned_at = NULL, told = 0 WHERE id = ?"),
    unassign: db.prepare("UPDATE batches SET status = 'unassigned', due_at = ?, unassigned_at = coalesce(unassigned_at, ?) WHERE id = ?"),
    unassigned: db.prepare("SELECT count(*) AS count FROM batches WHERE channel = ? AND slot = ? AND status = 'unassigned'"),
    told: db.prepare("UPDATE batches SET told = 1 WHERE channel = ? AND slot = ? AND status = 'unassigned' AND told = 0"),
    freed: db.prepare("UPDATE batches SET due_at = ?1 WHERE status = 'unassigned' AND due_at > ?1"),
    look: db.prepare("UPDATE batches SET due_at = ? WHERE channel = ? AND slot = ? AND status = 'unassigned'"),
    working: db.prepare("SELECT DISTINCT bot FROM batches WHERE bot IS NOT NULL"),
    assign: db.prepare("UPDATE batches SET status = 'queued', run = ? WHERE id = ? AND status = 'ready'"),
    recheck: db.prepare("UPDATE batches SET due_at = ? WHERE channel = ? AND status IN ('held', 'unassigned')"),
    ofRun: db.prepare("SELECT * FROM batches WHERE run = ?"),
    withRun: db.prepare("SELECT id, status, run FROM batches WHERE run IS NOT NULL"),
    begin: db.prepare("UPDATE batches SET status = 'started', missed = ?, missed_since = ? WHERE id = ?"),
    again: db.prepare("UPDATE batches SET status = 'ready', run = NULL, round = round + 1 WHERE id = ?"),
    endRun: db.prepare("DELETE FROM batches WHERE run = ? RETURNING channel, slot, subject, origin"),
    drop: db.prepare("DELETE FROM batches WHERE id = ?"),
    addEvent: db.prepare("INSERT INTO batch_events (batch, bytes, sealed) VALUES (?, ?, ?)"),
    sizes: db.prepare("SELECT id, bytes FROM batch_events WHERE batch = ? ORDER BY id DESC"),
    dropEvent: db.prepare("DELETE FROM batch_events WHERE id = ?"),
    omit: db.prepare("UPDATE batches SET omitted = omitted + ? WHERE id = ?"),
    events: db.prepare("SELECT sealed FROM batch_events WHERE batch = ? ORDER BY id"),
  };
  const plain = ({ id, channel, subject, node, slot, round, bot }: Row): ReadyBatch => ({ id, channel, subject, node, slot, round, ...(bot === null ? {} : { bot }) });
  const eventsIn = (id: string): BatchEvent[] => (rows.events.all(id) as { sealed: Uint8Array }[]).flatMap(({ sealed }) => { const text = seal().open("batch", id, sealed); return text === null ? [] : [JSON.parse(text) as BatchEvent]; });
  const sizes = (id: string) => rows.sizes.all(id) as { id: number; bytes: number }[];

  return {
    /** Adds an event to the subject's batch, or opens one. `passed`: it gives the subject to that destination. */
    add(to: Omit<ReadyBatch, "id" | "round">, waitMs: number, event: BatchEvent, now: number, { origin, passed }: { origin: BatchOrigin; passed: boolean }): Added {
      const open = to.subject === null ? undefined : rows.newest.get(to.channel, to.subject) as Row | undefined;
      const id = open?.id ?? randomUUID(), text = fitted(event), size = Buffer.byteLength(text);
      const due = Math.min(now + waitMs, (open?.first_at ?? now) + Math.max(MAX_WAIT_MS, waitMs));
      const moved = open !== undefined && open.slot !== to.slot;
      if (!open) rows.add.run(id, to.channel, to.subject, to.node, to.slot, due, now);
      else if (open.status === "waiting") rows.move.run(to.node, to.slot, due, 0, id);
      else if (moved) rows.move.run(to.node, to.slot, now + waitMs, 1, id);
      const from = open && ORIGINS.indexOf(open.origin) < ORIGINS.indexOf(origin) ? open.origin : origin;
      rows.mark.run(from, Number(passed || (!moved && open?.passed === 1)), id);
      rows.addEvent.run(id, size, seal().seal("batch", id, text));
      let bytes = 0;
      const past = sizes(id).filter((row, at) => { bytes += row.bytes; return at > 0 && (at >= MAX_BATCH_EVENTS || bytes > MAX_BATCH_BYTES); });
      for (const row of past) rows.dropEvent.run(row.id);
      if (past.length) rows.omit.run(past.length, id);
      return { id, bytes: size, origin: from, due, waits: !open || moved || open.status === "waiting" || open.status === "held", anew: !open || open.status === "held", cancelled: moved ? open.run : null };
    },
    /** Drops what has not started of a subject, or of the whole channel. */
    drop(channel: string, subject?: string): (Pick<Row, "subject" | "node" | "slot" | "run"> & { events: number; since: number })[] {
      const found = (subject === undefined ? rows.ofChannel.all(channel) : rows.open.all(channel, subject)) as unknown as Row[];
      return found.map((row) => {
        // One that went back to wait still owes what its first turn was told the subject missed.
        const events = sizes(row.id).length + row.omitted + (row.missed ?? 0);
        rows.drop.run(row.id);
        return { subject: row.subject, node: row.node, slot: row.slot, events, since: Math.min(row.first_at, row.missed_since ?? row.first_at), run: row.run };
      });
    },
    /** What this run is of, begun or not; null once it ended. */
    ofRun(run: string): Pick<Row, "channel" | "subject" | "slot" | "status"> | null {
      const row = rows.ofRun.get(run) as Pick<Row, "channel" | "subject" | "slot" | "status"> | undefined;
      return row ? { ...row } : null;
    },
    /** The destination whose turn on this subject comes next; null when none waits. */
    upcoming: (channel: string, subject: string): string | null => (rows.open.get(channel, subject) as Row | undefined)?.slot ?? null,
    /** The runs that have a notice of this subject and did not begin. */
    runsToBegin: (channel: string, subject: string): string[] => (rows.open.all(channel, subject) as unknown as Row[]).flatMap(({ status, run }) => (status === "queued" && run !== null ? [run] : [])),
    /** An event from outside does not wait for a limit of those from inside: what they held is looked at again. */
    loosen: (channel: string, subject: string, now: number) => { rows.loosen.run(now, channel, subject); },
    /** How many notices of the channel, and of the slot, may take the room before this one. */
    ahead: (channel: string, slot: string, id: string, until: number) => ({ ...rows.ahead.get(slot, channel, id, until) as { channel: number; slot: number } }),
    due: (now: number) => rows.due.all(now) as unknown as Row[],
    next: () => (rows.next.get() as { at: number | null }).at,
    release: (id: string, now: number, bot: string | null) => { rows.release.run(now, bot, id); },
    hold: (id: string, until: number) => { rows.hold.run(until, id); },
    /** Keeps it until a bot of its group is free, to be looked at again at `until`. */
    unassign: (id: string, now: number, until: number) => { rows.unassign.run(until, now, id); },
    /** How many of a slot wait for a bot. */
    unassigned: (channel: string, slot: string) => (rows.unassigned.get(channel, slot) as { count: number }).count,
    /** Marks those of a slot that wait for a bot as told of: how many wait, or 0 when all were already. */
    tell(channel: string, slot: string): number {
      const { count } = rows.unassigned.get(channel, slot) as { count: number };
      return rows.told.run(channel, slot).changes ? count : 0;
    },
    /** A bot may be free at `at`: those that wait for one are looked at then. False when none does. */
    freed: (at: number) => rows.freed.run(at).changes > 0,
    /** Looks again, now and in the order they came, at those of a slot that wait for a bot. */
    look: (channel: string, slot: string, now: number) => { rows.look.run(now, channel, slot); },
    /** The bots a group gave a batch that has not ended. */
    working: () => (rows.working.all() as { bot: string }[]).map(({ bot }) => bot),
    recheck: (channel: string, now: number) => { rows.recheck.run(now, channel); },
    waitAgain: (run: string, now: number) => rows.waitAgain.run(now, run).changes === 1,
    queued: (id: string, run: string) => rows.assign.run(run, id).changes === 1,
    /** Those let go before the server stopped, which nobody queued. */
    unqueued: () => (rows.ready.all() as unknown as Row[]).map(plain),
    /** Opens a batch, due now, for what a pause kept from a subject; false when it has one already. `given`: what to tell
     * the destination the subject was given to, which never heard of it. */
    open(to: Omit<ReadyBatch, "id" | "round"> & { subject: string }, now: number, given?: BatchEvent): boolean {
      if (rows.open.get(to.channel, to.subject)) return false;
      const id = randomUUID();
      rows.add.run(id, to.channel, to.subject, to.node, to.slot, now, now);
      if (given) {
        const text = fitted(given);
        rows.mark.run("outside", 1, id);
        rows.addEvent.run(id, Buffer.byteLength(text), seal().seal("batch", id, text));
      }
      return true;
    },
    /** What the run's turn is told, the same at each start of it. `begins` is called at the first alone, for what the subject
     * missed: a batch that went back to wait adds what it was told before. */
    start(run: string, begins: (batch: ReadyBatch) => MissedCount | null): { batch: ReadyBatch; events: BatchEvent[]; omitted: number; missed: MissedCount | null } | null {
      const row = rows.ofRun.get(run) as Row | undefined;
      if (!row) return null;
      const before = row.missed === null ? null : { count: row.missed, since: row.missed_since! }, fresh = row.status !== "started" ? begins(plain(row)) : null;
      const missed = before && fresh ? { count: before.count + fresh.count, since: Math.min(before.since, fresh.since) } : before ?? fresh;
      if (row.status !== "started") rows.begin.run(missed?.count ?? null, missed?.since ?? null, row.id);
      const events = eventsIn(row.id);
      const { id, channel, subject, node, slot, round } = row;
      return { batch: { id, channel, subject, node, slot, round }, events, omitted: row.omitted, missed };
    },
    /** What a run that began is about; null before it begins and once it ends. */
    eventsOf(run: string): BatchEvent[] | null {
      const row = rows.ofRun.get(run) as Row | undefined;
      return row?.status === "started" ? eventsIn(row.id) : null;
    },
    endRun(run: string): Pick<Row, "channel" | "slot" | "subject" | "origin"> | null {
      const row = rows.endRun.get(run) as Pick<Row, "channel" | "slot" | "subject" | "origin"> | undefined;
      return row ? { ...row } : null;
    },
    /** Settles what a stop left tied to a run: one that ended, or was read and is gone, takes its batch along; one lost
     * before its turn read it lets the batch go again. Those that ended are answered with, for `endRun`. */
    recover(state: (run: string) => RunState): { run: string; how: RunFinish }[] {
      const over: { run: string; how: RunFinish }[] = [];
      for (const { id, status, run } of rows.withRun.all() as { id: string; status: Status; run: string }[]) {
        const now = state(run);
        if (now === "gone" && status === "queued") rows.again.run(id);
        else if (now === "gone") rows.drop.run(id);
        else if (now !== "live") over.push({ run, how: now });
      }
      return over;
    },
    remove: (id: string) => { rows.drop.run(id); },
    counts: () => rows.counts.all() as { channel: string; events: number }[],
  };
}
