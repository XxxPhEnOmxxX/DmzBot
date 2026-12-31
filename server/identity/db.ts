// Server mode's identity database, <data>/identity.db (ADR 0005). Local mode never opens it.
import { chmodSync, closeSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { EVERYDAY_PERMISSIONS, PERMISSIONS } from "../../shared/identity/permissions.ts";
import { noteWrite } from "../request-context.ts";

export const IDENTITY_SCHEMA_VERSION = 21;

/** The schema of version 1, as the 07 shipped it. A new file is born with it and then migrated like an old one. */
export const SCHEMA_V1 = `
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

const begun = new WeakMap<DatabaseSync, number>();
/** What tells one state of the open transaction from another: which transaction it is, and how much was written by now. */
export const transactionMark = (db: DatabaseSync): string => `${begun.get(db) ?? 0}:${String(db.prepare("SELECT total_changes() AS n").get()!.n)}`;
/** Runs `fn` in one BEGIN IMMEDIATE transaction, or inside the one already open. `fn` must be synchronous. */
export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec("BEGIN IMMEDIATE");
  begun.set(db, (begun.get(db) ?? 0) + 1);
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

/** Version 1 to 2 (2026-12-12-08): profiles and their permissions, one profile per person, permissions on script tokens.
 * Additive: `people.role` stays and keeps marking the owner. */
function migrateToV2(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('owner', 'admin', 'member', 'custom')),
  name TEXT NOT NULL,
  requires_code INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX profiles_name ON profiles (lower(name)) WHERE name <> '';
CREATE TABLE profile_permissions (
  profile_id TEXT NOT NULL REFERENCES profiles (id),
  permission TEXT NOT NULL,
  PRIMARY KEY (profile_id, permission)
);
ALTER TABLE people ADD COLUMN profile_id TEXT REFERENCES profiles (id);
ALTER TABLE script_tokens ADD COLUMN permissions TEXT NOT NULL DEFAULT '';
`);
  const membersAskForCode = db.prepare("SELECT value FROM settings WHERE key = 'mfa_for_members'").get()?.value === "1";
  const now = Date.now();
  const insert = db.prepare("INSERT INTO profiles (id, kind, name, requires_code, created_at, updated_at) VALUES (?, ?, '', ?, ?, ?)");
  insert.run("owner", "owner", 1, now, now);
  insert.run("admin", "admin", 1, now, now);
  insert.run("member", "member", membersAskForCode ? 1 : 0, now, now);
  const grant = db.prepare("INSERT INTO profile_permissions (profile_id, permission) VALUES (?, ?)");
  for (const permission of PERMISSIONS) grant.run("admin", permission);
  for (const permission of EVERYDAY_PERMISSIONS) {
    if (permission !== "webhooks.create" && permission !== "publish.create") grant.run("member", permission);
  }
  db.exec("UPDATE people SET profile_id = role");
}

/** Version 2 to 3 (2026-12-17-42): the operator credential of `dmzbot team apply|export`, short-lived and kept as a hash. Additive. */
function migrateToV3(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE operator_credentials (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ended_at INTEGER
);
`);
}

/** Version 3 to 4 (2026-12-13-14, ADR 0023): the links between agents, a kind and an id at each end. Additive. */
function migrateToV4(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE agent_links (
  id TEXT PRIMARY KEY,
  pair_id TEXT,
  from_kind TEXT NOT NULL CHECK (from_kind IN ('bot', 'person', 'group', 'external')),
  from_id TEXT NOT NULL,
  from_scope TEXT CHECK (from_scope IN ('people', 'bots-coordinator', 'bots-all')),
  to_kind TEXT NOT NULL CHECK (to_kind IN ('bot', 'person', 'group', 'external')),
  to_id TEXT NOT NULL,
  to_scope TEXT CHECK (to_scope IN ('people', 'bots-coordinator', 'bots-all')),
  can TEXT NOT NULL CHECK (can <> ''),
  mode TEXT NOT NULL DEFAULT 'requester' CHECK (mode IN ('requester', 'granted')),
  released TEXT NOT NULL DEFAULT '{}',
  max_rounds INTEGER CHECK (max_rounds > 0),
  expires_at INTEGER,
  state TEXT NOT NULL CHECK (state IN ('pending', 'active', 'ended')),
  requested_by TEXT NOT NULL REFERENCES people (id),
  granted_by TEXT REFERENCES people (id),
  granted_at INTEGER,
  admin_by TEXT REFERENCES people (id),
  admin_at INTEGER,
  from_paused_by TEXT REFERENCES people (id),
  to_paused_by TEXT REFERENCES people (id),
  ended_by TEXT REFERENCES people (id),
  ended_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK ((from_kind = 'group') = (from_scope IS NOT NULL)),
  CHECK ((to_kind = 'group') = (to_scope IS NOT NULL)),
  CHECK (NOT (from_kind = to_kind AND from_id = to_id AND from_scope IS to_scope)),
  CHECK (mode = 'granted' OR released = '{}'),
  CHECK (state <> 'active' OR (granted_by IS NOT NULL AND granted_at IS NOT NULL)),
  CHECK ((state = 'ended') = (ended_at IS NOT NULL))
);
CREATE UNIQUE INDEX agent_links_live ON agent_links (from_kind, from_id, ifnull(from_scope, ''), to_kind, to_id, ifnull(to_scope, '')) WHERE state <> 'ended';
CREATE INDEX agent_links_from ON agent_links (from_kind, from_id);
CREATE INDEX agent_links_to ON agent_links (to_kind, to_id);
`);
}

/** Version 5 to 6 (2026-12-14-28, ADR 0021): `mandate.own`, held by every profile from the start and by every new one,
 * until someone takes it off. Additive. */
function migrateToV6(db: DatabaseSync): void {
  db.exec(`
INSERT OR IGNORE INTO profile_permissions (profile_id, permission) SELECT id, 'mandate.own' FROM profiles;
CREATE TRIGGER IF NOT EXISTS profiles_own_agent AFTER INSERT ON profiles BEGIN
  INSERT OR IGNORE INTO profile_permissions (profile_id, permission) VALUES (NEW.id, 'mandate.own');
END;
`);
}

/** Version 6 to 7 (2026-12-13-12, ADR 0025): which bots may use each resource of the company. No row is no.
 * Additive. The kinds of target are not fixed here, so that groups join without rebuilding the table. */
function migrateToV7(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS resource_grants (
  resource TEXT NOT NULL CHECK (resource <> ''),
  target TEXT NOT NULL CHECK (target <> ''),
  granted_by TEXT NOT NULL,
  granted_at INTEGER NOT NULL,
  PRIMARY KEY (resource, target)
);
`);
}

/** The operators of each bot (ADR 0034). A bot lives outside this file, so its id is no foreign key. */
function migrateToV8(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS bot_operators (
  bot_id TEXT NOT NULL CHECK (bot_id <> ''),
  operator TEXT NOT NULL CHECK (operator <> ''),
  granted_by TEXT NOT NULL,
  granted_at INTEGER NOT NULL,
  PRIMARY KEY (bot_id, operator)
);
`);
}

/** Version 8 to 9 (2026-12-27-85): where each node of the Studio was arranged, and the changes made to the structure with
 * what undoes each. Additive. `operations` and `undo` never hold a context's or an instruction's text. */
function migrateToV9(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS org_layout (
  node TEXT PRIMARY KEY CHECK (node <> ''),
  parent TEXT NOT NULL CHECK (parent <> ''),
  side TEXT CHECK (side IN ('left', 'right')),
  rank INTEGER NOT NULL,
  "by" TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS org_layout_parent ON org_layout (parent, rank);
CREATE TABLE IF NOT EXISTS org_changes (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  "by" TEXT NOT NULL,
  via TEXT NOT NULL CHECK (via <> ''),
  bot_id TEXT,
  operations TEXT NOT NULL,
  undo TEXT,
  org_version INTEGER NOT NULL,
  undone_at INTEGER,
  undone_by TEXT,
  CHECK ((undone_at IS NULL) = (undone_by IS NULL))
);
CREATE INDEX IF NOT EXISTS org_changes_at ON org_changes (at);
`);
}

/** Version 9 to 10 (2026-12-27-84, ADR 0035): the channels people talk to bots through, the bots linked to each, whose
 * identity at a service is whose, the codes that prove it, and whose e-mail was ever proven. Additive.
 * messenger_links: `bot_id` null is the own bot of whoever writes, and `mandate_by` who answers for the strangers it takes.
 * messenger_people: one identity, by its keyed reference in its space, is one person's; `sealed` is what the service
 * tells of it (server/messengers/seal.ts). messenger_codes: `code_ref` never is the code, and `sender_*` is who sent it. */
function migrateToV10(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS messenger_channels (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind <> ''),
  name TEXT NOT NULL CHECK (name <> ''),
  place TEXT NOT NULL CHECK (place IN ('company', 'unit', 'bot')),
  place_id TEXT,
  owner TEXT REFERENCES people (id),
  settings TEXT NOT NULL DEFAULT '{}',
  is_on INTEGER NOT NULL DEFAULT 0 CHECK (is_on IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK ((place = 'company') = (place_id IS NULL)),
  CHECK ((place = 'bot') = (owner IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS messenger_channels_owner ON messenger_channels (owner);
CREATE TABLE IF NOT EXISTS messenger_links (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL REFERENCES messenger_channels (id) ON DELETE CASCADE,
  bot_id TEXT CHECK (bot_id <> ''),
  permissions TEXT NOT NULL,
  strangers INTEGER NOT NULL DEFAULT 0 CHECK (strangers IN (0, 1)),
  mandate TEXT,
  mandate_by TEXT,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK ((mandate IS NULL) = (mandate_by IS NULL)),
  CHECK (strangers = 0 OR (mandate IS NOT NULL AND bot_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS messenger_links_target ON messenger_links (channel, ifnull(bot_id, ''));
CREATE UNIQUE INDEX IF NOT EXISTS messenger_links_default ON messenger_links (channel) WHERE is_default = 1;
CREATE INDEX IF NOT EXISTS messenger_links_bot ON messenger_links (bot_id);
CREATE TABLE IF NOT EXISTS messenger_people (
  id TEXT PRIMARY KEY,
  space TEXT NOT NULL CHECK (space <> ''),
  ref TEXT NOT NULL CHECK (length(ref) = 43),
  person_id TEXT NOT NULL REFERENCES people (id),
  sealed BLOB,
  how TEXT NOT NULL CHECK (how IN ('code', 'invite', 'hand')),
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (space, ref)
);
CREATE INDEX IF NOT EXISTS messenger_people_person ON messenger_people (person_id);
CREATE TABLE IF NOT EXISTS messenger_codes (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('link', 'invite', 'email')),
  person_id TEXT NOT NULL REFERENCES people (id),
  channel TEXT REFERENCES messenger_channels (id) ON DELETE CASCADE,
  bot_id TEXT,
  code_ref TEXT NOT NULL CHECK (code_ref <> ''),
  attempts INTEGER NOT NULL DEFAULT 0,
  sender_space TEXT,
  sender_ref TEXT CHECK (length(sender_ref) = 43),
  sender_sealed BLOB,
  offered_at INTEGER,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  CHECK ((kind = 'email') = (channel IS NULL)),
  CHECK ((sender_ref IS NULL) = (sender_space IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS messenger_codes_live ON messenger_codes (channel, code_ref) WHERE used_at IS NULL;
CREATE INDEX IF NOT EXISTS messenger_codes_person ON messenger_codes (person_id, kind);
CREATE TABLE IF NOT EXISTS person_email_proofs (
  person_id TEXT PRIMARY KEY REFERENCES people (id),
  email TEXT NOT NULL,
  how TEXT NOT NULL CHECK (how IN ('sign-in', 'invite', 'code')),
  at INTEGER NOT NULL
);
`);
}

/** Version 10 to 11 (2026-12-27-81, ADR 0036): the resource bot of a group and how it gives out its demands. Additive. */
function migrateToV11(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS org_unit_work (
  unit_id TEXT PRIMARY KEY REFERENCES org_units (id),
  resource_bot_id TEXT CHECK (resource_bot_id <> ''),
  resource_person_id TEXT REFERENCES people (id) ON DELETE SET NULL,
  pick TEXT NOT NULL DEFAULT 'load' CHECK (pick IN ('load', 'order', 'type')),
  types TEXT NOT NULL DEFAULT '[]'
);
`);
}

/** Version 11 to 12 (2026-12-27-96, ADR 0035): what was decided about each group of a messenger. Additive.
 * messenger_groups: `conversation` is the channels' own id of the group, never the service's, and a group with no row was
 * never decided on. messenger_group_tools: `reads` is the list of reading tools that was on the screen when the connection
 * was marked. */
function migrateToV12(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS messenger_groups (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL REFERENCES messenger_channels (id) ON DELETE CASCADE,
  conversation TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL CHECK (state IN ('pending', 'active', 'stopped', 'refused', 'out')),
  mode TEXT CHECK (mode IN ('called', 'follows', 'acts')),
  reads_since INTEGER,
  batch_size INTEGER NOT NULL DEFAULT 50 CHECK (batch_size > 0),
  batch_minutes INTEGER NOT NULL DEFAULT 30 CHECK (batch_minutes > 0),
  initiative_paused_at INTEGER,
  responsible TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (state <> 'active' OR (mode IS NOT NULL AND responsible IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS messenger_groups_channel ON messenger_groups (channel);
CREATE TABLE IF NOT EXISTS messenger_group_bots (
  group_id TEXT NOT NULL REFERENCES messenger_groups (id) ON DELETE CASCADE,
  bot TEXT NOT NULL CHECK (bot <> ''),
  main INTEGER NOT NULL DEFAULT 0 CHECK (main IN (0, 1)),
  PRIMARY KEY (group_id, bot)
);
CREATE UNIQUE INDEX IF NOT EXISTS messenger_group_bots_main ON messenger_group_bots (group_id) WHERE main = 1;
CREATE TABLE IF NOT EXISTS messenger_group_tools (
  group_id TEXT NOT NULL,
  bot TEXT NOT NULL,
  connection TEXT NOT NULL CHECK (connection <> ''),
  mark TEXT NOT NULL CHECK (mark IN ('act', 'read-act')),
  reads TEXT NOT NULL,
  PRIMARY KEY (group_id, bot, connection),
  FOREIGN KEY (group_id, bot) REFERENCES messenger_group_bots (group_id, bot) ON DELETE CASCADE
);
`);
}

/** The administrative permissions as they stood before `org.manage`: whoever held all of them runs the server. */
const ADMINISTRATIVE_BEFORE_V5 = [
  "people.manage", "profiles.manage", "security.manage", "audit.view", "agents.network", "providers.manage",
  "connectors.manage", "usage.manage", "server.manage", "bots.manage", "bots.trust",
];

/** Version 4 to 5 (2026-12-13-11, ADR 0014): the groups, their people and coordinators, and `org.manage`. Additive.
 * A group is a `unit` in code: `group` is already the room. */
function migrateToV5(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE org_units (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES org_units (id),
  name TEXT NOT NULL CHECK (name <> ''),
  label TEXT NOT NULL DEFAULT '',
  default_level TEXT NOT NULL DEFAULT 'chat' CHECK (default_level IN ('view', 'chat')),
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX org_units_parent ON org_units (parent_id);
CREATE UNIQUE INDEX org_units_name ON org_units (ifnull(parent_id, ''), lower(name)) WHERE archived_at IS NULL;
CREATE TABLE org_unit_people (
  unit_id TEXT NOT NULL REFERENCES org_units (id),
  person_id TEXT NOT NULL REFERENCES people (id),
  role TEXT NOT NULL CHECK (role IN ('member', 'responsible')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (unit_id, person_id)
);
CREATE INDEX org_unit_people_person ON org_unit_people (person_id);
CREATE TABLE org_coordinators (
  unit_id TEXT PRIMARY KEY REFERENCES org_units (id),
  bot_id TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE org_version (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL
);
INSERT INTO org_version (id, version) VALUES (1, 0);
`);
  db.exec("INSERT OR IGNORE INTO profile_permissions (profile_id, permission) SELECT id, 'org.manage' FROM profiles WHERE id = 'admin'");
  db.prepare(`INSERT OR IGNORE INTO profile_permissions (profile_id, permission)
    SELECT profile_id, 'org.manage' FROM profile_permissions WHERE permission IN (${ADMINISTRATIVE_BEFORE_V5.map(() => "?").join(", ")})
    GROUP BY profile_id HAVING count(*) = ?`).run(...ADMINISTRATIVE_BEFORE_V5, ADMINISTRATIVE_BEFORE_V5.length);
}

/** Version 12 to 13 (2026-12-27-82): after how many hours with nothing said a conversation of a link ends. Null: the
 * server's own (shared/idle-hours.ts); 0: never. */
function migrateToV13(db: DatabaseSync): void {
  if (db.prepare("SELECT 1 FROM pragma_table_info('messenger_links') WHERE name = 'idle_hours'").get()) return;
  db.exec("ALTER TABLE messenger_links ADD COLUMN idle_hours INTEGER CHECK (idle_hours BETWEEN 0 AND 8760)");
}

/** Version 13 to 14 (2026-12-27-97): who may have a bot start a conversation by a link, as `StartRule` in JSON. Null: nobody
 * said (messengers/start-rule.ts). */
function migrateToV14(db: DatabaseSync): void {
  if (db.prepare("SELECT 1 FROM pragma_table_info('messenger_links') WHERE name = 'start_rule'").get()) return;
  db.exec("ALTER TABLE messenger_links ADD COLUMN start_rule TEXT");
}

/** Version 14 to 15 (2026-12-27-88, ADR 0038): a group still being put together; whether a link was agreed between its two
 * sides or made by the administration, by whom, and whose the conversation that answers it is; and what each change to the
 * structure touched, as it left it. Additive: what was there reads as working and agreed. */
function migrateToV15(db: DatabaseSync): void {
  const add = (table: string, column: string, kind: string) => {
    if (!db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name = ?").get(table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${kind}`);
  };
  add("org_units", "assembling", "INTEGER NOT NULL DEFAULT 0 CHECK (assembling IN (0, 1))");
  add("agent_links", "origin", "TEXT NOT NULL DEFAULT 'agreed' CHECK (origin IN ('agreed', 'administration'))");
  add("agent_links", "made_by", "TEXT REFERENCES people (id) CHECK ((origin = 'administration') = (made_by IS NOT NULL))");
  add("agent_links", "reader_id", "TEXT REFERENCES people (id)");
  add("org_changes", "touched", "TEXT NOT NULL DEFAULT '[]'");
}

/** Version 15 to 16 (2026-12-27-90): what was asked for a person as they were invited, and how each part of it went
 * (identity/arrivals.ts). Additive. */
function migrateToV16(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS person_arrivals (
  person_id TEXT PRIMARY KEY REFERENCES people (id),
  unit_id TEXT REFERENCES org_units (id),
  role TEXT CHECK (role IN ('member', 'responsible')),
  unit_state TEXT CHECK (unit_state <> ''),
  "by" TEXT NOT NULL REFERENCES people (id),
  created_at INTEGER NOT NULL,
  CHECK ((unit_id IS NULL) = (role IS NULL)),
  CHECK ((unit_id IS NULL) = (unit_state IS NULL))
);
CREATE TABLE IF NOT EXISTS person_arrival_channels (
  person_id TEXT NOT NULL REFERENCES person_arrivals (person_id) ON DELETE CASCADE,
  channel TEXT NOT NULL REFERENCES messenger_channels (id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state <> ''),
  PRIMARY KEY (person_id, channel)
);
CREATE INDEX IF NOT EXISTS person_arrival_channels_channel ON person_arrival_channels (channel);
`);
}

/** Version 16 to 17 (2026-12-27-99, ADR 0021): what wakes a bot from a channel with nobody calling it, and in which groups
 * (identity/messenger-triggers.ts). Additive. `per_person` and `per_group`: how many it takes in ten minutes. */
function migrateToV17(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS messenger_triggers (
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL REFERENCES messenger_links (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('word', 'newcomer', 'down')),
  name TEXT NOT NULL CHECK (name <> ''),
  words TEXT,
  per_person INTEGER CHECK (per_person > 0),
  per_group INTEGER CHECK (per_group > 0),
  instructions TEXT NOT NULL CHECK (instructions <> ''),
  created_by TEXT NOT NULL CHECK (created_by <> ''),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  paused_reason TEXT CHECK (paused_reason <> ''),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK ((kind = 'word') = (words IS NOT NULL)),
  CHECK ((kind = 'down') = (per_person IS NULL)),
  CHECK ((kind = 'down') = (per_group IS NULL)),
  CHECK (enabled = 0 OR paused_reason IS NULL)
);
CREATE INDEX IF NOT EXISTS messenger_triggers_link ON messenger_triggers (link_id);
CREATE TABLE IF NOT EXISTS messenger_trigger_groups (
  trigger_id TEXT NOT NULL REFERENCES messenger_triggers (id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES messenger_groups (id) ON DELETE CASCADE,
  PRIMARY KEY (trigger_id, group_id)
);
CREATE INDEX IF NOT EXISTS messenger_trigger_groups_group ON messenger_trigger_groups (group_id);
`);
}

/** Version 17 to 18 (2026-12-27-98, ADR 0021). Additive.
 * messenger_renames: an identity the service says is now another, and is of a person who has not yet said yes to it.
 * messenger_templates: which messages approved by the service the bots of a channel may use, as they were seen when turned
 * on; `text_mark` tells a text that changed since, and `reminder` marks the one that says something waits. */
function migrateToV18(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS messenger_renames (
  space TEXT NOT NULL,
  from_ref TEXT NOT NULL CHECK (length(from_ref) = 43),
  to_ref TEXT NOT NULL CHECK (length(to_ref) = 43),
  person_id TEXT NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  sealed BLOB NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (space, to_ref)
);
CREATE INDEX IF NOT EXISTS messenger_renames_from ON messenger_renames (space, from_ref);
CREATE TABLE IF NOT EXISTS messenger_templates (
  channel TEXT NOT NULL REFERENCES messenger_channels (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  language TEXT NOT NULL,
  text_mark TEXT NOT NULL,
  category TEXT NOT NULL,
  reminder INTEGER NOT NULL CHECK (reminder IN (0, 1)),
  "by" TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (channel, name, language)
);
CREATE UNIQUE INDEX IF NOT EXISTS messenger_templates_reminder ON messenger_templates (channel) WHERE reminder = 1;
`);
}

/** Version 18 to 19 (2026-12-27-90). Additive. `kind_ref`: the identifier keyed by the kind of channel rather than by its
 * space, by which one account is one person's across the channels of a kind; a link made before this has none. */
function migrateToV19(db: DatabaseSync): void {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('messenger_people') WHERE name = 'kind_ref'").get()) db.exec("ALTER TABLE messenger_people ADD COLUMN kind_ref TEXT");
  db.exec("CREATE INDEX IF NOT EXISTS messenger_people_kind ON messenger_people (kind_ref)");
}

/** Version 19 to 20 (2026-12-27-87). Additive: who last connected a channel with success, and when. Null: nobody yet. */
function migrateToV20(db: DatabaseSync): void {
  if (db.prepare("SELECT 1 FROM pragma_table_info('messenger_channels') WHERE name = 'connected_by'").get()) return;
  db.exec("ALTER TABLE messenger_channels ADD COLUMN connected_by TEXT; ALTER TABLE messenger_channels ADD COLUMN connected_at INTEGER");
}

/** Version 20 to 21 (2026-12-27-91). Additive: where the card of a change of the structure is, by ids. Null: it has none,
 * or was made before this. */
function migrateToV21(db: DatabaseSync): void {
  if (db.prepare("SELECT 1 FROM pragma_table_info('org_changes') WHERE name = 'origin'").get()) return;
  db.exec("ALTER TABLE org_changes ADD COLUMN origin TEXT");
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
      let at = schemaVersion(db);
      if (at === 0) {
        db.exec(SCHEMA_V1);
        db.exec("PRAGMA user_version = 1");
        at = 1;
      }
      if (at === 1) {
        try {
          migrateToV2(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 2 (${file}); it stays at schema 1: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 2");
        at = 2;
      }
      if (at === 2) {
        try {
          migrateToV3(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 3 (${file}); it stays at schema 2: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 3");
        at = 3;
      }
      if (at === 3) {
        try {
          migrateToV4(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 4 (${file}); it stays at schema 3: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 4");
        at = 4;
      }
      if (at === 4) {
        try {
          migrateToV5(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 5 (${file}); it stays at schema 4: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 5");
        at = 5;
      }
      if (at === 5) {
        try {
          migrateToV6(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 6 (${file}); it stays at schema 5: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 6");
        at = 6;
      }
      if (at === 6) {
        try {
          migrateToV7(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 7 (${file}); it stays at schema 6: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 7");
        at = 7;
      }
      if (at === 7) {
        try {
          migrateToV8(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 8 (${file}); it stays at schema 7: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 8");
        at = 8;
      }
      if (at === 8) {
        try {
          migrateToV9(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 9 (${file}); it stays at schema 8: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 9");
        at = 9;
      }
      if (at === 9) {
        try {
          migrateToV10(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 10 (${file}); it stays at schema 9: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 10");
        at = 10;
      }
      if (at === 10) {
        try {
          migrateToV11(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 11 (${file}); it stays at schema 10: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 11");
        at = 11;
      }
      if (at === 11) {
        try {
          migrateToV12(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 12 (${file}); it stays at schema 11: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 12");
        at = 12;
      }
      if (at === 12) {
        try {
          migrateToV13(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 13 (${file}); it stays at schema 12: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 13");
        at = 13;
      }
      if (at === 13) {
        try {
          migrateToV14(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 14 (${file}); it stays at schema 13: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 14");
        at = 14;
      }
      if (at === 14) {
        try {
          migrateToV15(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 15 (${file}); it stays at schema 14: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 15");
        at = 15;
      }
      if (at === 15) {
        try {
          migrateToV16(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 16 (${file}); it stays at schema 15: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 16");
        at = 16;
      }
      if (at === 16) {
        try {
          migrateToV17(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 17 (${file}); it stays at schema 16: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 17");
        at = 17;
      }
      if (at === 17) {
        try {
          migrateToV18(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 18 (${file}); it stays at schema 17: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 18");
        at = 18;
      }
      if (at === 18) {
        try {
          migrateToV19(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 19 (${file}); it stays at schema 18: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 19");
        at = 19;
      }
      if (at === 19) {
        try {
          migrateToV20(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 20 (${file}); it stays at schema 19: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 20");
        at = 20;
      }
      if (at === 20) {
        try {
          migrateToV21(db);
        } catch (error) {
          throw new Error(`identity.db could not be upgraded to schema 21 (${file}); it stays at schema 20: ${error instanceof Error ? error.message : String(error)}`);
        }
        db.exec("PRAGMA user_version = 21");
      }
    });
    guardWrites(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
