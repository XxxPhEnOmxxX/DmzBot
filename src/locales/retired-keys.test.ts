// The catalog holds no words for what the web page cannot show: a desktop app's folders, sign-in import and window,
// a pairing command that no longer exists, or the Local VM that left the product.
import { describe, expect, it } from "vitest";

import en from "./en.json";
import ptBr from "./pt-br.json";

const RETIRED = [
  "attach.showInFolder", "attach.revealMissing", "attach.revealFailed", "handoff.importSignIn", "botSettings.simple.importLogin",
  "githubSignIn.source.cli", "githubSignIn.cliReason", "placeLook.sidebarColor", "settings.general.startup",
  "canvas.localVm", "settings.desktops.privateLine", "settings.desktops.private", "settings.desktops.setupTitle", "vm.confirm.deleteBotVm",
];
const RETIRED_PREFIXES = ["browser.cookieImport.", "settings.openAtLogin", "pair.command.",
  "vm.perBot.", "vm.main.", "vm.setup.", "vm.safety.", "vm.isolation.", "vm.idle.", "vm.stopped.", "settings.desktops.step"];

describe("retired words", () => {
  it.each([["en", en], ["pt-br", ptBr]])("are gone from the %s catalog", (_locale, catalog) => {
    expect(Object.keys(catalog).filter((key) => RETIRED.includes(key) || RETIRED_PREFIXES.some((prefix) => key.startsWith(prefix)))).toEqual([]);
  });
});
