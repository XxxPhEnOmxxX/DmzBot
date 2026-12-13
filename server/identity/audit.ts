// The identity audit: append-only, each line hashed over the one before (ADR 0005). Retention is 12 months; pruning keeps
// the hash of the last removed line as the anchor the remaining chain starts from.
// Security: `details` never carries a password, code, token or full e-mail address.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { AUDIT_EVENTS, type AuditEventName } from "../../shared/identity/audit-events.ts";
import { AUDIT_PAGE_DEFAULT, AUDIT_PAGE_MAX, type AuditFilter, type AuditQuery } from "../../shared/identity/types.ts";
import { withTransaction } from "./db.ts";

export interface AuditEntry {
  /** A person's id, "cli" or "system". */
  actor: string;
  event: AuditEventName;
  target?: string;
  ipPrefix?: string;
  details?: Record<string, string | number | boolean | null>;
}

const ANCHOR = "audit_anchor";
/** The number of the line the anchor came from: without it an emptied table would look like a pruned one. */
const ANCHOR_SEQ = "audit_anchor_seq";

/** JSON with the keys of every object sorted, so equal values always hash alike. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
    .join(",")}}`;
}

interface Row {
  seq: number;
  at: number;
  actor: string;
  event: string;
  target: string | null;
  ip_prefix: string | null;
  details: string;
  previous_hash: string;
  hash: string;
}

const lineHash = (previous: string, row: Omit<Row, "hash" | "previous_hash" | "details"> & { details: unknown }): string =>
  createHash("sha256")
    .update(previous)
    .update(canonicalJson({ seq: row.seq, at: row.at, actor: row.actor, event: row.event, target: row.target, ipPrefix: row.ip_prefix, details: row.details }))
    .digest("hex");

const setting = (db: DatabaseSync, key: string): string | undefined =>
  db.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value as string | undefined;
const anchorOf = (db: DatabaseSync): string => setting(db, ANCHOR) ?? "";
/** The highest line number ever written: SQLite keeps it when rows are deleted. */
const lastWritten = (db: DatabaseSync): number => Number(db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'audit'").get()?.seq ?? 0);

/** Writes one line inside the caller's transaction, so it exists if and only if its cause does. */
export function appendAudit(db: DatabaseSync, entry: AuditEntry, now: number = Date.now()): void {
  if (!db.isTransaction) throw new Error("appendAudit belongs inside the transaction of the change it records");
  const previous = (db.prepare("SELECT hash FROM audit ORDER BY seq DESC LIMIT 1").get()?.hash as string | undefined) ?? anchorOf(db);
  const row = {
    seq: lastWritten(db) + 1,
    at: now,
    actor: entry.actor,
    event: entry.event,
    target: entry.target ?? null,
    ip_prefix: entry.ipPrefix ?? null,
    details: entry.details ?? {},
  };
  db.prepare("INSERT INTO audit (seq, at, actor, event, target, ip_prefix, details, previous_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    row.seq, row.at, row.actor, row.event, row.target, row.ip_prefix, canonicalJson(row.details), previous, lineHash(previous, row),
  );
}

export type AuditCheck = { ok: true; rows: number } | { ok: false; seq: number; reason: string };

export function verifyAudit(db: DatabaseSync): AuditCheck {
  let previous = anchorOf(db);
  let count = 0;
  let expected: number | undefined;
  for (const row of db.prepare("SELECT * FROM audit ORDER BY seq").iterate() as Iterable<unknown> as Iterable<Row>) {
    const broken = (reason: string): AuditCheck => ({ ok: false, seq: row.seq, reason });
    if (expected !== undefined && row.seq !== expected) return broken("a line before this one is missing");
    if (row.previous_hash !== previous) return broken("this line does not follow the one before it");
    let details: unknown;
    try {
      details = JSON.parse(row.details);
    } catch {
      return broken("this line's details are unreadable");
    }
    if (lineHash(previous, { ...row, details }) !== row.hash) return broken("this line was changed");
    previous = row.hash;
    expected = row.seq + 1;
    count += 1;
  }
  // A chain cut at the end still links up: only the number of the last line written shows it.
  const end = expected === undefined ? Number(setting(db, ANCHOR_SEQ) ?? 0) : expected - 1;
  if (end < lastWritten(db)) return { ok: false, seq: end + 1, reason: "lines at the end of the chain are missing" };
  return { ok: true, rows: count };
}

/** A line as it was written, without the chain's hashes. */
export interface AuditLine {
  seq: number;
  at: number;
  actor: string;
  /** Read as written: a line from another version may carry an event this one does not know. */
  event: string;
  target: string | null;
  ipPrefix: string | null;
  details: Record<string, string | number | boolean | null>;
}

/** Reads one page from the newest line back. Writes nothing. */
export function readAudit(db: DatabaseSync, query: AuditQuery): { events: AuditLine[]; nextBefore: number | null } {
  const limit = Math.min(Math.max(1, Math.trunc(query.limit ?? AUDIT_PAGE_DEFAULT)), AUDIT_PAGE_MAX);
  const { where, values } = filterSql(query);
  const rows = db.prepare(`SELECT seq, at, actor, event, target, ip_prefix, details FROM audit WHERE seq < ?${where} ORDER BY seq DESC LIMIT ?`)
    .all(query.before ?? Number.MAX_SAFE_INTEGER, ...values, limit + 1) as unknown as Row[];
  const events = rows.slice(0, limit).map(lineOf);
  return { events, nextBefore: rows.length > limit ? events.at(-1)!.seq : null };
}

function lineOf(row: Row): AuditLine {
  let details: AuditLine["details"] = {};
  try { details = JSON.parse(row.details) as AuditLine["details"]; } catch { /* unreadable details show as none */ }
  return { seq: row.seq, at: row.at, actor: row.actor, event: row.event, target: row.target, ipPrefix: row.ip_prefix, details };
}

/** The filters as SQL that goes after `WHERE seq < ?`: only placeholders, never the caller's text. */
function filterSql(filter: AuditFilter): { where: string; values: (string | number)[] } {
  const parts: string[] = [];
  const values: (string | number)[] = [];
  if (filter.person !== undefined) {
    parts.push("(actor = ? OR target = ?)");
    values.push(filter.person, filter.person);
  }
  if (filter.type !== undefined) {
    const events = AUDIT_EVENTS[filter.type];
    parts.push(`event IN (${events.map(() => "?").join(", ")})`);
    values.push(...events);
  }
  if (filter.from !== undefined) {
    parts.push("at >= ?");
    values.push(filter.from);
  }
  if (filter.to !== undefined) {
    parts.push("at <= ?");
    values.push(filter.to);
  }
  return { where: parts.map((part) => ` AND ${part}`).join(""), values };
}

/** The lines a filter matches, newest first, up to `max`; for the export. */
export function readAuditLines(db: DatabaseSync, filter: AuditFilter, max: number): AuditLine[] {
  const { where, values } = filterSql(filter);
  return (db.prepare(`SELECT seq, at, actor, event, target, ip_prefix, details FROM audit WHERE seq < ?${where} ORDER BY seq DESC LIMIT ?`)
    .all(Number.MAX_SAFE_INTEGER, ...values, max) as unknown as Row[]).map(lineOf);
}

/** Removes the lines older than 12 months and records where the chain now starts. Returns how many were removed. */
export function pruneAudit(db: DatabaseSync, now: number = Date.now()): number {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 12);
  return withTransaction(db, () => {
    // Only a prefix may go: a clock that jumped back must not punch a hole in the chain.
    const firstKept = db.prepare("SELECT min(seq) AS seq FROM audit WHERE at >= ?").get(cutoff.getTime())?.seq ?? Number.MAX_SAFE_INTEGER;
    const lastRemoved = db.prepare("SELECT seq, hash FROM audit WHERE seq < ? ORDER BY seq DESC LIMIT 1").get(firstKept);
    if (lastRemoved === undefined) return 0;
    const save = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value");
    save.run(ANCHOR, String(lastRemoved.hash));
    save.run(ANCHOR_SEQ, String(lastRemoved.seq));
    return Number(db.prepare("DELETE FROM audit WHERE seq < ?").run(firstKept).changes);
  });
}
