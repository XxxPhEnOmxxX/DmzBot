import { describe, expect, it } from "vitest";

import { approvalModeOptionsFor, shownApprovalMode, simpleApprovalName } from "./approval-mode-options";

describe("simpleApprovalName", () => {
  it.each(["codex", "claudeAgent", "antigravityAgent"])("names every level as Advanced mode's selector does for %s", (driverKind) => {
    for (const option of approvalModeOptionsFor(driverKind)) {
      if (option.mode === "custom") continue;
      expect(simpleApprovalName(option.mode, driverKind)).toBe(option.label);
    }
  });

  it("keeps Custom short, without the config file Advanced mode names", () => {
    expect(simpleApprovalName("custom", "codex")).toBe("Custom");
  });
});

describe("shownApprovalMode", () => {
  it("shows Antigravity's old Auto as Ask, and every other level as saved", () => {
    expect(shownApprovalMode("antigravityAgent", "auto")).toBe("ask");
    expect(shownApprovalMode("antigravityAgent", "full")).toBe("full");
    expect(shownApprovalMode("claudeAgent", "auto")).toBe("auto");
  });
});
