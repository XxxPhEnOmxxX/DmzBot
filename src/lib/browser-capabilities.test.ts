import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
      windowChrome: "native",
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

  it.each([true, false])("is what the provider and the first read give the whole page, with no bridge (may record: %s)", async (may) => {
    pageThatMayRecord(may);
    const { browserCapabilities } = await import("./browser-capabilities");
    const { DesktopCapabilitiesProvider, useDesktopCapabilities } = await import("@/components/DesktopCapabilities");
    const { initialDesktopCapabilities } = await import("./desktop");
    const Probe = () => createElement("i", { "data-caps": JSON.stringify(useDesktopCapabilities().capabilities) });
    const html = renderToStaticMarkup(createElement(DesktopCapabilitiesProvider, null, createElement(Probe)));
    expect(html).toContain(`data-caps="${JSON.stringify(browserCapabilities()).replaceAll('"', "&quot;")}"`);
    expect(initialDesktopCapabilities()).toEqual(browserCapabilities());
  });
});
