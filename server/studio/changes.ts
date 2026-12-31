// The changes made to the structure, each with what undoes it (2026-12-27-85). The only module that opens `org_changes`.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { OperationPath } from "./operations.ts";

export type StoredOperation = { op: string } & Record<string, unknown>;

/** One fact a change touched, by its key, and what it left there. By id, as the operations: never a text. */
export interface Touched { key: string; after: unknown }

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
  touched?: readonly Touched[];
}

/** The card of the conversation that made a change. Ids alone, kept apart from `Change`: nothing that reads changes sees it. */
export interface CardPlace { threadId: string; requestId: string }

export interface Change {
  id: string;
  at: number;
  by: string;
  via: OperationPath;
  botId: string | null;
  operations: StoredOperation[];
  undo: StoredOperation[] | null;
  orgVersion: number;
  /** Empty for a change kept before this was. */
  touched: Touched[];
  undoneAt: number | null;
  undoneBy: string | null;
}

const COLUMNS = 'id, at, "by", via, bot_id, operations, undo, org_version, touched, undone_at, undone_by';
const changeOf = (row: Record<string, unknown>): Change => ({
  id: String(row.id), at: Number(row.at), by: String(row.by), via: row.via as OperationPath, botId: row.bot_id as string | null,
  operations: JSON.parse(String(row.operations)), undo: row.undo === null ? null : JSON.parse(String(row.undo)),
  orgVersion: Number(row.org_version), touched: JSON.parse(String(row.touched)), undoneAt: row.undone_at as number | null, undoneBy: row.undone_by as string | null,
});

export function createChanges(db: DatabaseSync, now: () => number = Date.now) {
  const watching: ((place: CardPlace) => void)[] = [];
  const reflected = (what: string, work: () => void): void => {
    try {
      work();
    } catch (error) {
      console.error(`studio: ${what} (${error instanceof Error ? error.message : "unknown"})`);
    }
  };
  // Once what undid it is over, so that a watcher neither fails an undo nor holds it, and of one that stayed only.
  const tell = (id: string): void => queueMicrotask(() => reflected("a change was undone and its card not marked", () => {
    const row = db.prepare("SELECT origin FROM org_changes WHERE id = ? AND undone_at IS NOT NULL AND origin IS NOT NULL").get(id);
    if (row) for (const watch of watching) watch(JSON.parse(String(row.origin)));
  }));
  return {
    recordChange({ by, via, botId, operations, undo, orgVersion, touched = [] }: NewChange): string {
      const id = randomUUID();
      db.prepare('INSERT INTO org_changes (id, at, "by", via, bot_id, operations, undo, org_version, touched) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, now(), by, via, botId ?? null, JSON.stringify(operations), undo && JSON.stringify(undo), orgVersion, JSON.stringify(touched));
      return id;
    },
    find(id: string): Change | null {
      const row = db.prepare(`SELECT ${COLUMNS} FROM org_changes WHERE id = ?`).get(id);
      return row ? changeOf(row) : null;
    },
    /** The newest first, up to `limit`, older than the change `before`; none when that one is not there. By the order they
     * were recorded in, so a change made meanwhile moves nothing. */
    page(before: string | undefined, limit: number): Change[] {
      const older = before === undefined ? "" : "WHERE rowid < (SELECT rowid FROM org_changes WHERE id = ?) ";
      return db.prepare(`SELECT ${COLUMNS} FROM org_changes ${older}ORDER BY rowid DESC LIMIT ?`)
        .all(...(before === undefined ? [limit] : [before, limit])).map(changeOf);
    },
    /** False when it was undone already. */
    undone(id: string, by: string): boolean {
      const first = db.prepare("UPDATE org_changes SET undone_at = ?, undone_by = ? WHERE id = ? AND undone_at IS NULL").run(now(), by, id).changes === 1;
      if (first) tell(id);
      return first;
    },
    carded(id: string, { threadId, requestId }: CardPlace): void {
      reflected("where the card of a change is was not kept", () => void db.prepare("UPDATE org_changes SET origin = ? WHERE id = ?").run(JSON.stringify({ threadId, requestId }), id));
    },
    /** Told the card of each change marked undone, whoever undid it. */
    onUndone(watch: (place: CardPlace) => void): void {
      watching.push(watch);
    },
  };
}
export type Changes = ReturnType<typeof createChanges>;
