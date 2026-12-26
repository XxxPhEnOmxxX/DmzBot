// Desktops & browser is a web page on a server: its words never place the bots on the reader's own computer, in a
// desktop app that quits, or in a Chrome lent by a Mac or PC.
import { describe, expect, it } from "vitest";

import en from "./en.json";
import ptBr from "./pt-br.json";

const KEYS = [
  "settings.desktops.cloudLine", "settings.desktops.serversLine", "settings.desktops.detailsLine",
  "settings.browser.idleTimeoutHint", "settings.browser.proxyDetail", "settings.browser.proxyConfigured", "settings.browser.proxyInactive",
  "settings.browser.noChrome", "settings.browser.noChromeFix", "settings.browser.noChromeMyChrome",
  "settings.profiles.myChromeUnavailable",
] as const;

const THIS_COMPUTER = {
  en: /this computer|your own computer|desktop app|app quits|Mac or PC|local destinations/i,
  "pt-br": /neste computador|seu próprio computador|app para computador|app fechar|Mac ou PC|destinos .*locais/i,
};

describe("Desktops & browser wording", () => {
  it.each([["en", en], ["pt-br", ptBr]] as const)("has no word for the reader's own computer in %s", (locale, catalog) => {
    for (const key of KEYS) expect((catalog as Record<string, string>)[key], key).not.toMatch(THIS_COMPUTER[locale]);
  });

  it("says Never keeps a browser open while the server runs", () => {
    expect(en["settings.browser.idleTimeoutHint"]).toContain("as long as the server runs");
    expect(ptBr["settings.browser.idleTimeoutHint"]).toContain("enquanto o servidor estiver ligado");
  });
});

// A desktop belongs to the bots in no group or to a group (2026-12-13-11): the map's panel names no department.
describe("the map's desktops panel", () => {
  it.each([["en", en], ["pt-br", ptBr]] as const)("speaks of groups in %s", (_locale, catalog) => {
    const named = Object.entries(catalog as Record<string, string>)
      .filter(([key, value]) => key.startsWith("canvasComputers.") && /department|departamento|\bteam\b|equipe/i.test(value.replace(/\{\w+\}/g, "")));
    expect(named).toEqual([]);
  });
});
