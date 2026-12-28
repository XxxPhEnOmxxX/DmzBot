import { chmodSync, closeSync, existsSync, mkdirSync, openSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const WORK_LINES_DB_FILE = "work-lines.db";
const SCHEMA_VERSION = 1;

/** `ref` is the key as its channel already keyed it (event-channels/seal.ts), a person's or a room's id, or null for a line
 * of one session alone. `label` comes from the configuration, never from an event. In sessions, `came_from` is the session
 * that passed the conversation on, and `to_line` the line one that was handed over went to. `line_events` holds no content,
 * and outlives its line. */
const SCHEMA = `
CREATE TABLE lines (
  id TEXT PRIMARY KEY, bot TEXT NOT NULL, origin TEXT NOT NULL, source TEXT NOT NULL, ref TEXT, label TEXT, created_at INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX lines_key ON lines(bot, origin, source, ref) WHERE ref IS NOT NULL;
CREATE INDEX lines_bot ON lines(bot);
CREATE TABLE sessions (
  thread TEXT PRIMARY KEY, line TEXT NOT NULL REFERENCES lines(id) ON DELETE CASCADE, came_from TEXT, opened_at INTEGER NOT NULL,
  ended_at INTEGER, outcome TEXT, to_line TEXT
) STRICT;
CREATE INDEX sessions_line ON sessions(line);
CREATE TABLE line_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, line TEXT NOT NULL, bot TEXT NOT NULL, thread TEXT, kind TEXT NOT NULL, actor TEXT, to_line TEXT, at INTEGER NOT NULL
) STRICT;
CREATE INDEX line_events_bot ON line_events(bot, at);
CREATE INDEX line_events_line ON line_events(line, id);
`;
/** The short state of each session (session-state.ts): what its conversation holds in short, so it goes with it. `words` is
 * JSON. Added without a new SCHEMA_VERSION, since a build that does not know it works on. */
const STATES = `
CREATE TABLE IF NOT EXISTS states (
  thread TEXT PRIMARY KEY REFERENCES sessions(thread) ON DELETE CASCADE, status TEXT NOT NULL, blocked TEXT, stale INTEGER NOT NULL DEFAULT 0,
  words TEXT NOT NULL DEFAULT '{"goal":"","done":[],"pending":[]}', at INTEGER NOT NULL
) STRICT;
`;
/** What holds a line from turns of its own (hold.ts). `taken_by` is a person's key. */
const HOLDS = `
CREATE TABLE IF NOT EXISTS holds (
  line TEXT PRIMARY KEY REFERENCES lines(id) ON DELETE CASCADE, paused_at INTEGER, taken_by TEXT, taken_at INTEGER
) STRICT;
`;

/** Work handed on from a line into a conversation that is no session of it: a room's, or one that was there before. Kept
 * by the work, since such a conversation holds more than that. */
const HANDED = `
CREATE TABLE IF NOT EXISTS handed_into (
  root_line TEXT NOT NULL, thread TEXT NOT NULL, work TEXT NOT NULL, room INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (root_line, thread, work)
) STRICT;
CREATE INDEX IF NOT EXISTS handed_into_thread ON handed_into(thread);
`;

const versionOf = (db: DatabaseSync) => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);

/** Written beside its place and moved there whole, so a file in place that has no lines table is damage, not a first start. */
function create(file: string): void {
  const born = `${file}.new`;
  for (const left of [born, `${born}-journal`]) rmSync(left, { force: true });
  closeSync(openSync(born, "wx", 0o600));
  const db = new DatabaseSync(born);
  try { db.exec(`BEGIN; ${SCHEMA} PRAGMA user_version = ${SCHEMA_VERSION}; COMMIT;`); } finally { db.close(); }
  renameSync(born, file);
}

/** Security invariant: a file that cannot be read, or is of a newer version, is refused and left as it is. Started over,
 * every key would get a new line, and the memory of each would be lost without a word. */
export function openWorkLinesDb(dataDir: string) {
  const file = join(dataDir, WORK_LINES_DB_FILE);
  mkdirSync(dataDir, { recursive: true });
  if (!existsSync(file)) create(file);
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  const transaction = <T>(work: () => T): T => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw error;
    }
  };
  let version: number;
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    version = versionOf(db);
    if (version === 0) throw new Error("it has no lines table");
  } catch (error) {
    db.close();
    throw new Error(`${WORK_LINES_DB_FILE} could not be read (${error instanceof Error ? error.message : String(error)}). It was left as it is: restore it from a backup before starting the work of channels.`, { cause: error });
  }
  if (version > SCHEMA_VERSION) {
    db.close();
    throw new Error(`${WORK_LINES_DB_FILE} was written by a newer version of DmzBot (schema ${version}, this build knows ${SCHEMA_VERSION}). Update the server before starting it.`);
  }
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY");
  db.exec(STATES + HOLDS + HANDED);
  // By where the line's last message came in (reply-route.ts). Added the same way.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('lines') WHERE name = 'arrived_by'").get()) db.exec("ALTER TABLE lines ADD COLUMN arrived_by TEXT");
  // When it was last paused, taken over or let go: a session of it is not quiet before its time from then (host/line-idle.ts).
  if (!db.prepare("SELECT 1 FROM pragma_table_info('lines') WHERE name = 'held_at'").get()) db.exec("ALTER TABLE lines ADD COLUMN held_at INTEGER");
  // What a line was, for when it is gone: an event outlives it.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('line_events') WHERE name = 'origin'").get()) db.exec("ALTER TABLE line_events ADD COLUMN origin TEXT; ALTER TABLE line_events ADD COLUMN label TEXT");
  // The line where work handed on to this conversation entered (handed-on.ts). No reference: it is told also of one that is gone.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('sessions') WHERE name = 'root_line'").get()) db.exec("ALTER TABLE sessions ADD COLUMN root_line TEXT");
  db.exec("CREATE INDEX IF NOT EXISTS sessions_root ON sessions(root_line) WHERE root_line IS NOT NULL");
  return { db, transaction };
}
