import { chmodSync, closeSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const CHANNELS_DB_FILE = "event-channels.db";
/** A new number for every change of the tables below, or of what a sealed value holds: a file of another is started over. */
const SCHEMA_VERSION = 3;
const SETTLE_EVERY = 4;

/** `ref`, `subject`, `basis`, `summary` and `compared` are keyed references (seal.ts), and every blob is sealed.
 * In subjects, `node` is the step it entered at, `ruled_slot` where the rules last sent an event from outside, and `owner_node` and `owner_slot`
 * the wake step and the destination an event from inside gave it to, with `owner_ruled` what `ruled_slot` was then, for one bot as for a group: `bot` and `slot` say only
 * which bot of a group has it. In batches, `origin` is the strongest of its events ("outside", then "bot", then "server"),
 * and `passed` marks one that gave the subject to another destination. In conversations, `slot` is the
 * destination its last turn was for. In questions, `state` is "open", "due" or "withdrawn";
 * `emissions` counts those of each subject; `signal` in the trail is the origin of one, by its registry name. */
const SCHEMA = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE channels (
  id TEXT PRIMARY KEY, author TEXT NOT NULL, state TEXT NOT NULL, paused_reason TEXT, connected INTEGER NOT NULL DEFAULT 0,
  was_on INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL, secret BLOB, token BLOB, created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE revisions (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, number INTEGER NOT NULL, flow TEXT NOT NULL, slots TEXT NOT NULL,
  log INTEGER NOT NULL, by TEXT NOT NULL, card TEXT, at INTEGER NOT NULL, PRIMARY KEY (channel, number)
) STRICT;
CREATE TABLE subjects (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, ref TEXT NOT NULL, status TEXT NOT NULL, sealed BLOB NOT NULL,
  idle_ms INTEGER, apart INTEGER NOT NULL, last_at INTEGER NOT NULL, bot TEXT, slot TEXT,
  node TEXT NOT NULL, ruled_slot TEXT, owner_node TEXT, owner_slot TEXT, owner_ruled TEXT, PRIMARY KEY (channel, ref)
) STRICT;
CREATE INDEX subjects_last ON subjects(status, last_at);
CREATE TABLE conversations (
  thread TEXT PRIMARY KEY, bot TEXT NOT NULL, channel TEXT NOT NULL, subject TEXT, slot TEXT, author TEXT NOT NULL, ended INTEGER, settled INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX conversations_open ON conversations(channel, subject) WHERE ended IS NULL;
CREATE INDEX conversations_ended ON conversations(ended) WHERE settled = 0;
CREATE TABLE missed (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, subject TEXT NOT NULL, count INTEGER NOT NULL, first_at INTEGER NOT NULL,
  node TEXT NOT NULL, slot TEXT NOT NULL, PRIMARY KEY (channel, subject)
) STRICT;
CREATE TABLE batches (
  id TEXT PRIMARY KEY, channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, subject TEXT, node TEXT NOT NULL, slot TEXT NOT NULL,
  status TEXT NOT NULL, due_at INTEGER NOT NULL, first_at INTEGER NOT NULL, omitted INTEGER NOT NULL DEFAULT 0, run TEXT,
  round INTEGER NOT NULL DEFAULT 0, missed INTEGER, missed_since INTEGER, bot TEXT, unassigned_at INTEGER, told INTEGER NOT NULL DEFAULT 0,
  origin TEXT NOT NULL DEFAULT 'outside', passed INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TABLE members (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, slot TEXT NOT NULL, bot TEXT NOT NULL, last_at INTEGER, PRIMARY KEY (channel, slot, bot)
) STRICT;
CREATE INDEX batches_due ON batches(status, due_at);
CREATE INDEX batches_subject ON batches(channel, subject);
CREATE UNIQUE INDEX batches_run ON batches(run) WHERE run IS NOT NULL;
CREATE TABLE batch_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, batch TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE, bytes INTEGER NOT NULL, sealed BLOB NOT NULL
) STRICT;
CREATE INDEX batch_events_batch ON batch_events(batch);
CREATE TABLE receipts (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, ref TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (channel, ref)
) STRICT;
CREATE INDEX receipts_at ON receipts(at);
CREATE TABLE releases (channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, slot TEXT NOT NULL, subject TEXT, at INTEGER NOT NULL) STRICT;
CREATE INDEX releases_at ON releases(channel, at);
CREATE TABLE emissions (channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, subject TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE INDEX emissions_at ON emissions(channel, subject, at);
CREATE TABLE questions (
  thread TEXT NOT NULL, id TEXT NOT NULL, channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, subject TEXT NOT NULL, slot TEXT NOT NULL,
  bot TEXT NOT NULL, run TEXT, due_at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'open', PRIMARY KEY (thread, id)
) STRICT;
CREATE INDEX questions_subject ON questions(channel, subject);
CREATE TABLE ignored (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, why TEXT NOT NULL, type TEXT NOT NULL, hidden INTEGER NOT NULL, sample TEXT NOT NULL,
  at INTEGER NOT NULL, PRIMARY KEY (channel, why, type, hidden)
) STRICT;
CREATE TABLE samples (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, type TEXT NOT NULL, sample TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (channel, type)
) STRICT;
CREATE TABLE polls (
  channel TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE, every_ms INTEGER NOT NULL, asked_at INTEGER, wait_ms INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0, denied INTEGER NOT NULL DEFAULT 0, basis TEXT, cursor BLOB, read_at INTEGER, summary TEXT, compared_at INTEGER
) STRICT;
CREATE TABLE polled (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, ref TEXT NOT NULL, compared TEXT NOT NULL, seen_at INTEGER NOT NULL, PRIMARY KEY (channel, ref)
) STRICT;
CREATE TABLE call_secrets (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, name TEXT NOT NULL, sealed BLOB NOT NULL, PRIMARY KEY (channel, name)
) STRICT;
CREATE TABLE requests (
  id TEXT PRIMARY KEY, channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, revision INTEGER NOT NULL, kind TEXT NOT NULL,
  asks TEXT NOT NULL, lines TEXT NOT NULL, person TEXT NOT NULL, bot TEXT NOT NULL, thread TEXT NOT NULL, at INTEGER NOT NULL
) STRICT;
CREATE INDEX requests_channel ON requests(channel);
CREATE TABLE trail (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, at INTEGER NOT NULL, effect TEXT NOT NULL,
  why TEXT, signal TEXT, node TEXT, slot TEXT, subject TEXT, bytes INTEGER NOT NULL, count INTEGER NOT NULL
) STRICT;
CREATE INDEX trail_channel ON trail(channel, id);
CREATE INDEX trail_at ON trail(at);
`;

const versionOf = (db: DatabaseSync) => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);

/** Security: what is deleted is overwritten (secure_delete), and `erased` empties the journal that may still hold it. */
export function openChannelsDb(dataDir: string) {
  const file = join(dataDir, CHANNELS_DB_FILE);
  mkdirSync(dataDir, { recursive: true });
  closeSync(openSync(file, "a", 0o600));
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
  let unsettled = 0;
  /** Does not wait for the disk. Only a power cut can undo it, and then with everything written after it: any later
   * `transaction` waits for both. For what can be asked for again, such as a poll's answer. */
  const unhurried = <T>(work: () => T): T => {
    db.exec("PRAGMA synchronous = NORMAL; PRAGMA wal_autocheckpoint = 0");
    unsettled++;
    try { return transaction(work); } finally { db.exec("PRAGMA synchronous = FULL; PRAGMA wal_autocheckpoint = 1000"); }
  };
  /** Moves the journal of `unhurried` work into the file once there is enough of it, and says whether it did. It waits for
   * the disk, so it is a step of its own: SQLite would do it inside some commit, all at once. */
  const settle = (): boolean => {
    if (unsettled < SETTLE_EVERY) return false;
    unsettled = 0;
    db.prepare("PRAGMA wal_checkpoint(PASSIVE)").get();
    return true;
  };
  const erased = (): void => { db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get(); };
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    if (versionOf(db) > SCHEMA_VERSION) throw new Error(`${CHANNELS_DB_FILE} was written by a newer version of DmzBot (schema ${versionOf(db)}, this build knows ${SCHEMA_VERSION}). Update the server before starting it.`);
    // FULL, since a system that got its 202 never sends the event again.
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY");
    const old = versionOf(db);
    if (old < SCHEMA_VERSION) {
      const lost = transaction(() => {
        const channels = old === 0 ? 0 : (db.prepare("SELECT count(*) AS count FROM channels").get() as { count: number }).count;
        if (old !== 0) for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]) db.exec(`DROP TABLE "${name}"`);
        db.exec(`${SCHEMA} PRAGMA user_version = ${SCHEMA_VERSION};`);
        return channels;
      });
      // Nothing of the old file stays in the journal.
      if (old !== 0) { erased(); console.warn(`event channels: ${CHANNELS_DB_FILE} was of an earlier version and was started over; ${lost} channel${lost === 1 ? "" : "s"} lost`); }
    }
    // Added without a new SCHEMA_VERSION, which would start the file over: the group a channel belongs to.
    if (!db.prepare("SELECT 1 FROM pragma_table_info('revisions') WHERE name = 'unit'").get()) db.exec("ALTER TABLE revisions ADD COLUMN unit TEXT");
    // The same: what a bot wrote from a messenger's words, until its author confirms it on the web.
    if (!db.prepare("SELECT 1 FROM pragma_table_info('channels') WHERE name = 'unconfirmed'").get()) db.exec("ALTER TABLE channels ADD COLUMN unconfirmed INTEGER NOT NULL DEFAULT 0");
    // The type, as the flow names it, of the event that ended a conversation's subject; null: something else ended it.
    if (!db.prepare("SELECT 1 FROM pragma_table_info('conversations') WHERE name = 'ended_by'").get()) db.exec("ALTER TABLE conversations ADD COLUMN ended_by TEXT");
    if (!db.prepare("SELECT 1 FROM pragma_table_info('requests') WHERE name = 'unconfirmed'").get()) db.exec("ALTER TABLE requests ADD COLUMN unconfirmed INTEGER NOT NULL DEFAULT 0");
  } catch (error) {
    db.close();
    throw error;
  }
  return { db, transaction, unhurried, settle, erased };
}

export type ChannelsDb = ReturnType<typeof openChannelsDb>;
