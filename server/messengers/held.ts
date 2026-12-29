// What waits in the outbox and is not to go yet (spec, sections 5 and 6): it keeps its place, spends no try, and fails
// when its time is over. The one module that opens `held`.
import type { MessengerDb } from "./db.ts";

/** "window": the service takes it once they write again. "confirm": their person has to say the new identity is theirs. */
export type HeldWhy = "window" | "confirm";

export function createHeld({ db }: Pick<MessengerDb, "db">) {
  return {
    hold(out: string, why: HeldWhy, until: number): void {
      db.prepare("INSERT INTO held (out, why, until) VALUES (?, ?, ?) ON CONFLICT (out) DO UPDATE SET why = excluded.why, until = excluded.until").run(out, why, until);
    },
    forget(out: string): void { db.prepare("DELETE FROM held WHERE out = ?").run(out); },
    /** The rows of the outbox held there for this. */
    of(conversation: string, why: HeldWhy): string[] {
      return db.prepare("SELECT h.out FROM held h JOIN outbox o ON o.id = h.out WHERE o.conversation = ? AND h.why = ? ORDER BY o.number").all(conversation, why).map((row) => String(row.out));
    },
    /** Those whose time is over, and for what they were held. */
    due(now: number): { out: string; why: HeldWhy }[] {
      return db.prepare("SELECT h.out, h.why FROM held h JOIN outbox o ON o.id = h.out WHERE h.until <= ? ORDER BY o.number").all(now).map((row) => ({ out: String(row.out), why: row.why as HeldWhy }));
    },
    /** When the next one is over. */
    next: (): number | null => db.prepare("SELECT min(until) AS at FROM held").get()!.at as number | null,
  };
}
