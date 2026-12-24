// The questions of a channel's bots that nobody answered yet, each with the time it is withdrawn at. They are kept here and
// not only in the conversation, so a stop at any point loses neither the end of the wait nor the event it makes. Privacy:
// which question and where, never its words.
import type { DatabaseSync } from "node:sqlite";

/** `id`: of its card, one in a conversation; `slot`: the destination that asked, so that waking another gives the subject
 * to it; `run`: the one that asked and still waits, null when its turn ended well before the card. */
export interface OpenQuestion { thread: string; id: string; channel: string; subject: string; slot: string; bot: string; run: string | null; dueAt: number }

/** Its channel is on and its subject is not in a person's hands. */
export const QUESTION_RUNS = "EXISTS (SELECT 1 FROM channels WHERE channels.id = questions.channel AND channels.state = 'on') AND NOT EXISTS (SELECT 1 FROM subjects WHERE subjects.channel = questions.channel AND subjects.ref = questions.subject AND subjects.status = 'silenced')";
const COLUMNS = "thread, id, channel, subject, slot, bot, run, due_at AS dueAt";

export function questionRows(db: DatabaseSync) {
  const rows = {
    add: db.prepare("INSERT INTO questions (thread, id, channel, subject, slot, bot, run, due_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (thread, id) DO NOTHING"),
    of: db.prepare(`SELECT ${COLUMNS} FROM questions WHERE thread = ? ORDER BY rowid`),
    due: db.prepare(`UPDATE questions SET state = 'due' WHERE state = 'open' AND due_at <= ? AND ${QUESTION_RUNS}`),
    withdrawn: db.prepare(`SELECT ${COLUMNS} FROM questions WHERE state = 'withdrawn' ORDER BY due_at, rowid`),
    up: db.prepare(`SELECT ${COLUMNS} FROM questions WHERE state = 'due' AND ${QUESTION_RUNS} ORDER BY due_at, rowid`),
    next: db.prepare(`SELECT min(due_at) AS at FROM questions WHERE state = 'open' AND ${QUESTION_RUNS}`),
    withdraw: db.prepare("UPDATE questions SET state = 'withdrawn' WHERE channel = ? AND subject = ?"),
    withdrawRun: db.prepare("UPDATE questions SET state = 'withdrawn' WHERE run = ? AND (state = 'open' OR ?)"),
    drop: db.prepare("DELETE FROM questions WHERE thread = ? AND id = ?"),
  };
  const plain = (found: unknown[]) => (found as OpenQuestion[]).map((row) => ({ ...row }));
  return {
    /** What the host uses. */
    door: {
      /** Once for each: asked again, its time does not change. */
      open({ thread, id, channel, subject, slot, bot, run, dueAt }: OpenQuestion): void { rows.add.run(thread, id, channel, subject, slot, bot, run, dueAt); },
      of: (thread: string): OpenQuestion[] => plain(rows.of.all(thread)),
      /** Those whose time is up, marked so before anything else is done about them, and those a stop left marked. Each is
       * asked for again until `expire` or `drop` settles it. One marked
       * before a pause or a silence waits for its end: `next` does not tell of it, so ask when either ends. */
      take(now: number): OpenQuestion[] { rows.due.run(now); return plain(rows.up.all()); },
      /** Those to take out of the conversation with no event: their subject is elsewhere or closed, or their turn failed.
       * One whose `run` still waits on it keeps the subject's next turns from starting: that run is stopped too, which is no failure. */
      withdrawn: (): OpenQuestion[] => plain(rows.withdrawn.all()),
      next: (): number | null => (rows.next.get() as { at: number | null }).at,
      /** Answered, or taken out. False when it was not there. */
      drop: (thread: string, id: string): boolean => rows.drop.run(thread, id).changes > 0,
    },
    withdraw(channel: string, subject: string): void { rows.withdraw.run(channel, subject); },
    /** A turn stopped because the question's time was up leaves it due; one that failed first is told of as a failure alone. */
    withdrawRun(run: string, how: "failed" | "interrupted"): void { rows.withdrawRun.run(run, Number(how === "failed")); },
  };
}

export type SubjectQuestions = ReturnType<typeof questionRows>["door"];
