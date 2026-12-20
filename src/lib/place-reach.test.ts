import { describe, expect, it } from "vitest";

import { placeDiagnosis } from "./place-reach";
import { remoteAccessDiagnosisText } from "./remote-access-diagnosis";

// `reach` is what the desktop's check (electron/place-reach.mjs) said for this state, cause and address.
const nuc = { name: "Office NUC", address: "http://192.168.1.40:8799", status: "offline" as const, reach: "not-running" as const };

describe("a saved computer that can't be reached", () => {
  it("checks step by step, stops at the first that failed, and copies only words and codes", () => {
    const diagnosis = placeDiagnosis(nuc, "0.1.181")!;
    expect(diagnosis.steps.map((step) => [step.id, step.result])).toEqual([["reach", "ok"], ["app", "failed"], ["signin", "unchecked"], ["version", "unchecked"]]);
    expect(diagnosis.next).toHaveLength(1);
    const copied = remoteAccessDiagnosisText(diagnosis);
    expect(copied).toContain("state: not-running");
    expect(copied).not.toContain("192.168.1.40");
  });

  it("names the private network as a step only when it is what failed", () => {
    expect(placeDiagnosis({ ...nuc, reach: "not-answering" })!.steps[0]!.id).toBe("reach");
    expect(placeDiagnosis({ ...nuc, reach: "tailscale-off" })!.steps.map((step) => [step.id, step.result])[0]).toEqual(["network", "failed"]);
  });

  it("has no check for a place that gave no reason", () => {
    const { reach: _reach, ...unknown } = nuc;
    expect(placeDiagnosis(unknown)).toBeNull();
  });
});
