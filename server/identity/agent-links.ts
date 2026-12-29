// The only module that opens `agent_links` (ADR 0023). It reads and writes; the rules live in server/agent-links/.
import type { DatabaseSync } from "node:sqlite";

import type { AgentLink, LinkEnd, LinkPolicy } from "../../shared/agent-link.ts";
import { appendAudit, type AuditEntry } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { studioChanged } from "../studio/live.ts";
import { createChanges } from "../studio/changes.ts";
import type { OperationPath } from "../studio/operations.ts";
import type { LinkChange } from "../agent-links/history.ts";

const POLICY_KEY = "agent_links_policy";
const ROUNDS_KEY = "agent_links_rounds";
const PAUSE_TOLD = "agent_link_pause_told:";

type Row = Record<string, string | number | null>;

const endOf = (kind: unknown, id: unknown, scope: unknown) => (scope === null ? { kind, id } : { kind, id, scope }) as LinkEnd;
const scopeOf = (end: LinkEnd) => (end.kind === "group" ? end.scope : null);

const columnsOf = (link: AgentLink): Row => ({
  id: link.id,
  pair_id: link.pairId,
  from_kind: link.from.kind,
  from_id: link.from.id,
  from_scope: scopeOf(link.from),
  to_kind: link.to.kind,
  to_id: link.to.id,
  to_scope: scopeOf(link.to),
  can: link.can.join(","),
  mode: link.mode,
  released: JSON.stringify(link.released),
  max_rounds: link.maxRounds,
  expires_at: link.expiresAt,
  state: link.state,
  requested_by: link.requestedBy,
  granted_by: link.grantedBy,
  granted_at: link.grantedAt,
  admin_by: link.adminBy,
  admin_at: link.adminAt,
  origin: link.origin,
  made_by: link.madeBy,
  reader_id: link.readerId,
  from_paused_by: link.fromPausedBy,
  to_paused_by: link.toPausedBy,
  ended_by: link.endedBy,
  ended_at: link.endedAt,
  created_at: link.createdAt,
  updated_at: link.updatedAt,
});

const linkOf = (row: Row) => ({
  id: row.id,
  pairId: row.pair_id,
  from: endOf(row.from_kind, row.from_id, row.from_scope),
  to: endOf(row.to_kind, row.to_id, row.to_scope),
  can: String(row.can).split(","),
  mode: row.mode,
  released: JSON.parse(String(row.released)),
  maxRounds: row.max_rounds,
  expiresAt: row.expires_at,
  state: row.state,
  requestedBy: row.requested_by,
  grantedBy: row.granted_by,
  grantedAt: row.granted_at,
  adminBy: row.admin_by,
  adminAt: row.admin_at,
  origin: row.origin,
  madeBy: row.made_by,
  readerId: row.reader_id,
  fromPausedBy: row.from_paused_by,
  toPausedBy: row.to_paused_by,
  endedBy: row.ended_by,
  endedAt: row.ended_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}) as AgentLink;

export function agentLinkStore(db: DatabaseSync) {
  const rows = (where: string, values: (string | null)[]) =>
    (db.prepare(`SELECT * FROM agent_links ${where} ORDER BY created_at, id`).all(...values) as Row[]).map(linkOf);
  return {
    get: (id: string): AgentLink | null => rows("WHERE id = ?", [id])[0] ?? null,
    /** Every link, or those with this end on either side. */
    list(end?: LinkEnd): AgentLink[] {
      if (!end) return rows("", []);
      const at = [end.kind, end.id, scopeOf(end)];
      return rows("WHERE (from_kind = ? AND from_id = ? AND from_scope IS ?) OR (to_kind = ? AND to_id = ? AND to_scope IS ?)", [...at, ...at]);
    },
    insert(link: AgentLink): void {
      const row = columnsOf(link);
      const names = Object.keys(row);
      db.prepare(`INSERT INTO agent_links (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(...Object.values(row));
      studioChanged();
    },
    save(link: AgentLink): void {
      const { id, ...row } = columnsOf(link);
      db.prepare(`UPDATE agent_links SET ${Object.keys(row).map((name) => `${name} = ?`).join(", ")} WHERE id = ?`).run(...Object.values(row), id);
      studioChanged();
    },
    policy: (): LinkPolicy => (db.prepare("SELECT value FROM settings WHERE key = ?").get(POLICY_KEY)?.value as LinkPolicy | undefined) ?? "owners",
    setPolicy(policy: LinkPolicy): void {
      db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(POLICY_KEY, policy);
    },
    /** The installation's rounds per request, for a link that names none; null where nobody set it. */
    rounds(): number | null {
      const value = db.prepare("SELECT value FROM settings WHERE key = ?").get(ROUNDS_KEY)?.value;
      return value === undefined ? null : Number(value);
    },
    setRounds(rounds: number): void {
      db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(ROUNDS_KEY, String(rounds));
    },
    /** The grantor whose loss of authority over this link was already said; null when none was. */
    pauseTold: (linkId: string): string | null => (db.prepare("SELECT value FROM settings WHERE key = ?").get(PAUSE_TOLD + linkId)?.value as string | undefined) ?? null,
    setPauseTold(linkId: string, grantor: string | null): void {
      if (grantor === null) db.prepare("DELETE FROM settings WHERE key = ?").run(PAUSE_TOLD + linkId);
      else db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(PAUSE_TOLD + linkId, grantor);
    },
    /** What a route or the conversation changed, in the history of the structure (2026-12-27-88); the Studio keeps its own. */
    keepChange(by: string, via: OperationPath, { operations, undo, touched }: LinkChange): void {
      const orgVersion = Number(db.prepare("SELECT version FROM org_version WHERE id = 1").get()!.version);
      createChanges(db).recordChange({ by, via, operations, undo, orgVersion, touched });
    },
    transaction: <T>(run: () => T): T => withTransaction(db, run),
    audit: (entry: AuditEntry, now: number): void => appendAudit(db, entry, now),
  };
}
export type AgentLinkStore = ReturnType<typeof agentLinkStore>;
