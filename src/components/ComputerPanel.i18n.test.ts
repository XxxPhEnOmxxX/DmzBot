// Copy can freeze in the boot language in three places: a module-scope table, a message parked in state, and a sentence
// from a plain helper.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

import { setLocale } from "@/lib/i18n";
import { locales } from "@/locales";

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
