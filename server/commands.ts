// The receipt is written in the same SQLite transaction as the command's own rows, so only synchronous writes to this
// database belong in `apply`. Files, provider calls, caches and broadcasts are not transactional: prepare replay-safe files
// before and publish after. A receipt does not make external side effects exactly-once.
import { deleteCommandReceiptsBefore, readCommandReceipt, withCommandReceipt } from "./message-db.ts";

export interface Command {
  /** Stable, dotted name of the mutation: "digest.append", "hook.ingest". */
  kind: string;
  /** Idempotency key within the kind, starting with "<threadId>:": deleting the conversation erases its receipts. */
  key: string;
}

export interface CommandReceipt<T = unknown> {
  kind: string;
  key: string;
  at: number;
  result: T;
}

/** A repeat returns the stored result without calling `apply`; results must be JSON (`undefined` is stored as `null`). */
export function runCommand<T>(command: Command, apply: () => T, now: () => number = Date.now): T {
  const { result } = withCommandReceipt(
    command.kind,
    command.key,
    () => JSON.stringify(apply() ?? null),
    now(),
  );
  return JSON.parse(result) as T;
}

/** Far beyond the life of any turn: a repeat that arrives later than this applies again. */
const COMMAND_RECEIPT_RETENTION_MS = 30 * 24 * 60 * 60_000;

/** Runs at the start and on a timer, where a throw would close the server: a failure waits for the next round. */
export function pruneCommandReceipts(now: number = Date.now()): void {
  try {
    deleteCommandReceiptsBefore(now - COMMAND_RECEIPT_RETENTION_MS);
  } catch (error) {
    console.error("could not expire the old command receipts:", error instanceof Error ? error.message : error);
  }
}

export function commandReceipt<T = unknown>(kind: string, key: string): CommandReceipt<T> | null {
  const stored = readCommandReceipt(kind, key);
  if (!stored) return null;
  return { kind: stored.kind, key: stored.key, at: stored.at, result: JSON.parse(stored.result) as T };
}
