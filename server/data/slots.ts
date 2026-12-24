// How many DuckDB statements run at once. Each holds a thread of Node's pool until it ends, so without a cap a few long
// queries stop every file read, host name lookup and sign-in of the server.
import { threadPoolSize } from "../thread-pool.ts";
import { BUDGET_WAIT_MS, BUSY_MESSAGE } from "./budget.ts";
import { DataFailure } from "./types.ts";

/** Threads left to the rest of the server, or half of a pool too small for that. */
const RESERVED_THREADS = 4;

export function slotsFor(poolSize: number): number {
  return Math.max(1, poolSize - Math.min(RESERVED_THREADS, Math.floor(poolSize / 2)));
}

const cancelled = () => new DataFailure({ code: "cancelled", message: "Cancelled before it ran." });

export class DataSlots {
  private free: number;
  private readonly waiting: Array<() => void> = [];
  private readonly waitMs: number;

  constructor(size: number, options: { waitMs?: number } = {}) {
    this.free = size;
    this.waitMs = options.waitMs ?? BUDGET_WAIT_MS;
  }

  /** A slot, and how to give it back; `engine_busy` when none frees in time. */
  take(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) return Promise.reject(cancelled());
    if (this.free > 0) {
      this.free--;
      return Promise.resolve(this.release());
    }
    return new Promise((resolve, reject) => {
      const leave = (error: DataFailure) => {
        this.waiting.splice(this.waiting.indexOf(hand), 1);
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        reject(error);
      };
      const hand = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolve(this.release());
      };
      const onAbort = () => leave(cancelled());
      const timer = setTimeout(() => leave(new DataFailure({ code: "engine_busy", message: BUSY_MESSAGE, retryable: true })), this.waitMs);
      signal?.addEventListener("abort", onAbort, { once: true });
      this.waiting.push(hand);
    });
  }

  private release(): () => void {
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const next = this.waiting.shift();
      if (next) next();
      else this.free++;
    };
  }
}

/** The process's: the pool is the process's too. */
export const dataSlots = new DataSlots(slotsFor(threadPoolSize(process.env.UV_THREADPOOL_SIZE)));
