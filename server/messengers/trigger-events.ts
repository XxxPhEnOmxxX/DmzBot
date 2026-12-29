// What a trigger of a channel (2026-12-27-99) waits with until its bot is woken: sealed, joined with what came close to it,
// and known again when the service repeats it.
// Security invariants: what is past the brake is counted and never written; what was said is gone from here once its work
// begins; and who said it is only a reference that holds in that place.
import { randomUUID } from "node:crypto";

import type { MessengerTrigger } from "../identity/messenger-triggers.ts";
import type { MessengerDb } from "./db.ts";

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE, REMEMBERED_MS = 30 * DAY, BRAKE_MS = 10 * MINUTE, TELL_MS = DAY;
/** How long what comes is joined to the first. */
const JOINS_MS = { word: MINUTE, newcomer: 2 * MINUTE, down: 0 } as const;
const PER_WORK = 20, MAX_WAITING = 100;

export type TriggerRule = Pick<MessengerTrigger, "kind" | "perPerson" | "perGroup">;
export interface TriggerNews {
  /** The service's own ids; neither is kept. No sender for a channel that fell. */
  id: string;
  sender: string | null;
  /** When it was said. */
  at: number;
  content: unknown;
}
/** `place`: the conversation it was said in, or the channel that fell. */
export interface TriggerBatch { id: string; trigger: string; place: string }
/** `more`: how many came past the brake or can no longer be read. */
export interface TriggerWork { trigger: string; place: string; contents: { at: number; content: unknown }[]; more: number }
export interface TriggerEventsDeps {
  store: Pick<MessengerDb, "db" | "transaction" | "seal" | "open" | "refOf">;
  /** As it is now; null for one that is no more. */
  ruleOf(trigger: string): TriggerRule | null;
  now?(): number;
}

interface Head extends TriggerBatch { run: string | null; dueAt: number }

export function createTriggerEvents({ store, ruleOf, now = Date.now }: TriggerEventsDeps) {
  const { db, transaction, refOf } = store;
  const bound = (number: number) => `trigger/${number}`;

  /** The oldest unfinished batch of each trigger in each place, which the others there wait for. */
  function heads(): Head[] {
    const seen = new Set<string>();
    return db.prepare("SELECT trigger, place, batch, max(run) AS run, min(received_at) AS first FROM trigger_events WHERE batch IS NOT NULL GROUP BY trigger, place, batch ORDER BY min(number)").all().flatMap((row) => {
      const trigger = String(row.trigger), place = String(row.place), key = JSON.stringify([trigger, place]);
      if (seen.has(key)) return [];
      seen.add(key);
      const rule = ruleOf(trigger);
      return [{ id: String(row.batch), trigger, place, run: row.run as string | null, dueAt: Number(row.first) + (rule ? JOINS_MS[rule.kind] : 0) }];
    });
  }

  /** The batch what comes now goes into: the newest there, while it takes more, or a new one. Never one that began,
   * whatever the clock says: nobody would read it. */
  function batchFor(trigger: string, place: string, joins: number): string {
    const batches = db.prepare("SELECT batch, min(received_at) AS first, count(*) AS size, count(sealed) AS waiting FROM trigger_events WHERE trigger = ? AND place = ? AND batch IS NOT NULL GROUP BY batch ORDER BY min(number)").all(trigger, place), last = batches.at(-1);
    const open = last && last.waiting === last.size && Number(last.size) < PER_WORK && (batches.length > 1 || Number(last.first) + joins > now());
    return open ? String(last.batch) : `mt_${randomUUID()}`;
  }

  function tooMany(trigger: string, place: string, sender: string | null, { perPerson, perGroup }: TriggerRule): boolean {
    const { waiting } = db.prepare("SELECT count(sealed) AS waiting FROM trigger_events WHERE trigger = ? AND place = ?").get(trigger, place)!;
    const { person, all } = db.prepare("SELECT count(iif(sender = ?, 1, NULL)) AS person, count(*) AS 'all' FROM trigger_events WHERE trigger = ? AND place = ? AND received_at > ?").get(sender, trigger, place, now() - BRAKE_MS)!;
    return Number(waiting) >= MAX_WAITING || (perPerson !== null && Number(person) >= perPerson) || (perGroup !== null && Number(all) >= perGroup);
  }

  const clean = () => { db.prepare("DELETE FROM trigger_events WHERE batch IS NULL AND received_at <= ?").run(now() - REMEMBERED_MS); };

  function forget(what: { trigger: string } | { place: string }): void {
    const [column, value] = "trigger" in what ? ["trigger", what.trigger] : ["place", what.place];
    for (const table of ["trigger_events", "trigger_overflow"]) db.prepare(`DELETE FROM ${table} WHERE ${column} = ?`).run(value!);
  }

  return {
    /** Inside the transaction that keeps what it came with, so neither is there without the other. "known": it came
     * before. "dropped": past the brake. */
    add(trigger: string, place: string, { id, sender, at, content }: TriggerNews): "kept" | "known" | "dropped" {
      if (!db.isTransaction) throw new Error("what wakes a trigger is written inside the transaction of what it came with");
      const rule = ruleOf(trigger), ref = refOf(`trigger/${trigger}/${place}`, id), from = sender === null ? null : refOf(`trigger-sender/${place}`, sender);
      if (!rule) return "dropped";
      clean();
      if (db.prepare("SELECT 1 FROM trigger_events WHERE trigger = ? AND place = ? AND ref = ?").get(trigger, place, ref)) return "known";
      // The service may tell of the same person coming in more than once, each time by another id.
      if (rule.kind === "newcomer" && db.prepare("SELECT 1 FROM trigger_events WHERE trigger = ? AND place = ? AND sender = ? AND received_at > ?").get(trigger, place, from, now() - BRAKE_MS)) return "known";
      if (tooMany(trigger, place, from, rule)) {
        db.prepare("INSERT INTO trigger_overflow (trigger, place, count, untold) VALUES (?, ?, 1, 1) ON CONFLICT DO UPDATE SET count = count + 1, untold = untold + 1").run(trigger, place);
        return "dropped";
      }
      const batch = batchFor(trigger, place, JOINS_MS[rule.kind]);
      const number = Number(db.prepare("INSERT INTO trigger_events (trigger, place, ref, sender, at, received_at, batch) VALUES (?, ?, ?, ?, ?, ?, ?)").run(trigger, place, ref, from, at, now(), batch).lastInsertRowid);
      db.prepare("UPDATE trigger_events SET sealed = ? WHERE number = ?").run(store.seal("trigger-event", bound(number), JSON.stringify(content)), number);
      return "kept";
    },

    /** What may be handed to a run now: the same, by the same id, until `queued` says it was. */
    due(): TriggerBatch[] {
      return transaction(() => {
        clean();
        const all = heads(), gone = new Set(all.map(({ trigger }) => trigger).filter((trigger) => !ruleOf(trigger)));
        for (const trigger of gone) forget({ trigger });
        return all.filter(({ trigger, run, dueAt }) => !gone.has(trigger) && run === null && dueAt <= now()).map(({ id, trigger, place }) => ({ id, trigger, place }));
      });
    },
    /** When `due` next has something; null while nothing waits but for a run to end. */
    nextDue(): number | null {
      const times = heads().filter(({ run }) => run === null).map(({ dueAt }) => dueAt);
      return times.length ? Math.min(...times) : null;
    },

    /** Until its work ends; null for any other. */
    batch(id: string): TriggerBatch | null {
      const row = db.prepare("SELECT trigger, place FROM trigger_events WHERE batch = ? LIMIT 1").get(id);
      return row ? { id, trigger: String(row.trigger), place: String(row.place) } : null;
    },
    /** The runs whose end is waited for. */
    running: (): string[] => db.prepare("SELECT DISTINCT run FROM trigger_events WHERE run IS NOT NULL ORDER BY number").all().map(({ run }) => String(run)),

    queued(batch: string, run: string): void { db.prepare("UPDATE trigger_events SET run = ? WHERE batch = ?").run(run, batch); },

    /** What its work is about, read once: from here on only the marks are left. Null when it was read or let go. */
    begin(batch: string): TriggerWork | null {
      return transaction(() => {
        const rows = db.prepare("SELECT number, trigger, place, at, sealed FROM trigger_events WHERE batch = ? AND sealed IS NOT NULL ORDER BY number").all(batch), [first] = rows;
        if (!first) return null;
        const trigger = String(first.trigger), place = String(first.place);
        const contents = rows.flatMap(({ number, at, sealed }) => {
          const opened = store.open("trigger-event", bound(Number(number)), sealed as Uint8Array);
          return opened ? [{ at: Number(at), content: JSON.parse(opened.toString("utf8")) as unknown }] : [];
        });
        const over = Number(db.prepare("SELECT count FROM trigger_overflow WHERE trigger = ? AND place = ?").get(trigger, place)?.count ?? 0);
        db.prepare("UPDATE trigger_events SET sealed = NULL WHERE batch = ?").run(batch);
        db.prepare("UPDATE trigger_overflow SET count = 0 WHERE trigger = ? AND place = ?").run(trigger, place);
        return { trigger, place, contents, more: over + rows.length - contents.length };
      });
    },

    /** However it ended, also before it began. */
    ended(run: string): void { db.prepare("UPDATE trigger_events SET sealed = NULL, batch = NULL, run = NULL WHERE batch IN (SELECT batch FROM trigger_events WHERE run = ?)").run(run); },

    /** Lets go of what has not begun, which stays known. The runs that had it, which are not to start. */
    cancel(what: { batch: string } | { trigger: string } | { place: string }): string[] {
      const [column, value] = "batch" in what ? ["batch", what.batch] : "trigger" in what ? ["trigger", what.trigger] : ["place", what.place];
      return transaction(() => {
        const runs = db.prepare(`SELECT DISTINCT run FROM trigger_events WHERE ${column} = ? AND sealed IS NOT NULL AND run IS NOT NULL`).all(value!).map(({ run }) => String(run));
        db.prepare(`UPDATE trigger_overflow SET count = 0 WHERE (trigger, place) IN (SELECT trigger, place FROM trigger_events WHERE ${column} = ? AND sealed IS NOT NULL)`).run(value!);
        db.prepare(`UPDATE trigger_events SET sealed = NULL, batch = NULL, run = NULL WHERE ${column} = ? AND sealed IS NOT NULL`).run(value!);
        return runs;
      });
    },

    /** How many it took in the last day, and how many came past its brake since its last work. */
    countOf(trigger: string): { day: number; dropped: number } {
      const { day } = db.prepare("SELECT count(*) AS day FROM trigger_events WHERE trigger = ? AND received_at > ?").get(trigger, now() - DAY)!;
      return { day: Number(day), dropped: Number(db.prepare("SELECT ifnull(sum(count), 0) AS dropped FROM trigger_overflow WHERE trigger = ?").get(trigger)!.dropped) };
    },

    /** All there is of a trigger, or of a place, marks and counts too. */
    forget: (what: { trigger: string } | { place: string }): void => transaction(() => forget(what)),

    /** The triggers whose responsible is to be told that something was not kept: each once a day, and each time once. */
    toTell(): string[] {
      return transaction(() => {
        const due = db.prepare("SELECT trigger FROM trigger_overflow GROUP BY trigger HAVING sum(untold) > 0 AND ifnull(max(told), 0) <= ? ORDER BY trigger").all(now() - TELL_MS).map(({ trigger }) => String(trigger));
        for (const trigger of due) db.prepare("UPDATE trigger_overflow SET untold = 0, told = ? WHERE trigger = ?").run(now(), trigger);
        return due;
      });
    },
  };
}
export type TriggerEvents = ReturnType<typeof createTriggerEvents>;
