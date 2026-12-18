import { expect, it } from "vitest";
import { piMessageUsage } from "./pi-usage.ts";

it("reports the cache a pi call wrote beside its context, and none when pi has no count", () => {
  expect(piMessageUsage({ input: 10, cacheRead: 200, cacheWrite: 30, output: 5 })).toEqual({ input: 210, output: 5, cachedInput: 200, cacheWrite: 30, contextTokens: 240 });
  expect(piMessageUsage({ input: 10, cacheRead: 200, output: 5 })).toEqual({ input: 210, output: 5, cachedInput: 200, contextTokens: 210 });
});
