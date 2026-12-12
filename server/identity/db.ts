// Server mode's identity database, <data>/identity.db (ADR 0005). Local mode never opens it.
import { chmodSync, closeSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { noteWrite } from "../request-context.ts";

export const IDENTITY_SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE people (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  state TEXT NOT NULL CHECK (state IN ('invited', 'active', 'disabled')),
  mfa_exception TEXT NOT NULL DEFAULT 'follow' CHECK (mfa_exception IN ('follow', 'always', 'never')),
  language TEXT NOT NULL DEFAULT 'en',
  must_change_password INTEGER NOT NULL DEFAULT 0,
  sensitive_blocked_until INTEGER,
  last_sign_in_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX people_one_owner ON people (role) WHERE role = 'owner';
CREATE TABLE passwords (
  person_id TEXT PRIMARY KEY REFERENCES people (id),
  hash TEXT NOT NULL,
  changed_at INTEGER NOT NULL
);
CREATE TABLE links (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('invite', 'reset', 'unlock', 'email-confirm', 'setup')),
  person_id TEXT NOT NULL REFERENCES people (id),
  token_hash TEXT NOT NULL UNIQUE,
  new_email TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX links_person ON links (person_id, kind);
CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  cookie_hash TEXT NOT NULL,
  label TEXT NOT NULL,
  platform TEXT NOT NULL,
  ip_prefix TEXT,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  UNIQUE (person_id, cookie_hash)
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  device_id TEXT REFERENCES devices (id),
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL,
  verified INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  max_expires_at INTEGER NOT NULL,
  reauth_at INTEGER,
  sensitive_blocked_until INTEGER,
  ended_at INTEGER,
  end_reason TEXT
);
CREATE INDEX sessions_person ON sessions (person_id, ended_at);
CREATE TABLE challenges (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  purpose TEXT NOT NULL CHECK (purpose IN ('sign-in', 'reauth', 'setup')),
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sends INTEGER NOT NULL DEFAULT 1,
  sent_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  device_hash TEXT,
  session_id TEXT,
  used_at INTEGER
);
CREATE INDEX challenges_person ON challenges (person_id, purpose);
CREATE TABLE script_tokens (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  scopes TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX script_tokens_person ON script_tokens (person_id, revoked_at);
CREATE TABLE throttles (
  key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL,
  window_started_at INTEGER NOT NULL,
  last_failure_at INTEGER NOT NULL,
  blocked_until INTEGER
);
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE audit (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  actor TEXT NOT NULL,
  event TEXT NOT NULL,
  target TEXT,
  ip_prefix TEXT,
  details TEXT NOT NULL,
  previous_hash TEXT NOT NULL,
  hash TEXT NOT NULL
);
`;

/** Runs `fn` in one BEGIN IMMEDIATE transaction, or inside the one already open. `fn` must be synchronous. */
export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

const schemaVersion = (db: DatabaseSync): number => Number(db.prepare("PRAGMA user_version").get()!.user_version);

/** Has every changing statement of `db` ask whether the request at hand may write. */
function guardWrites(db: DatabaseSync): void {
  const prepare = db.prepare.bind(db);
  db.prepare = (sql: string) => {
    const statement = prepare(sql);
    if (!/^\s*(?:insert|update|delete|replace)\b/i.test(sql)) return statement;
    const what = `identity.db ${sql.trim().replace(/\s+/g, " ").slice(0, 60)}`;
    for (const name of ["run", "get", "all"] as const) {
      const step = statement[name].bind(statement) as (...args: unknown[]) => unknown;
      statement[name] = ((...args: unknown[]) => {
        noteWrite(what);
        return step(...args);
      }) as never;
    }
    return statement;
  };
}

/** Opens or creates identity.db. Throws with the reason when the file cannot be read or a newer build wrote it. */
export function openIdentityDb(dataDir: string): DatabaseSync {
  const file = join(dataDir, "identity.db");
  mkdirSync(dataDir, { recursive: true });
  closeSync(openSync(file, "a", 0o600));
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  try {
    let version: number;
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      version = schemaVersion(db);
    } catch (error) {
      throw new Error(`identity.db could not be read (${file}): ${error instanceof Error ? error.message : String(error)}`);
    }
    if (version > IDENTITY_SCHEMA_VERSION) {
      throw new Error(`identity.db was written by a newer version of DmzBot (schema ${version}, this build knows ${IDENTITY_SCHEMA_VERSION}). Update the server before starting it.`);
    }
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA foreign_keys = ON");
    // Read again under the write lock: `dmzbot owner create` may open the same new file at the same moment.
    withTransaction(db, () => {
      if (schemaVersion(db) !== 0) return;
      db.exec(SCHEMA);
      db.exec(`PRAGMA user_version = ${IDENTITY_SCHEMA_VERSION}`);
    });
    guardWrites(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
