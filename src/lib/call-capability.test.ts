import { describe, expect, it } from "vitest";
import { callCapabilityHelp } from "./call-capability";
import { t } from "./i18n";

const caps = (dictation: Partial<DesktopCapabilities["dictation"]>) =>
  ({ host: { platform: "other" }, dictation: { available: false, engine: "fish-audio", onDevice: false, ...dictation } }) as DesktopCapabilities;

describe("callCapabilityHelp", () => {
  it("explains a browser without a secure microphone", () => {
    expect(callCapabilityHelp(caps({ reasonCode: "microphone-unavailable" }), true, null)).toEqual({
      label: t("call.capability.turnsNeedSecureMic" as never),
      reason: t("call.capability.turnsNeedSecureMicReason" as never),
    });
  });
  it("keeps the other reasons", () => {
    expect(callCapabilityHelp(caps({ available: true }), true, "fish")?.label).toBe(t("call.capability.turnsNeedFishKey"));
    expect(callCapabilityHelp(caps({ available: true }), true, null)).toBeNull();
  });
});
