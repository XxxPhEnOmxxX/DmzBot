import { vi } from "vitest";

/** The clock stands still and the event loop does not: conversations begin a round of it apart (intake.ts). */
export const stillClock = (now: number): void => { vi.useFakeTimers({ now, toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] }); };

/** `ms` go by, and all that is due by then is done. */
export async function goBy(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  for (let round = 0; round < 100; round++) {
    await new Promise<void>((resolve) => { setImmediate(resolve); });
    await vi.advanceTimersByTimeAsync(0);
  }
}
