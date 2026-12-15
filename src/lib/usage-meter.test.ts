import { describe, expect, it } from "vitest";
import { meterBand, NEAR_LIMIT_PERCENT } from "./usage-meter";

describe("how full an allowance is", () => {
  it("is near its limit from 80% and at it from 100%", () => {
    expect(NEAR_LIMIT_PERCENT).toBe(80);
    expect([0, 79, 80, 99, 100].map(meterBand)).toEqual(["ok", "ok", "near", "near", "full"]);
  });
});
