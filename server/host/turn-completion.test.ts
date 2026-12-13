import { expect, it } from "vitest";
import { classifyCompletion } from "./turn-completion.ts";

const done = { ok: true, turnId: "t", stopReason: "end_turn" };
const signals = { turnId: "t", personStopped: false, stopped: false, replayed: false };
it("Ipê requires a matching successful terminal with no stop, denial or saved replay", () => {
  expect(classifyCompletion(done, signals).success).toBe(true);
  for (const change of [{ personStopped: true }, { stopped: true }, { replayed: true }, { turnId: "other" }, { turnId: undefined }]) {
    expect(classifyCompletion(done, { ...signals, ...change }).success).toBe(false);
  }
  for (const change of [{ ok: false }, { denials: ["x"] }, { stopReason: "max_tokens" }, { stopReason: "interrupted" }]) {
    expect(classifyCompletion({ ...done, ...change }, signals).success).toBe(false);
  }
});
