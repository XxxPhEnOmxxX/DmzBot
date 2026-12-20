import { afterEach, describe, expect, it, vi } from "vitest";

// On the web there is no desktop bridge (`window.ogb`): what the page can do is what a browser can do, and only
// dictation is decided at run time, by whether the page may record.
afterEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
});

function pageThatMayRecord(may: boolean) {
  vi.stubGlobal("window", { isSecureContext: may });
  vi.stubGlobal("navigator", { mediaDevices: may ? { getUserMedia: () => Promise.resolve() } : undefined });
}

describe("what the page can do, as a browser", () => {
  it("is a browser window with no screen preview and no local computer, and dictates through Fish Audio where it may record", async () => {
    pageThatMayRecord(true);
    const { browserCapabilities } = await import("./browser-capabilities");
    expect(browserCapabilities()).toEqual({
      host: { platform: "other", label: "Browser", session: "unknown", packaged: false },
      screenPreview: { available: false, interaction: "none", reasonCode: "desktop-app-required" },
      dictation: { available: true, engine: "fish-audio", onDevice: false },
      localComputer: { available: false, support: "unsupported", enabled: false, status: "unavailable", reasonCode: "desktop-app-required" },
    });
  });

  it("says why dictation is off where the page may not record (no secure context or no microphone API)", async () => {
    pageThatMayRecord(false);
    const { browserCapabilities } = await import("./browser-capabilities");
    expect(browserCapabilities().dictation).toEqual({ available: false, engine: "fish-audio", onDevice: false, reasonCode: "microphone-unavailable" });
  });
});
