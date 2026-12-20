// The catalog holds no words for what the web page cannot show: a desktop app's folders, sign-in import and window,
// or a pairing command that no longer exists.
import { describe, expect, it } from "vitest";

import en from "./en.json";
import ptBr from "./pt-br.json";

const RETIRED = [
  "attach.showInFolder", "attach.revealMissing", "attach.revealFailed", "handoff.importSignIn", "botSettings.simple.importLogin",
  "githubSignIn.source.cli", "githubSignIn.cliReason", "placeLook.sidebarColor", "settings.general.startup",
];
const RETIRED_PREFIXES = ["browser.cookieImport.", "settings.openAtLogin", "pair.command."];

describe("retired words", () => {
  it.each([["en", en], ["pt-br", ptBr]])("are gone from the %s catalog", (_locale, catalog) => {
    expect(Object.keys(catalog).filter((key) => RETIRED.includes(key) || RETIRED_PREFIXES.some((prefix) => key.startsWith(prefix)))).toEqual([]);
  });
});
