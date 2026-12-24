// The memory the open DuckDB instances may take together. Each one claims its memory_limit, its ceiling rather than its
// use, before it is created: DuckDB keeps what it read cached up to that limit, and a native OOM takes the server down.
import { DataFailure } from "./types.ts";

/** Closing drops a database's temporary tables and views, which the next call of the same turn may read: one that holds
 * any is not closed for another until it has been idle this long. One that holds none loses nothing and closes at once. */
export const EVICT_IDLE_MIN_MS = 60_000;
/** How long a claim waits for a close under way, or for a database to have been idle long enough, before it is refused. */
export const BUDGET_WAIT_MS = 5_000;
const BUDGET_POLL_MS = 100;
/** Claims that fit whatever the budget: a database and the loader beside it, on a machine of any size. */
const ALWAYS_FIT = 2;
const DEFAULT_FRACTION = 0.5;

export const BUSY_MESSAGE = "The data is busy right now. Try again in a moment.";

export function budgetBytes(env: NodeJS.ProcessEnv, memoryBytes: number): number {
  const asked = Number(env.DMZ_DUCKDB_TOTAL_MEMORY_FRACTION);
  return Math.floor(memoryBytes * (asked > 0 && asked <= 1 ? asked : DEFAULT_FRACTION));
}

const UNITS: Record<string, number> = { kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 };

/** Null for what is not a size with a unit, such as a percentage. */
export function memoryLimitBytes(setting: string): number | null {
  const match = /^\s*(\d+(?:\.\d+)?)\s*([kmgt]i?b)\s*$/i.exec(setting);
  return match ? Math.floor(Number(match[1]) * UNITS[match[2]!.toLowerCase()]!) : null;
}

/** A claim's database, when it may be closed to make room. */
export interface Evictable {
  /** When it was last used; null while it is in use, closing, or could not be closed. */
  idleSince(): number | null;
  /** Asking does not count as using it. */
  holdsTemporary(): Promise<boolean>;
  /** Closes it, which releases its claim when the close lets go of the memory. */
  evict(): Promise<unknown>;
}

export interface Claim { release(): void }

interface Held { bytes: number; owner?: Evictable }

export class MemoryBudget {
  private readonly held = new Set<Held>();
  readonly bytes: number;
  private readonly idleMinMs: number;
  private readonly waitMs: number;

  constructor(bytes: number, options: { idleMinMs?: number; waitMs?: number } = {}) {
    this.bytes = bytes;
    this.idleMinMs = options.idleMinMs ?? EVICT_IDLE_MIN_MS;
    this.waitMs = options.waitMs ?? BUDGET_WAIT_MS;
  }

  get used(): number {
    let sum = 0;
    for (const one of this.held) sum += one.bytes;
    return sum;
  }

  /** Room for `bytes`: now, or by closing the database idle the longest, or `engine_busy`. */
  async claim(bytes: number, owner?: Evictable, signal?: AbortSignal): Promise<Claim> {
    const deadline = Date.now() + this.waitMs;
    for (;;) {
      if (signal?.aborted) throw new DataFailure({ code: "cancelled", message: "Cancelled before it ran." });
      if (this.held.size < ALWAYS_FIT || this.used + bytes <= this.bytes) {
        const one: Held = { bytes, owner };
        this.held.add(one);
        return { release: () => void this.held.delete(one) };
      }
      const victim = await this.longestIdle();
      if (victim) {
        await victim.evict().catch((error) => console.warn(`data: could not close a database to make room: ${String(error)}`));
        continue;
      }
      if (Date.now() >= deadline) throw new DataFailure({ code: "engine_busy", message: BUSY_MESSAGE, retryable: true });
      await new Promise((resolve) => setTimeout(resolve, BUDGET_POLL_MS));
    }
  }

  /** The database idle the longest among those that may be closed now. */
  private async longestIdle(): Promise<Evictable | undefined> {
    const idle: Array<{ owner: Evictable; since: number }> = [];
    for (const { owner } of this.held) {
      const since = owner?.idleSince() ?? null;
      if (owner && since !== null) idle.push({ owner, since });
    }
    for (const { owner, since } of idle.sort((a, b) => a.since - b.since)) {
      if (since > Date.now() - this.idleMinMs && await owner.holdsTemporary().catch(() => true)) continue;
      // Asked across an await: one used meanwhile stays.
      if (owner.idleSince() === since) return owner;
    }
    return undefined;
  }
}
