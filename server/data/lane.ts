// One statement at a time on one DuckDB connection, with its slot (slots.ts), its timeout, its cancellation and the
// failure a caller reads.
import type * as DuckDB from "@duckdb/node-api";

import { DATA_LIMITS } from "../../shared/data-surface.ts";
import { dataSlots, type DataSlots } from "./slots.ts";
import { DataFailure, type DataExtension } from "./types.ts";

export const EXTENSION_INSTALL_TIMEOUT_MS = 5 * 60_000;
const INTERRUPT_DELIVERY_MS = 10;

/** INSTALL is a local no-op once cached; extension names come only from our tools. */
export async function loadExtensions(connection: Pick<DuckDB.DuckDBConnection, "run">, extensions: DataExtension[]): Promise<void> {
  for (const extension of extensions) {
    try {
      // The core repository bootstraps without httpfs; HTTPS repositories need it first.
      await connection.run(`INSTALL ${extension} FROM core`);
      await connection.run(`LOAD ${extension}`);
    } catch (error) {
      throw new DataFailure({
        code: "sql_error",
        message: error instanceof Error ? error.message : String(error),
        retryable: true,
        hint: `DuckDB needs the ${extension} extension. Connect to the internet and retry; allow access to http://extensions.duckdb.org. Once installed, the extension is cached for offline use.`,
      });
    }
  }
}

function parseLine(message: string): number | undefined {
  const match = /\bLINE (\d+):/.exec(message);
  return match ? Number(match[1]) : undefined;
}

export function missingTableName(message: string): string | null {
  const match = /Table with name "?([^"\n]+?)"? does not exist/.exec(message);
  return match ? match[1] : null;
}

export const NO_FILES_MESSAGE = "This SQL opens no files or URLs. Load the file or URL with data_load, then query its table.";
const FILE_REFUSED = /^Permission Error: (?:Cannot access (?:file|directory)|Loading external extensions)|^Extension Autoloading Error: /;

/** DuckDB's refusal names a path and no way on; this says what to do, so nobody retries the same SQL. */
export function refusedFile(error: unknown): unknown {
  if (error instanceof DataFailure && FILE_REFUSED.test(error.error.message)) return new DataFailure({ ...error.error, message: NO_FILES_MESSAGE });
  return error;
}

type InterruptCause = "timeout" | "cancelled";

type RunState = { interrupted: InterruptCause | null; deadline: number; retry?: NodeJS.Timeout };

function failureFrom(error: unknown, sql: string, interrupted: InterruptCause | null, timeoutMs: number): DataFailure {
  if (error instanceof DataFailure) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (interrupted === "timeout") {
    return new DataFailure({ code: "timeout", message, sql, retryable: true, hint: `Stopped after ${timeoutMs} ms. Narrow the query or aggregate first.` });
  }
  if (interrupted === "cancelled") return new DataFailure({ code: "cancelled", message, sql });
  const line = parseLine(message);
  if (missingTableName(message)) return new DataFailure({ code: "table_not_found", message, sql, line });
  return new DataFailure({ code: "sql_error", message, sql, line });
}

export class Lane {
  private queue: Promise<unknown> = Promise.resolve();
  private running: RunState | null = null;
  /** The statement waiting for a slot, which an interrupt takes out of the line. */
  private waiting: AbortController | null = null;

  readonly connection: DuckDB.DuckDBConnection;
  private readonly slots: DataSlots;
  constructor(connection: DuckDB.DuckDBConnection, slots: DataSlots = dataSlots) { this.connection = connection; this.slots = slots; }

  /** `unslotted` is for what takes no time and must not wait behind others: a close draining, an eviction asking. */
  run<T>(sql: string, options: { timeoutMs?: number; signal?: AbortSignal; unslotted?: boolean }, work: (connection: DuckDB.DuckDBConnection) => Promise<T>): Promise<T> {
    const turn = this.queue.then(() => this.execute(sql, options, work));
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  private async slot(sql: string, signal: AbortSignal | undefined): Promise<() => void> {
    const waiting = this.waiting = new AbortController();
    try {
      const release = await this.slots.take(signal ? AbortSignal.any([signal, waiting.signal]) : waiting.signal);
      if (!waiting.signal.aborted) return release;
      release();
      throw new DataFailure({ code: "cancelled", message: "Cancelled before it ran.", sql });
    } finally {
      this.waiting = null;
    }
  }

  private async execute<T>(sql: string, options: { timeoutMs?: number; signal?: AbortSignal; unslotted?: boolean }, work: (connection: DuckDB.DuckDBConnection) => Promise<T>): Promise<T> {
    const timeoutMs = options.timeoutMs ?? DATA_LIMITS.sqlTimeoutMs;
    if (options.signal?.aborted) throw new DataFailure({ code: "cancelled", message: "Cancelled before it ran.", sql });
    // Before the clock starts: the time a statement waits is not its own.
    const release = options.unslotted ? undefined : await this.slot(sql, options.signal);
    const state: RunState = { interrupted: null, deadline: Date.now() + timeoutMs };
    this.running = state;
    const timer = setTimeout(() => this.stop(state, "timeout"), timeoutMs);
    const onAbort = () => this.stop(state, "cancelled");
    options.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      return await work(this.connection);
    } catch (error) {
      throw failureFrom(error, sql, state.interrupted, timeoutMs);
    } finally {
      clearTimeout(timer);
      if (state.retry) clearInterval(state.retry);
      options.signal?.removeEventListener("abort", onAbort);
      this.running = null;
      release?.();
    }
  }

  interrupt(): void {
    this.waiting?.abort();
    if (this.running) this.stop(this.running, "cancelled");
  }

  // DuckDB honours an interrupt only once its statement is dispatched, so a cause keeps re-delivering
  // until the statement settles: one that lands first is not lost, and no cause blocks the next.
  private stop(state: RunState, cause: InterruptCause): void {
    state.interrupted ??= cause;
    this.connection.interrupt();
    if (state.retry || Date.now() >= state.deadline) return;
    const retry = setInterval(() => {
      if (Date.now() >= state.deadline) {
        clearInterval(retry);
        state.retry = undefined;
        return;
      }
      this.connection.interrupt();
    }, INTERRUPT_DELIVERY_MS);
    state.retry = retry;
  }
}

export const CLOSE_DRAIN_MS = 10_000;

/** A statement DuckDB did not stop (seen on Windows) would otherwise hold a close, and shutdown, forever. */
export async function drainLanes(lanes: Array<{ run<T>(sql: string, options: object, work: () => Promise<T>): Promise<T> }>, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const drained = Promise.all(lanes.map((lane) => lane.run("", { unslotted: true }, async () => undefined).catch(() => undefined))).then(() => true);
  const expired = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), ms); timer.unref(); });
  try { return await Promise.race([drained, expired]); } finally { clearTimeout(timer); }
}
