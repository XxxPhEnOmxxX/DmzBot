// The changes made to the structure, each with what undoes it (2026-12-27-85). The only module that opens `org_changes`.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { OperationPath } from "./operations.ts";

export type StoredOperation = { op: string } & Record<string, unknown>;

export interface NewChange {
  /** The id of the person it was done for. */
  by: string;
  via: OperationPath;
  /** The bot that did it, when one did. */
  botId?: string;
  /** By id. Security: never a text of a context or of instructions, which this table would keep after it is gone. */
  operations: readonly StoredOperation[];
  /** What takes it back, or null when nothing does. */
  undo: readonly StoredOperation[] | null;
  /** The version of the structure right after it. */
  orgVersion: number;
}

export interface Change {
  id: string;
  at: number;
  by: string;
  via: OperationPath;
  botId: string | null;
  operations: StoredOperation[];
  undo: StoredOperation[] | null;
  orgVersion: number;
  undoneAt: number | null;
  undoneBy: string | null;
}

export function createChanges(db: DatabaseSync, now: () => number = Date.now) {
  return {
    recordChange({ by, via, botId, operations, undo, orgVersion }: NewChange): string {
      const id = randomUUID();
      db.prepare('INSERT INTO org_changes (id, at, "by", via, bot_id, operations, undo, org_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, now(), by, via, botId ?? null, JSON.stringify(operations), undo && JSON.stringify(undo), orgVersion);
      return id;
    },
    find(id: string): Change | null {
      const row = db.prepare('SELECT id, at, "by", via, bot_id, operations, undo, org_version, undone_at, undone_by FROM org_changes WHERE id = ?').get(id);
      return row ? {
        id: String(row.id), at: Number(row.at), by: String(row.by), via: row.via as OperationPath, botId: row.bot_id as string | null,
        operations: JSON.parse(String(row.operations)), undo: row.undo === null ? null : JSON.parse(String(row.undo)),
        orgVersion: Number(row.org_version), undoneAt: row.undone_at as number | null, undoneBy: row.undone_by as string | null,
      } : null;
    },
    /** What undoes the last change that stands and whose first operation has all of `asked`. */
    last(asked: Readonly<Record<string, string | boolean>>): StoredOperation[] | null {
      const fields = Object.entries(asked);
      const row = db.prepare(`SELECT undo FROM org_changes WHERE undone_at IS NULL AND undo IS NOT NULL${" AND json_extract(operations, ?) = ?".repeat(fields.length)} ORDER BY rowid DESC LIMIT 1`)
        .get(...fields.flatMap(([field, value]) => [`$[0].${field}`, typeof value === "boolean" ? Number(value) : value]));
      return row ? JSON.parse(String(row.undo)) as StoredOperation[] : null;
    },
    /** False when it was undone already. */
    undone: (id: string, by: string): boolean =>
      db.prepare("UPDATE org_changes SET undone_at = ?, undone_by = ? WHERE id = ? AND undone_at IS NULL").run(now(), by, id).changes === 1,
  };
}
export type Changes = ReturnType<typeof createChanges>;
