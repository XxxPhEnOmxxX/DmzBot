import { describe, expect, it } from "vitest";
import { callInProgress } from "./call-presence";

describe("call presence", () => {
  it("a turn call or a running Live call is a call", () => {
    expect(callInProgress(null, "idle")).toBe(false);
    expect(callInProgress("bot-1", "idle")).toBe(true);
    for (const phase of ["starting", "live", "ending"] as const) expect(callInProgress(null, phase)).toBe(true);
    for (const phase of ["ended", "failed"] as const) expect(callInProgress(null, phase)).toBe(false);
  });
});
