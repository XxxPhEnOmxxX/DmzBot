// What a deleted conversation leaves in runtime.db: nothing. The record of a run quotes who asked, and so does that of all
// the work handed on from it, so both go in one transaction. Work that owes the conversation no answer goes on: until it
// ends, only its own rows stay, with what was asked of it, and `forgotten` names them so that any end finds them, also
// after a restart. So does the row of work done in the conversation, while whoever asked for it elsewhere has not ended.
import type { RuntimeStore } from "./store.ts";
import { isTerminal } from "./tree.ts";
import type { Assignment } from "./types.ts";

/** A row that ended waits this long for its report, which reads it. */
const REPORT_MS = 60 * 60_000;

const BELOW = `WITH RECURSIVE below(id) AS (SELECT value FROM json_each(?1)
  UNION SELECT a.id FROM assignments a JOIN below b ON a.parent_id = b.id) SELECT id FROM below`;

export function openForget(store: RuntimeStore) {
  const { db } = store;
  db.exec("CREATE TABLE IF NOT EXISTS forgotten (id TEXT PRIMARY KEY) WITHOUT ROWID");
  const statements = {
    ofThread: db.prepare("SELECT id FROM assignments WHERE requester_thread_id = ?1 OR assignee_thread_id = ?1"),
    below: db.prepare(BELOW),
    mark: db.prepare("INSERT OR IGNORE INTO forgotten (id) VALUES (?)"),
    marked: db.prepare("SELECT id FROM forgotten"),
    inboxOf: db.prepare("DELETE FROM inbox WHERE owner_thread_id = ?"),
    remove: ["DELETE FROM assignment_events WHERE assignment_id = ?", "DELETE FROM inbox WHERE assignment_id = ?", "DELETE FROM assignments WHERE id = ?", "DELETE FROM forgotten WHERE id = ?"].map((sql) => db.prepare(sql)),
    events: db.prepare("DELETE FROM assignment_events WHERE assignment_id = ?"),
  };
  /** Security invariant: what is deleted is overwritten, and the journal that may still hold it is emptied. One that a
   * reader keeps, or that a dead server left, is emptied at the next look. */
  let journal = true;
  function emptyJournal(): void {
    try {
      const row = db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get() as { busy?: number } | undefined;
      journal = row?.busy === 1;
    } catch { journal = true; }
  }

  const ids = (rows: unknown[]): string[] => (rows as { id: string }[]).map(({ id }) => id);
  const below = (tops: readonly string[]): Assignment[] => ids(statements.below.all(JSON.stringify(tops))).flatMap((id) => store.get(id) ?? []);
  const remove = (id: string): void => { for (const one of statements.remove) one.run(id); };
  const withoutOrigin = ({ quote: _quote, ref: _ref, onBehalfOf: _name, ...origin }: Assignment["origin"]): Assignment["origin"] => origin;

  /** One that ended and still has work under it: what that work needs of it, and no words. */
  function emptied(a: Assignment, threads: ReadonlySet<string>): Assignment {
    const { threadId } = a.assignee.destination, { threadId: asker, ...requester } = a.requester;
    return {
      id: a.id, rootId: a.rootId, ...(a.parentId === undefined ? {} : { parentId: a.parentId }), depth: a.depth, origin: withoutOrigin(a.origin),
      requester: { ...requester, ...(asker === undefined || threads.has(asker) ? {} : { threadId: asker }) },
      assignee: threads.has(threadId) ? { botId: a.assignee.botId, destination: { kind: "standing_thread", threadId: "" } } : a.assignee,
      mode: a.mode, reply: a.reply, brief: "", status: a.status, ...(a.outcome === undefined ? {} : { outcome: a.outcome }), level: a.level, levelSource: a.levelSource,
      executions: a.executions, restarts: a.restarts, createdAt: a.createdAt, lastActivityAt: a.lastActivityAt, ...(a.finishedAt === undefined ? {} : { finishedAt: a.finishedAt }),
      result: "", ...(a.reportedAt === undefined ? {} : { reportedAt: a.reportedAt }), rework: a.rework, ...(a.budgets === undefined ? {} : { budgets: a.budgets }), version: a.version,
    };
  }

  /** These rows and those they were handed on from. */
  function withThoseAbove(going: readonly Assignment[], rows: readonly Assignment[]): Set<string> {
    const byId = new Map(rows.map((row) => [row.id, row])), stay = new Set<string>();
    for (const row of going) for (let one: Assignment | undefined = row; one && !stay.has(one.id); one = one.parentId === undefined ? undefined : byId.get(one.parentId)) stay.add(one.id);
    return stay;
  }

  /** Whoever asked, in a conversation that stays, has not ended: by this row they are told how it ended, and the runtime
   * resumes them if they wait for it. */
  function asked(row: Assignment, rows: readonly Assignment[]): boolean {
    const asker = row.parentId === undefined || rows.some(({ id }) => id === row.parentId) ? undefined : store.get(row.parentId);
    return asker !== undefined && !isTerminal(asker);
  }

  function reduce(rows: readonly Assignment[], threads: ReadonlySet<string>): void {
    const theirs = new Set(rows.filter((row) => isTerminal(row) && asked(row, rows)).map(({ id }) => id));
    const stay = withThoseAbove(rows.filter((row) => !isTerminal(row) || theirs.has(row.id)), rows);
    for (const row of rows) {
      if (!stay.has(row.id)) { remove(row.id); continue; }
      statements.mark.run(row.id);
      if (theirs.has(row.id)) {
        // What they asked is theirs. How it was done is not, nor the answer: the host withholds one whose conversation is gone.
        statements.events.run(row.id);
        const why = row.status === "cancelled" && row.outcomeDetail !== undefined ? { outcomeDetail: row.outcomeDetail } : {};
        store.update({ ...emptied(row, threads), brief: row.brief, ...why }, { kind: "reported", at: row.reportedAt ?? row.lastActivityAt, detail: "reported" });
        continue;
      }
      if (isTerminal(row)) { empty(row, threads); continue; }
      const { threadId: asker, ...requester } = row.requester;
      store.update({ ...row, origin: withoutOrigin(row.origin), requester: asker === undefined || threads.has(asker) ? requester : row.requester });
    }
  }
  function empty(row: Assignment, threads: ReadonlySet<string>): void {
    statements.events.run(row.id);
    store.update(emptied(row, threads));
  }

  return {
    /** Whose work was handed on from these conversations, however far. */
    from: (threads: readonly string[]): Assignment[] => below(threads.flatMap((thread) => ids(statements.ofThread.all(thread)))),

    /** `along`: what goes in the same transaction. */
    forget(threads: readonly string[], along: () => void): void {
      store.transaction(() => {
        reduce(below(threads.flatMap((thread) => ids(statements.ofThread.all(thread)))), new Set(threads));
        for (const thread of threads) statements.inboxOf.run(thread);
        along();
      });
      store.dropRead();
      emptyJournal();
    },

    /** What went on has ended: its rows go too. One with work still going on under it loses its words now. */
    sweep(now: number): void {
      const marked = ids(statements.marked.all());
      if (marked.length) {
        const rows = below(marked), reported = (row: Assignment) => row.reportedAt !== undefined || now - (row.finishedAt ?? 0) >= REPORT_MS;
        const theirs = new Set(rows.filter((row) => isTerminal(row) && asked(row, rows)).map(({ id }) => id));
        const stay = withThoseAbove(rows.filter((row) => !isTerminal(row) || !reported(row) || theirs.has(row.id)), rows);
        const over = [...new Set([...marked, ...rows.map(({ id }) => id)])].filter((id) => !stay.has(id));
        const spent = rows.filter((row) => stay.has(row.id) && !theirs.has(row.id) && isTerminal(row) && reported(row) && row.brief !== "");
        if (over.length || spent.length) {
          store.transaction(() => { for (const id of over) remove(id); for (const row of spent) empty(row, new Set()); });
          store.dropRead();
          journal = true;
        }
      }
      if (journal) emptyJournal();
    },
  };
}
export type Forget = ReturnType<typeof openForget>;
