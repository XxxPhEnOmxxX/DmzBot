import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DataSlots, slotsFor } from "./slots.ts";
import { DataFailure } from "./types.ts";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const code = (promise: Promise<unknown>) => promise.then(() => "taken", (error: unknown) => {
  if (!(error instanceof DataFailure)) throw error;
  return error.error.code;
});

describe("the statements' share of the thread pool", () => {
  it("leaves the server up to four threads, and never less than half of a small pool", () => {
    expect([1, 2, 4, 6, 8, 16, 64].map(slotsFor)).toEqual([1, 1, 2, 3, 4, 12, 60]);
  });

  it("gives a slot back to the one waiting longest", async () => {
    const slots = new DataSlots(1);
    const first = await slots.take();
    const order: string[] = [];
    const second = slots.take().then((release) => { order.push("second"); return release; });
    const third = slots.take().then((release) => { order.push("third"); return release; });
    first();
    (await second)();
    await third;
    expect(order).toEqual(["second", "third"]);
  });

  it("refuses as busy after the wait", async () => {
    const slots = new DataSlots(1);
    await slots.take();
    const asked = code(slots.take());
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await asked).toBe("engine_busy");
  });

  it("takes a cancelled one out of the line, whose slot the next one gets", async () => {
    const slots = new DataSlots(1);
    const first = await slots.take();
    const abort = new AbortController();
    const cancelled = code(slots.take(abort.signal));
    const next = code(slots.take());
    abort.abort();
    expect(await cancelled).toBe("cancelled");
    first();
    expect(await next).toBe("taken");
    const already = code(slots.take(abort.signal));
    expect(await already).toBe("cancelled");
  });

  it("counts a slot given back once, however often", async () => {
    const slots = new DataSlots(2);
    const one = await slots.take();
    await slots.take();
    one();
    one();
    await slots.take();
    const asked = code(slots.take());
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await asked).toBe("engine_busy");
  });
});
