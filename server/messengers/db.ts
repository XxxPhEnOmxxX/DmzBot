import { chmodSync, closeSync, existsSync, mkdirSync, openSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { createSeal, MESSENGERS_KEY_FILE, readSeal, type Seal } from "./seal.ts";

export const MESSENGERS_DB_FILE = "messengers.db";
const SCHEMA_VERSION = 15;

/** The operation of the channels; who has access to what is in identity.db. Every `ref` is a keyed reference and every
 * `sealed` a sealed value (seal.ts): the table refuses anything else in their place. `channel`, `bot`, `thread` and `by`
 * are ids of this server.
 * contacts: someone who wrote to a channel, by their id in its identity space; `refused_at` is when they were last told no.
 * conversations: `contact` is who a direct one is with, `owner` the bot that has it, `pending` a group nobody decided on
 * yet, `last_at` when the other side last wrote. inbox: `sealed` goes once the conversation has the message, and `ref`
 * stays to know it again; `batch` is the first `number` of what is being delivered together. outbox: `state` is "waiting", "sending", "sent" or "failed", `why` the reason of a failure,
 * `thread` and `message` where it came from, and `sent_ref` the service's id for it. asks: one open in each conversation,
 * and the others wait. blocks: `why` is "asked" by the person or "admin".
 * refusals: the service turned the account away, and nothing opens that channel until someone connects it again. addresses: what a connection said of its own account.
 * sessions: the parts of a session, whose names tell who someone is, so `kind` and `ref` are references and the name is
 * in `sealed`; one with a `conversation` goes with it, and one past `until` is gone. accounts: which account a channel
 * is of, since when, and what is kept for it. reconfirmed: who said, after the account changed, that they are still they.
 * pauses: a link that answers nobody unknown now, since who answers for it may not (host/messenger-mandate.ts).
 * contact_refs: a passing id a contact was known by before the service said who they are (contact-refs.ts).
 * group_ids: every id of the service that ever pointed to a group, whose conversation has the one it goes by now.
 * group_members: who wrote in a group, by a reference that holds in it alone; `label` is their number there and `sealed` the
 * name they show, and nothing else of them is kept. group_marks: how far a bot read, and the session of its line it has open.
 * group_reads: what the service lets the bot do in it. group_notices: when a channel was last told of groups waiting for a
 * decision, and whether any came since. group_calls: whose each turn in a group is, by the key it was sent with, and in `sealed` the message its answer quotes.
 * `last_at` is null for who never wrote: the bot wrote first. stops: who asked for no more, and until where it holds
 * (`scope`, blocks.ts), by every reference known of them, and nothing here says who. matters: what a conversation a bot started is about, and who asked for it. starts: each time a bot wrote first,
 * which the limits count, also after the contact is forgotten; `fresh` when they had never written. same_texts: the mark of
 * a text sent to someone new. held_links: a link that starts nothing until someone lets it. messages_left: what strangers
 * left for the owner of a personal bot. In outbox, `answering` is when what it answers was received, and `matter` what it is about.
 * trigger_events: what wakes a bot from a channel (trigger-events.ts), where `place` is a conversation or a channel that fell,
 * `batch` goes once its work ended, and `sealed` once it began. trigger_overflow: how many were not kept, since the last work
 * and since who answers for the trigger was told. trigger_lines: a line of a trigger that saw more than its group may, and
 * what showed it. trigger_outages: a channel that fell and is not back.
 * held: a row of the outbox that waits and is not to go yet, until `until`: for the other side to write again ("window"), or
 * for a person to say the new identity is theirs ("confirm"). reminders: when a conversation was told that something waits.
 * group_leaves: a group deleted while its channel was down, which the bot is still to leave (group-leaves.ts).
 * group_blocks: where each message of a group went in the rows of the lines, to take out what is deleted (group-blocks.ts).
 * left_settings: what the owner of a personal bot chose about what strangers leave, and how much was past the limits.
 * left_ignored: whose are not kept (messages-left.ts).
 * provisional: a contact someone who administers the channel registered by hand, whom the service has not told of yet: linked
 * to nobody. contact_phones: whose each registered phone is, by a keyed reference and never the number. */
const REFUSALS = "CREATE TABLE refusals (channel TEXT PRIMARY KEY, why TEXT NOT NULL CHECK (why IN ('banned', 'signed-out', 'credentials', 'in-use', 'unpaired')), at INTEGER NOT NULL) STRICT;";
const ADDRESSES = "CREATE TABLE addresses (channel TEXT PRIMARY KEY, sealed BLOB NOT NULL) STRICT;";
const PAUSES = "CREATE TABLE pauses (link TEXT PRIMARY KEY, why TEXT NOT NULL, at INTEGER NOT NULL) STRICT;";
const GROUPS = `
CREATE TABLE group_ids (
  channel TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), conversation TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, PRIMARY KEY (channel, ref)
) STRICT;
CREATE INDEX group_ids_conversation ON group_ids(conversation);
CREATE TABLE group_members (
  conversation TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, ref TEXT NOT NULL CHECK (length(ref) = 43), label INTEGER NOT NULL,
  sealed BLOB NOT NULL, last_at INTEGER NOT NULL, PRIMARY KEY (conversation, ref), UNIQUE (conversation, label)
) STRICT;
CREATE TABLE group_marks (
  conversation TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, bot TEXT NOT NULL, read_to INTEGER, thread TEXT, opened_at INTEGER, PRIMARY KEY (conversation, bot)
) STRICT;
CREATE TABLE group_reads (
  conversation TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE, reads TEXT NOT NULL CHECK (reads IN ('all', 'mentioned')), writes INTEGER NOT NULL CHECK (writes IN (0, 1))
) STRICT;
CREATE TABLE group_notices (channel TEXT PRIMARY KEY, at INTEGER NOT NULL, owed INTEGER NOT NULL CHECK (owed IN (0, 1))) STRICT;`;
const SESSIONS_GO = `CREATE TRIGGER sessions_conversation AFTER DELETE ON conversations BEGIN
  DELETE FROM sessions WHERE channel = OLD.channel AND conversation = OLD.ref;
END;`;
const SESSIONS = `
CREATE TABLE sessions (
  channel TEXT NOT NULL, kind TEXT NOT NULL CHECK (length(kind) = 43), ref TEXT NOT NULL CHECK (length(ref) = 43),
  conversation TEXT CHECK (length(conversation) = 43), until INTEGER, sealed BLOB NOT NULL, PRIMARY KEY (channel, ref)
) STRICT;
CREATE INDEX sessions_kind ON sessions(channel, kind);
CREATE INDEX sessions_conversation_of ON sessions(channel, conversation) WHERE conversation IS NOT NULL;
CREATE INDEX sessions_until ON sessions(until) WHERE until IS NOT NULL;
${SESSIONS_GO}
CREATE TABLE accounts (channel TEXT PRIMARY KEY, ref TEXT NOT NULL CHECK (length(ref) = 43), changed_at INTEGER NOT NULL, sealed BLOB) STRICT;
CREATE TABLE reconfirmed (
  channel TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), at INTEGER NOT NULL, PRIMARY KEY (channel, ref)
) STRICT;`;
const CONTACTS = `CREATE TABLE contacts (
  id TEXT PRIMARY KEY, channel TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), sealed BLOB NOT NULL,
  first_at INTEGER NOT NULL, last_at INTEGER, refused_at INTEGER, UNIQUE (channel, ref)
) STRICT;`;
const CONVERSATIONS = `CREATE TABLE conversations (
  id TEXT PRIMARY KEY, channel TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), kind TEXT NOT NULL CHECK (kind IN ('direct', 'group')),
  contact TEXT REFERENCES contacts(id) ON DELETE CASCADE, sealed BLOB NOT NULL, owner TEXT, owner_since INTEGER,
  pending INTEGER NOT NULL DEFAULT 0, last_at INTEGER, UNIQUE (channel, ref)
) STRICT;
CREATE INDEX conversations_contact ON conversations(contact);
CREATE INDEX conversations_owner ON conversations(owner);`;
const PASSES = `
ALTER TABLE conversations ADD COLUMN passes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE conversations ADD COLUMN passes_at INTEGER;`;
const CONTACT_REFS = `
CREATE TABLE contact_refs (
  channel TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), contact TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, PRIMARY KEY (channel, ref)
) STRICT;
CREATE INDEX contact_refs_contact ON contact_refs(contact);`;
const GROUP_CALLS = `
CREATE TABLE group_calls (
  key TEXT PRIMARY KEY CHECK (length(key) = 43), conversation TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  who TEXT NOT NULL CHECK (who IN ('person', 'outsider', 'nobody')), person TEXT, at INTEGER NOT NULL, sealed BLOB, CHECK ((who = 'person') = (person IS NOT NULL))
) STRICT;
CREATE INDEX group_calls_conversation ON group_calls(conversation);
CREATE INDEX group_calls_at ON group_calls(at);`;
const STARTS = `
ALTER TABLE outbox ADD COLUMN answering INTEGER;
ALTER TABLE outbox ADD COLUMN matter TEXT;
CREATE TABLE stops (
  scope TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), at INTEGER NOT NULL, PRIMARY KEY (scope, ref)
) STRICT;
CREATE TABLE matters (
  id TEXT PRIMARY KEY, conversation TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, bot TEXT NOT NULL,
  way TEXT NOT NULL CHECK (way IN ('order', 'automation', 'own')), by TEXT, thread TEXT, sealed BLOB NOT NULL,
  opened_at INTEGER NOT NULL, spoke_at INTEGER NOT NULL, owes INTEGER NOT NULL DEFAULT 0 CHECK (owes IN (0, 1)), off_told_at INTEGER, closed_at INTEGER, why TEXT
) STRICT;
CREATE INDEX matters_conversation ON matters(conversation);
CREATE INDEX matters_open ON matters(spoke_at) WHERE closed_at IS NULL;
CREATE TABLE starts (
  id TEXT PRIMARY KEY, channel TEXT NOT NULL, link TEXT NOT NULL, contact TEXT REFERENCES contacts(id) ON DELETE SET NULL, matter TEXT REFERENCES matters(id) ON DELETE SET NULL,
  way TEXT NOT NULL CHECK (way IN ('order', 'automation', 'own')), by TEXT, out TEXT, fresh INTEGER NOT NULL CHECK (fresh IN (0, 1)), at INTEGER NOT NULL
, left_as TEXT CHECK (left_as IN ('free', 'template', 'none'))) STRICT;
CREATE INDEX starts_contact ON starts(contact, at);
CREATE INDEX starts_matter ON starts(matter);
CREATE INDEX starts_link ON starts(link, at);
CREATE TABLE same_texts (link TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), start TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (link, ref, start)) STRICT;
CREATE INDEX same_texts_at ON same_texts(at);
CREATE TABLE held_links (link TEXT PRIMARY KEY, why TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE TABLE messages_left (
  number INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), sealed BLOB NOT NULL, at INTEGER NOT NULL, told_at INTEGER
) STRICT;
CREATE INDEX messages_left_from ON messages_left(channel, ref);
CREATE INDEX messages_left_at ON messages_left(at);`;
const TRIGGERS = `
CREATE TABLE trigger_events (
  number INTEGER PRIMARY KEY AUTOINCREMENT, trigger TEXT NOT NULL, place TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), sender TEXT CHECK (length(sender) = 43),
  at INTEGER NOT NULL, received_at INTEGER NOT NULL, batch TEXT, run TEXT, sealed BLOB, UNIQUE (trigger, place, ref)
) STRICT;
CREATE INDEX trigger_events_batch ON trigger_events(batch) WHERE batch IS NOT NULL;
CREATE INDEX trigger_events_run ON trigger_events(run) WHERE run IS NOT NULL;
CREATE INDEX trigger_events_place ON trigger_events(place);
CREATE INDEX trigger_events_received ON trigger_events(received_at);
CREATE TABLE trigger_overflow (
  trigger TEXT NOT NULL, place TEXT NOT NULL, count INTEGER NOT NULL, untold INTEGER NOT NULL, told INTEGER, PRIMARY KEY (trigger, place)
) STRICT;
CREATE TABLE trigger_lines (line TEXT PRIMARY KEY, saw TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE TABLE trigger_outages (channel TEXT PRIMARY KEY, why TEXT NOT NULL, at INTEGER NOT NULL) STRICT;`;
const LEAVES = "CREATE TABLE group_leaves (channel TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), sealed BLOB NOT NULL, left_at INTEGER, PRIMARY KEY (channel, ref)) STRICT;";
const BLOCKS = `
CREATE TABLE group_blocks (
  conversation TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, ref TEXT NOT NULL CHECK (length(ref) = 43), thread TEXT NOT NULL,
  send_id TEXT NOT NULL, position INTEGER NOT NULL, quoted INTEGER NOT NULL CHECK (quoted IN (0, 1)), at INTEGER NOT NULL,
  PRIMARY KEY (conversation, ref, thread, send_id, position, quoted)
) STRICT;
CREATE INDEX group_blocks_thread ON group_blocks(thread);
ALTER TABLE conversations ADD COLUMN bot_was_leaving INTEGER NOT NULL DEFAULT 0 CHECK (bot_was_leaving IN (0, 1));`;
const LEFT = `
CREATE TABLE left_settings (
  channel TEXT PRIMARY KEY, off INTEGER NOT NULL DEFAULT 0 CHECK (off IN (0, 1)), every INTEGER, excess INTEGER NOT NULL DEFAULT 0, excess_at INTEGER
) STRICT;
CREATE TABLE left_ignored (channel TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), at INTEGER NOT NULL, PRIMARY KEY (channel, ref)) STRICT;`;
const REGISTERED = `
CREATE TABLE provisional (contact TEXT PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE, by TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE TABLE contact_phones (
  channel TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), contact TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, PRIMARY KEY (channel, ref)
) STRICT;`;
const HELD = `
CREATE TABLE held (
  out TEXT PRIMARY KEY REFERENCES outbox(id) ON DELETE CASCADE, why TEXT NOT NULL CHECK (why IN ('window', 'confirm')), until INTEGER NOT NULL
) STRICT;
CREATE TABLE reminders (conversation TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE, at INTEGER NOT NULL) STRICT;`;
const SCHEMA = `
CREATE TABLE meta (key TEXT PRIMARY KEY, sealed BLOB NOT NULL) STRICT;
${CONTACTS}
${CONVERSATIONS}
CREATE TABLE inbox (
  number INTEGER PRIMARY KEY AUTOINCREMENT, conversation TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  ref TEXT NOT NULL CHECK (length(ref) = 43), at INTEGER NOT NULL, received_at INTEGER NOT NULL, batch INTEGER, sealed BLOB, UNIQUE (conversation, ref)
) STRICT;
CREATE INDEX inbox_waiting ON inbox(conversation, number) WHERE sealed IS NOT NULL;
CREATE INDEX inbox_received ON inbox(received_at);
CREATE TABLE outbox (
  number INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, conversation TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL, bot TEXT, person TEXT, thread TEXT, message TEXT,
  state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'sending', 'sent', 'failed')), attempts INTEGER NOT NULL DEFAULT 0,
  why TEXT, sent_ref TEXT CHECK (length(sent_ref) = 43), created_at INTEGER NOT NULL, due_at INTEGER NOT NULL, settled_at INTEGER, sealed BLOB
) STRICT;
CREATE INDEX outbox_due ON outbox(due_at) WHERE state IN ('waiting', 'sending');
CREATE INDEX outbox_conversation ON outbox(conversation, number);
CREATE TABLE asks (
  number INTEGER PRIMARY KEY AUTOINCREMENT, thread TEXT NOT NULL, request TEXT NOT NULL,
  conversation TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, bot TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'open')), at INTEGER NOT NULL, due_at INTEGER, sealed BLOB NOT NULL, UNIQUE (thread, request)
) STRICT;
CREATE UNIQUE INDEX asks_open ON asks(conversation) WHERE state = 'open';
CREATE INDEX asks_conversation ON asks(conversation, number);
CREATE TABLE blocks (
  channel TEXT NOT NULL, ref TEXT NOT NULL CHECK (length(ref) = 43), why TEXT NOT NULL CHECK (why IN ('asked', 'admin')), by TEXT, at INTEGER NOT NULL,
  PRIMARY KEY (channel, ref, why)
) STRICT;
CREATE TABLE secrets (channel TEXT NOT NULL, name TEXT NOT NULL, sealed BLOB NOT NULL, PRIMARY KEY (channel, name)) STRICT;
CREATE TABLE cursors (channel TEXT PRIMARY KEY, sealed BLOB NOT NULL) STRICT;
${REFUSALS}
${ADDRESSES}
${SESSIONS}
${PAUSES}
${GROUPS}
${STARTS}
${PASSES}
${CONTACT_REFS}
${GROUP_CALLS}
${TRIGGERS}
${HELD}
${LEAVES}
${BLOCKS}
${LEFT}
${REGISTERED}
`;
const KEY_CHECK = "key";

const versionOf = (db: DatabaseSync) => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);

/** Version 1 to 2 (2026-12-27-94) brought `addresses`, and 2 to 3 (2026-12-27-95) the sessions and the accounts, both with
 * more reasons in `refusals`, which only a new table takes. 3 to 4 (2026-12-27-84) brought `pauses`, and 4 to 5 (2026-12-27-96) what is kept of a group.
 * 5 to 6 (2026-12-27-97) brought what a bot starts, contacts who never wrote, and who asked for no more in a table of its own: from before,
 * all that is known is the channel it was asked on. 6 to 7 (2026-12-27-84) brought how often bots passed a conversation on,
 * 7 to 8 (2026-12-27-95) the ids a contact was known by before, 8 to 9 (2026-12-27-96) whose each turn in a group is,
 * 9 to 10 (2026-12-27-99) what wakes a bot from a channel, 10 to 11 (2026-12-27-98) what waits to be let out,
 * 11 to 12 (2026-12-27-96) the groups still to be left, 12 to 13 (2026-12-27-96) where each message of a group went
 * and whether its bot left while being authorized, 13 to 14 (2026-12-27-97) what the owner of a personal bot chose about
 * what strangers leave, and how a start reached someone who never wrote (`starts.left_as`), and 14 to 15 (2026-12-27-98)
 * who was registered by hand.
 * One step for each version, with the tables of that version. */
function migrate(db: DatabaseSync, from: number): void {
  if (from < 2) db.exec(ADDRESSES);
  if (from < 3) {
    const had = db.prepare("SELECT channel, why, at FROM refusals").all();
    db.exec(`DROP TABLE refusals; ${REFUSALS} ${SESSIONS}`);
    const keep = db.prepare("INSERT INTO refusals (channel, why, at) VALUES (?, ?, ?)");
    for (const { channel, why, at } of had) keep.run(channel!, why!, at!);
  }
  if (from < 4) db.exec(PAUSES);
  if (from < 5) db.exec(`${GROUPS} INSERT INTO group_ids (channel, ref, conversation) SELECT channel, ref, id FROM conversations WHERE kind = 'group';`);
  if (from < 6) {
    // Nothing goes with a table that is dropped: the references are not followed meanwhile (openMessengers).
    for (const [name, made] of [["contacts", CONTACTS], ["conversations", CONVERSATIONS]] as const) {
      db.exec(`CREATE TEMP TABLE kept AS SELECT * FROM ${name}; DROP TABLE ${name}; ${made} INSERT INTO ${name} SELECT * FROM kept; DROP TABLE kept;`);
    }
    db.exec(`${SESSIONS_GO} ${STARTS}
      INSERT INTO stops (scope, ref, at) SELECT 'channel/' || channel, ref, at FROM blocks WHERE why = 'asked';
      DELETE FROM blocks WHERE why = 'asked';`);
  }
  if (from < 7) db.exec(PASSES);
  if (from < 8) db.exec(CONTACT_REFS);
  if (from < 9) db.exec(GROUP_CALLS);
  if (from < 10) db.exec(TRIGGERS);
  if (from < 11) db.exec(HELD);
  if (from < 12) db.exec(LEAVES);
  if (from < 13) db.exec(BLOCKS);
  if (from < 14) db.exec(LEFT);
  // A database from before 6 has just had `starts` made, with the column.
  if (from >= 6 && from < 14) db.exec("ALTER TABLE starts ADD COLUMN left_as TEXT CHECK (left_as IN ('free', 'template', 'none'))");
  if (from < 15) db.exec(REGISTERED);
}

/** Written beside its place and moved there whole, so a file in place that has no tables is damage, not a first start. */
function create(file: string, seal: Seal): void {
  const born = `${file}.new`;
  for (const left of [born, `${born}-journal`]) rmSync(left, { force: true });
  closeSync(openSync(born, "wx", 0o600));
  const db = new DatabaseSync(born);
  try {
    db.exec(`BEGIN; ${SCHEMA} PRAGMA user_version = ${SCHEMA_VERSION};`);
    db.prepare("INSERT INTO meta (key, sealed) VALUES (?, ?)").run(KEY_CHECK, seal.seal("key-check", KEY_CHECK, KEY_CHECK));
    db.exec("COMMIT");
  } finally { db.close(); }
  renameSync(born, file);
}

const keyLost = `Restore ${MESSENGERS_KEY_FILE} and ${MESSENGERS_DB_FILE} from the same backup. Without that key every channel has to be connected again and every person linked again, starting from a data folder with neither file.`;

/** Security invariant: a database that cannot be read, is of a newer version or has lost its key is refused and left as
 * it is. Started over, it would forget who asked not to be written to, and messages received and not yet delivered.
 * What is deleted is overwritten (secure_delete). */
export function openMessengers(dataDir: string) {
  const file = join(dataDir, MESSENGERS_DB_FILE), keyThere = existsSync(join(dataDir, MESSENGERS_KEY_FILE));
  mkdirSync(dataDir, { recursive: true });
  const first = !existsSync(file);
  const seal = first && !keyThere ? createSeal(dataDir) : readSeal(dataDir);
  if (!seal) throw new Error(`${MESSENGERS_KEY_FILE}, the key of the messengers, is missing or damaged. Nothing was changed. ${keyLost}`);
  if (first) {
    // SQLite would lay a journal left behind over the new file.
    if (existsSync(`${file}-wal`)) throw new Error(`${MESSENGERS_DB_FILE} is gone, but its journal (${MESSENGERS_DB_FILE}-wal) is still there. Nothing was changed: restore both from a backup before starting the channels.`);
    create(file, seal);
  }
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
  try {
    let version: number, check: { sealed: Uint8Array } | undefined;
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      version = versionOf(db);
      if (version === 0) throw new Error("it has no tables");
      if (version <= SCHEMA_VERSION) check = db.prepare("SELECT sealed FROM meta WHERE key = ?").get(KEY_CHECK) as typeof check;
    } catch (error) {
      throw new Error(`${MESSENGERS_DB_FILE} could not be read (${error instanceof Error ? error.message : String(error)}). It was left as it is: restore it from a backup before starting the channels.`, { cause: error });
    }
    if (version > SCHEMA_VERSION) throw new Error(`${MESSENGERS_DB_FILE} was written by a newer version of DmzBot (schema ${version}, this build knows ${SCHEMA_VERSION}). Update the server before starting it.`);
    if (!check || !seal.open("key-check", KEY_CHECK, check.sealed)) throw new Error(`${MESSENGERS_KEY_FILE} is not the key ${MESSENGERS_DB_FILE} was sealed with. Nothing was changed. ${keyLost}`);
    // FULL, since a service that was told a message is stored never sends it again.
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = OFF; PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY");
    if (version < SCHEMA_VERSION) try {
      transaction(() => { migrate(db, version); db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`); });
    } catch (error) {
      throw new Error(`${MESSENGERS_DB_FILE} could not be brought to this version of DmzBot (${error instanceof Error ? error.message : String(error)}). What it holds was left as it was.`, { cause: error });
    }
    db.exec("PRAGMA foreign_keys = ON");
  } catch (error) {
    db.close();
    throw error;
  }
  return { db, transaction, ...seal, close: (): void => { if (db.isOpen) db.close(); } };
}

export type MessengerDb = ReturnType<typeof openMessengers>;
