import { describe, expect, it } from "vitest";

import { remoteAccessDiagnosisText, remoteAccessStepMark, type RemoteAccessDiagnosis } from "./remote-access-diagnosis";

const diagnosis: RemoteAccessDiagnosis = {
  headline: "Nothing is running there.",
  steps: [
    { id: "reach", label: "Reaching it", result: "ok", reason: "Something answers." },
    { id: "app", label: "DmzBot", result: "failed", reason: "Nothing is running there." },
    { id: "signin", label: "Signed in", result: "unchecked", reason: "Not checked." },
  ],
  next: ["Open DmzBot there."],
  facts: [["kind", "computer_or_server"], ["state", "not-running"]],
  failed: true,
};

describe("the connection check text", () => {
  it("copies the headline, each step, what to try and the facts as one block", () => {
    const lines = remoteAccessDiagnosisText(diagnosis).split("\n");
    expect(lines[0]).toBe("DmzBot remote access: Nothing is running there.");
    expect(lines).toContain(`Reaching it: ${remoteAccessStepMark("ok")} · Something answers.`);
    expect(lines).toContain(`DmzBot: ${remoteAccessStepMark("failed")} · Nothing is running there.`);
    expect(lines).toContain("- Open DmzBot there.");
    expect(lines).toContain("state: not-running");
  });

  it("leaves out the list of what to try when nothing failed", () => {
    const text = remoteAccessDiagnosisText({ ...diagnosis, next: [], failed: false });
    expect(text).not.toContain("\n- ");
  });
});
