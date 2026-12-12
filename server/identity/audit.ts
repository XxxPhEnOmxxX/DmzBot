// The identity audit: append-only, each line hashed over the one before (ADR 0005). Retention is 12 months; pruning keeps
// the hash of the last removed line as the anchor the remaining chain starts from.
// Security: `details` never carries a password, code, token or full e-mail address.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { withTransaction } from "./db.ts";

export interface AuditEntry {
  /** A person's id, "cli" or "system". */
  actor: string;
  event: string;
  target?: string;
  ipPrefix?: string;
  details?: Record<string, string | number | boolean | null>;
}

const ANCHOR = "audit_anchor";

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

const anchorOf = (db: DatabaseSync): string =>
  (db.prepare("SELECT value FROM settings WHERE key = ?").get(ANCHOR)?.value as string | undefined) ?? "";

/** Writes one line inside the caller's transaction, so it exists if and only if its cause does. */
export function appendAudit(db: DatabaseSync, entry: AuditEntry, now: number = Date.now()): void {
  if (!db.isTransaction) throw new Error("appendAudit belongs inside the transaction of the change it records");
  const previous = (db.prepare("SELECT hash FROM audit ORDER BY seq DESC LIMIT 1").get()?.hash as string | undefined) ?? anchorOf(db);
  const last = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'audit'").get()?.seq;
  const row = {
    seq: Number(last ?? 0) + 1,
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
  return { ok: true, rows: count };
}

/** Removes the lines older than 12 months and records where the chain now starts. Returns how many were removed. */
export function pruneAudit(db: DatabaseSync, now: number = Date.now()): number {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 12);
  return withTransaction(db, () => {
    // Only a prefix may go: a clock that jumped back must not punch a hole in the chain.
    const firstKept = db.prepare("SELECT min(seq) AS seq FROM audit WHERE at >= ?").get(cutoff.getTime())?.seq ?? Number.MAX_SAFE_INTEGER;
    const lastRemoved = db.prepare("SELECT hash FROM audit WHERE seq < ? ORDER BY seq DESC LIMIT 1").get(firstKept)?.hash;
    if (lastRemoved === undefined) return 0;
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(ANCHOR, lastRemoved);
    return Number(db.prepare("DELETE FROM audit WHERE seq < ?").run(firstKept).changes);
  });
}
