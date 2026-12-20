// Copy can freeze in the boot language in three places: a module-scope table, a message parked in state, and a sentence
// from a plain helper.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { locales } from "@/locales";

const capabilities: DesktopCapabilities = {
  host: { platform: "linux", label: "Ubuntu", session: "x11", packaged: true },
  windowChrome: "native",
  screenPreview: { available: true, interaction: "portal-picker" },
  dictation: { available: false, engine: "none", onDevice: false },
  localComputer: { available: false, support: "supported", enabled: false, status: "disabled" },
};

vi.mock("./DesktopCapabilities", () => ({
  useDesktopCapabilities: () => ({ capabilities, ready: true }),
}));

const { CloudScreenPreview } = await import("./CloudScreenPreview");

afterEach(() => {
  setLocale("en");
});

describe("computer panel translation", () => {
  it("translates the cloud preview in every pack", () => {
    for (const [code, pack] of Object.entries(locales)) {
      setLocale(code);
      const html = renderToStaticMarkup(createElement(CloudScreenPreview, {
        src: null,
        name: "Atlas",
        error: null,
        starting: true,
        opening: false,
        disabled: false,
        onOpen: () => {},
        onRetry: () => {},
      }));
      expect(html, code).toContain(escapeHtml(pack["computer.phase.starting"]!));
    }
  });
});

function escapeHtml(value: string): string {
  return value.replace(/'/g, "&#x27;").replace(/"/g, "&quot;");
}
