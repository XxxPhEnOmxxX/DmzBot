import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { appVersion } from "@/lib/app-links";
import { setLocale } from "@/lib/i18n";
import { AboutDialog } from "./AboutDialog";

function about(page: object): string {
  vi.stubGlobal("window", page);
  return renderToStaticMarkup(createElement(AboutDialog, { open: true, onClose: () => {} }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  setLocale("en");
});

describe("About", () => {
  it("leads with the MegaDmz signature, not the app icon", () => {
    const html = about({ location: { host: "bots.example.test" } });
    expect(html).toContain('data-brand-signature="main"');
    expect(html).not.toContain("/app-icon.svg");
  });

  it("in the app on this computer, shows the app's own version on one line", () => {
    const html = about({ ogb: { platform: "darwin", app: { version: "0.1.127", ownPage: true } }, location: { host: "127.0.0.1:8799" } });
    expect(html).toContain(">Version 0.1.127 · macOS</p>");
    expect(html).not.toContain("Connected to");
  });

  it("in a browser, keeps the page's version on one line", () => {
    const html = about({ location: { host: "bots.example.test" } });
    expect(html).toContain(`>Version ${appVersion()}</p>`);
    expect(html).not.toContain("Connected to");
  });

  it("in an app too old to say which version it is, keeps the page's version as before", () => {
    const html = about({ ogb: { platform: "darwin" }, location: { host: "bots.example.test" } });
    expect(html).toContain(`>Version ${appVersion()} · macOS</p>`);
    expect(html).not.toContain("Connected to");
  });

  it.each([
    ["en", "by MegaDmz.", ">Docs<", ">License<"],
    ["pt-br", "da MegaDmz, parceria entre Megatech e DMZ Soluções.", ">Documentação<", ">Licença<"],
  ])("in %s, names the company without naming a license or linking to one", (locale, credit, docsLink, licenseLink) => {
    setLocale(locale);
    const html = about({ location: { host: "bots.example.test" } });
    expect(html).toContain(credit);
    expect(html).toContain(docsLink);
    expect(html).not.toContain("Apache");
    expect(html).not.toContain(licenseLink);
  });
});
