import { expect, it } from "vitest";
import { promptTokenUsage } from "./prompt-usage.ts";

it("reads the reasoning and cache write an ACP prompt reply reports, and leaves out what it does not", () => {
  expect(promptTokenUsage({ stopReason: "end_turn", usage: { inputTokens: 100, outputTokens: 40, thoughtTokens: 12, cachedWriteTokens: 30, totalTokens: 140 } }))
    .toEqual({ input: 100, output: 40, reasoning: 12, cacheWrite: 30 });
  expect(promptTokenUsage({ stopReason: "end_turn", _meta: { inputTokens: 100, outputTokens: 40, thoughtTokens: 0, cachedWriteTokens: 0 } }))
    .toEqual({ input: 100, output: 40, reasoning: 0, cacheWrite: 0 });
  expect(promptTokenUsage({ stopReason: "end_turn", usage: { inputTokens: 100, outputTokens: 40 } })).toEqual({ input: 100, output: 40 });
  expect(promptTokenUsage({ stopReason: "end_turn", usage: { inputTokens: 100, outputTokens: 40, thoughtTokens: "9", cachedWriteTokens: -1 } }))
    .toEqual({ input: 100, output: 40 });
});
