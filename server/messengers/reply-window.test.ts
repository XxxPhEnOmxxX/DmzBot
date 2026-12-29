import { describe, expect, it } from "vitest";

import { openUntil, WINDOW_SLACK_MS } from "./reply-window.ts";

const HOUR = 60 * 60_000, MINUTE = 60_000, DAY = { replyWindowMs: 24 * HOUR }, WROTE = 1_800_000_000_000;

describe("how long someone may be answered in free words", () => {
  it("is until a little before the service closes, counted from when they wrote", () => {
    const until = openUntil(DAY, WROTE)!;
    expect(until).toBe(WROTE + 24 * HOUR - WINDOW_SLACK_MS);
    expect(WINDOW_SLACK_MS).toBe(5 * MINUTE);
    expect(WROTE + 23 * HOUR + 54 * MINUTE < until).toBe(true);
    expect(WROTE + 23 * HOUR + 56 * MINUTE < until).toBe(false);
  });

  it("has no end where the service sets none", () => {
    expect(openUntil({ replyWindowMs: null }, WROTE)).toBeNull();
    expect(openUntil({ replyWindowMs: null }, null)).toBeNull();
  });

  it("never opened for who never wrote, however short the window", () => {
    expect(openUntil(DAY, null)).toBe(0);
    expect(openUntil({ replyWindowMs: MINUTE }, WROTE)).toBeLessThanOrEqual(WROTE);
  });
});
