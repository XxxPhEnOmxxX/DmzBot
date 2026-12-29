// What is deleted from messages.db, or written over, leaves its files as well. The text goes with the deletion: its pages
// are overwritten (secure_delete) and the journal is emptied. Its words go soon after. FTS5 only marks them as gone, and
// they stay in the file until the index is put together again; its own `secure-delete` takes them at once, but holds the
// server for seconds per conversation. So the index is put together here, in short steps, with the server at work between.
import type { DatabaseSync } from "node:sqlite";

const INDEXES = [
  { name: "messages_fts", table: "messages" },
  { name: "memory_fts", table: "memory_files" },
] as const;
type IndexName = (typeof INDEXES)[number]["name"];

/** Nobody wrote for this long: a new pass begins, and then each step goes on. */
const START_MS = 1_000, QUIET_MS = 200;
/** Whoever writes without a pause delays it by no more than this. From then on a step waits several times what it took. */
const PATIENCE_MS = 60_000;
/** Routine lines, drafts and cards change their text all day. For those alone the index is put together a tenth of the time
 * at most; a deletion does not wait for that. */
const restOf = (tookMs: number) => tookMs * 9;
const RETRY_MS = 1_000, FAILED_MS = 60_000;
const STEP_PAGES = 16;

/** Security invariant: `words_to_forget` names the index and nothing of what was deleted. It is written with the deletion
 * itself, so a server that dies in between leaves it for the next one. */
export function ensureForgetting(db: DatabaseSync): void {
  db.exec("PRAGMA secure_delete = ON; CREATE TABLE IF NOT EXISTS words_to_forget (search_index TEXT PRIMARY KEY, times INTEGER NOT NULL) WITHOUT ROWID");
  for (const { name, table } of INDEXES) {
    const old = "coalesce(old.search_text, old.text, '')";
    const mark = `INSERT INTO words_to_forget (search_index, times) VALUES ('${name}', 1) ON CONFLICT (search_index) DO UPDATE SET times = times + 1;`;
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS ${name}_forget_ad AFTER DELETE ON ${table} WHEN ${old} <> '' BEGIN ${mark} END;
      -- An answer that grows keeps its words.
      CREATE TRIGGER IF NOT EXISTS ${name}_forget_au AFTER UPDATE ON ${table}
        WHEN substr(coalesce(new.search_text, new.text, ''), 1, length(${old})) <> ${old} BEGIN ${mark} END;
    `);
  }
}

/** False when a reader keeps the journal, which is not waited for. */
function emptyJournal(db: DatabaseSync): boolean {
  db.exec("PRAGMA busy_timeout = 0");
  try { return (db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get() as { busy: number }).busy === 0; } catch { return false; } finally { db.exec("PRAGMA busy_timeout = 5000"); }
}

const rest = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms).unref(); });

/** `current`: the database open now; null when it was closed, which ends the pass until another is open. */
export function createForgetting(current: () => DatabaseSync | null, { log = console.warn, patienceMs = PATIENCE_MS, restOf: restsFor = restOf }: { log?: (line: string) => void; patienceMs?: number; restOf?: (tookMs: number) => number } = {}) {
  let passing = false, wroteAt = 0, notBefore = 0, deletion = false;

  /** Until nobody wrote for `ms`, or the patience ended. */
  async function quiet(ms: number, until: number): Promise<void> {
    for (;;) {
      const now = performance.now(), left = Math.min(wroteAt + ms, until) - now;
      if (left <= 0) return;
      await rest(left);
    }
  }

  async function putTogether(db: DatabaseSync, name: IndexName, until: number): Promise<void> {
    const merge = db.prepare(`INSERT INTO ${name}(${name}, rank) VALUES ('merge', ?)`), changes = db.prepare("SELECT total_changes() AS n");
    const count = () => (changes.get() as { n: number }).n;
    /** False when there was nothing left to do, which FTS5 tells by fewer than two changes. */
    async function step(pages: number): Promise<boolean> {
      await quiet(QUIET_MS, until);
      if (current() !== db) return false;
      const before = count(), at = performance.now();
      merge.run(pages);
      const took = performance.now() - at, more = count() - before >= 2;
      await rest(performance.now() < until ? took : took * 4);
      return more;
    }
    // What was under way ends first: joined to it, a later deletion would leave its words behind.
    while (await step(STEP_PAGES));
    // Negative: every part of the index into one, which is what drops the words.
    if (await step(-STEP_PAGES)) while (await step(STEP_PAGES));
  }

  async function pass(): Promise<void> {
    await quiet(START_MS, performance.now() + patienceMs);
    for (let db = current(); db; db = current()) {
      const due = db.prepare("SELECT search_index AS name, times FROM words_to_forget").all() as { name: IndexName; times: number }[];
      if (!due.length) break;
      if (!deletion && performance.now() < notBefore) { await rest(Math.min(notBefore - performance.now(), RETRY_MS)); continue; }
      deletion = false;
      const from = performance.now(), until = performance.now() + patienceMs;
      for (const { name } of due) await putTogether(db, name, until);
      if (current() !== db) continue;
      if (!emptyJournal(db)) { deletion = true; await rest(RETRY_MS); continue; }
      // Deleted meanwhile: it stays marked, and the index is put together once more.
      for (const { name, times } of due) db.prepare("DELETE FROM words_to_forget WHERE search_index = ? AND times = ?").run(name, times);
      notBefore = performance.now() + restsFor(performance.now() - from);
    }
    // Here, and not once the promise is seen to end: a write in between begins the next pass.
    passing = false;
  }

  function wrote(): void {
    wroteAt = performance.now();
    if (passing) return;
    passing = true;
    const db = current();
    pass().catch(async (error: unknown) => {
      if (current() === db) {
        // The mark stays, so nothing is given up.
        log(`messages.db: the words of what was deleted could not be taken out of the search yet (${error instanceof Error ? error.message : "unknown"})`);
        await rest(FAILED_MS);
      }
      passing = false;
      deletion = true;
      if (current()) wrote();
    });
  }

  return {
    /** After each write, and once the database is open. */
    wrote,
    /** After a deletion is committed. */
    deleted(db: DatabaseSync): void { emptyJournal(db); deletion = true; wrote(); },
  };
}

/** What holds words of a conversation besides its rows: the notices about it, the answers kept for a send that comes again
 * (their keys start with "<threadId>:", and ";" is the character after ":") and a send that was settled. */
export function deleteCopies(connection: DatabaseSync, threadIds: readonly string[]): void {
  const statements = ["DELETE FROM notification_log WHERE thread_id = ?1", "DELETE FROM chat_followups WHERE thread_id = ?1 AND status <> 'pending'", "DELETE FROM command_receipts WHERE key >= ?1 || ':' AND key < ?1 || ';'"].map((sql) => connection.prepare(sql));
  for (const id of threadIds) for (const statement of statements) statement.run(id);
}
