import { describe, expect, it } from "vitest";

import { callCapabilityHelp } from "@/lib/call-capability";

function capabilities(
  dictation: DesktopCapabilities["dictation"],
  platform: DesktopCapabilities["host"]["platform"] = "darwin",
): DesktopCapabilities {
  return {
    host: {
      platform,
      label: "macOS",
      session: "unknown",
      packaged: true,
    },
    windowChrome: "mac-inset",
    screenPreview: { available: true, interaction: "direct" },
    dictation,
    localComputer: {
      available: true,
      support: "supported",
      enabled: true,
      status: "ready",
    },
  };
}

describe("call capability guidance", () => {
  it("keeps a local Mac call available when the native speech service exists", () => {
    expect(callCapabilityHelp(capabilities({
      available: true,
      engine: "apple-speech",
      onDevice: true,
    }), true, null)).toBeNull();
  });

  it("keeps Take turns off on Windows until a Fish Audio key is saved, and says where to add one", () => {
    const fish = capabilities({ available: true, engine: "fish-audio", onDevice: false }, "win32");
    expect(callCapabilityHelp(fish, true, "fish")).toEqual({
      label: "Add a Fish Audio or ElevenLabs key to take turns on calls",
      reason: "On this computer, Take turns hears you through Fish Audio or ElevenLabs speech-to-text. Add either key in Settings → AI → Other services.",
    });
    expect(callCapabilityHelp(fish, true, null)).toBeNull();
  });

  it("distinguishes a broken local speech service from an unsupported device", () => {
    expect(callCapabilityHelp(capabilities({
      available: true,
      engine: "apple-speech",
      onDevice: true,
    }), false, null)).toEqual({
      label: "Calls aren't available right now",
      reason: "The speech service is unavailable in this app build. Restart or update DmzBot.",
    });
  });
});
