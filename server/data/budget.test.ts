import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BUDGET_WAIT_MS, budgetBytes, EVICT_IDLE_MIN_MS, MemoryBudget, memoryLimitBytes, type Claim, type Evictable } from "./budget.ts";
import { DataFailure } from "./types.ts";

const GIB = 1024 ** 3;

beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

/** One open database as the budget sees it: closing it gives its memory back. */
function database(idle: { since: number | null; temporary?: boolean }) {
  const held = { claim: undefined as Claim | undefined, evicted: 0 };
  const owner: Evictable = { idleSince: () => idle.since, holdsTemporary: async () => idle.temporary ?? true, evict: async () => { held.evicted++; idle.since = null; held.claim!.release(); } };
  return { held, owner };
}

/** It holds temporary tables unless the test says otherwise. */
async function open(budget: MemoryBudget, bytes: number, since: number | null, temporary = true) {
  const idle = { since, temporary };
  const one = database(idle);
  one.held.claim = await budget.claim(bytes, one.owner);
  return { ...one, idle };
}

const refusal = (promise: Promise<unknown>) => promise.then(() => { throw new Error("expected a refusal"); }, (error: unknown) => {
  if (!(error instanceof DataFailure)) throw error;
  return error.error;
});

describe("the memory budget", () => {
  it("opens while the sum of the limits fits", async () => {
    const budget = new MemoryBudget(3 * GIB);
    await open(budget, GIB, null);
    await open(budget, GIB, null);
    await open(budget, GIB, null);
    expect(budget.used).toBe(3 * GIB);
  });

  it("closes the database idle the longest to open another", async () => {
    const budget = new MemoryBudget(2 * GIB);
    const older = await open(budget, GIB, Date.now() - 2 * EVICT_IDLE_MIN_MS);
    const newer = await open(budget, GIB, Date.now() - EVICT_IDLE_MIN_MS);
    await budget.claim(GIB);
    expect([older.held.evicted, newer.held.evicted]).toEqual([1, 0]);
    expect(budget.used).toBe(2 * GIB);
  });

  it("closes at once an idle database that holds nothing temporary, however recently it was used", async () => {
    const budget = new MemoryBudget(2 * GIB);
    const temporary = await open(budget, GIB, Date.now() - 1_000);
    const plain = await open(budget, GIB, Date.now(), false);
    await budget.claim(GIB);
    expect([temporary.held.evicted, plain.held.evicted]).toEqual([0, 1]);
  });

  it("closes the oldest it may, temporary or not", async () => {
    const budget = new MemoryBudget(2 * GIB);
    const plain = await open(budget, GIB, Date.now() - 1_000, false);
    const old = await open(budget, GIB, Date.now() - 2 * EVICT_IDLE_MIN_MS);
    await budget.claim(GIB);
    expect([old.held.evicted, plain.held.evicted]).toEqual([1, 0]);
  });

  it("leaves a database that came into use while it was being asked about its temporary tables", async () => {
    const budget = new MemoryBudget(2 * GIB);
    let since: number | null = Date.now();
    const evicted = vi.fn(async () => {});
    await budget.claim(GIB, { idleSince: () => since, holdsTemporary: async () => { since = null; return false; }, evict: evicted });
    await budget.claim(GIB);
    const asked = refusal(budget.claim(GIB));
    await vi.advanceTimersByTimeAsync(BUDGET_WAIT_MS);
    expect((await asked).code).toBe("engine_busy");
    expect(evicted).not.toHaveBeenCalled();
  });

  it("does not close one with temporary tables used less than 60 seconds ago: it waits, then refuses", async () => {
    expect(EVICT_IDLE_MIN_MS).toBe(60_000);
    const budget = new MemoryBudget(2 * GIB);
    const first = await open(budget, GIB, Date.now() - (EVICT_IDLE_MIN_MS - BUDGET_WAIT_MS - 1));
    await open(budget, GIB, null);
    const asked = refusal(budget.claim(GIB));
    await vi.advanceTimersByTimeAsync(BUDGET_WAIT_MS);
    expect(await asked).toMatchObject({ code: "engine_busy", retryable: true });
    expect(first.held.evicted).toBe(0);
    expect(budget.used).toBe(2 * GIB);
  });

  it("takes one that becomes old enough while it waits", async () => {
    const budget = new MemoryBudget(2 * GIB);
    const first = await open(budget, GIB, Date.now() - (EVICT_IDLE_MIN_MS - 1_000));
    await open(budget, GIB, null);
    const asked = budget.claim(GIB);
    await vi.advanceTimersByTimeAsync(1_100);
    await asked;
    expect(first.held.evicted).toBe(1);
  });

  it("takes the memory of a close already under way", async () => {
    const budget = new MemoryBudget(2 * GIB);
    const closing = await open(budget, GIB, null);
    await open(budget, GIB, null);
    const asked = budget.claim(GIB);
    await vi.advanceTimersByTimeAsync(500);
    closing.held.claim!.release();
    await vi.advanceTimersByTimeAsync(200);
    await asked;
    expect(budget.used).toBe(2 * GIB);
  });

  it("counts a database that did not close, and keeps looking past it", async () => {
    const budget = new MemoryBudget(2 * GIB);
    const stuck = { tried: 0 };
    // Its close fails, so it gives nothing back and is no candidate again.
    let since: number | null = Date.now() - 3 * EVICT_IDLE_MIN_MS;
    await budget.claim(GIB, { idleSince: () => since, holdsTemporary: async () => true, evict: async () => { stuck.tried++; since = null; } });
    const other = await open(budget, GIB, Date.now() - EVICT_IDLE_MIN_MS);
    await budget.claim(GIB);
    expect([stuck.tried, other.held.evicted]).toEqual([1, 1]);
    expect(budget.used).toBe(2 * GIB);
    const asked = refusal(budget.claim(GIB));
    await vi.advanceTimersByTimeAsync(BUDGET_WAIT_MS);
    expect((await asked).code).toBe("engine_busy");
  });

  it("always fits two, so one load works on a machine smaller than the budget", async () => {
    const budget = new MemoryBudget(GIB);
    await budget.claim(2 * GIB);
    await budget.claim(2 * GIB);
    const third = refusal(budget.claim(1));
    await vi.advanceTimersByTimeAsync(BUDGET_WAIT_MS);
    expect((await third).code).toBe("engine_busy");
  });

  it("gives a claim back once, however often it is released", async () => {
    const budget = new MemoryBudget(4 * GIB);
    const one = await budget.claim(GIB);
    await budget.claim(GIB);
    one.release();
    one.release();
    expect(budget.used).toBe(GIB);
  });

  it("stops waiting when the caller cancels", async () => {
    const budget = new MemoryBudget(2);
    await budget.claim(1);
    await budget.claim(1);
    const abort = new AbortController();
    const asked = refusal(budget.claim(1, undefined, abort.signal));
    abort.abort();
    await vi.advanceTimersByTimeAsync(200);
    expect((await asked).code).toBe("cancelled");
    expect(budget.used).toBe(2);
  });
});

describe("the budget's size", () => {
  it("is half of the machine's memory, or the share DMZ_DUCKDB_TOTAL_MEMORY_FRACTION gives", () => {
    expect(budgetBytes({}, 8 * GIB)).toBe(4 * GIB);
    expect(budgetBytes({ DMZ_DUCKDB_TOTAL_MEMORY_FRACTION: "0.25" }, 8 * GIB)).toBe(2 * GIB);
    for (const wrong of ["0", "-1", "2", "half", ""]) expect(budgetBytes({ DMZ_DUCKDB_TOTAL_MEMORY_FRACTION: wrong }, 8 * GIB)).toBe(4 * GIB);
  });

  it("reads a memory limit as DuckDB writes it, and nothing else", () => {
    expect(memoryLimitBytes("192MiB")).toBe(192 * 1024 ** 2);
    expect(memoryLimitBytes("2 GB")).toBe(2_000_000_000);
    expect(memoryLimitBytes("1.5GiB")).toBe(1.5 * GIB);
    expect(memoryLimitBytes("300mb")).toBe(300_000_000);
    expect(memoryLimitBytes("80%")).toBeNull();
    expect(memoryLimitBytes("lots")).toBeNull();
  });
});
