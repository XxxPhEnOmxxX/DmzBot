// @vitest-environment happy-dom
// Settings → Language: the pick shows at once and is saved on the account, which every other browser follows.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/state/store-select", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store-select")>(),
  useStoreSelector: (pick: (state: object) => unknown) => pick({ config: { language: "pt-br" } }),
}));

const { LanguageRow } = await import("./AppSettingsRows");
const { followAccountLanguage, languageChoice, setLanguageChoice } = await import("@/lib/language-preference");
const { loadLocale } = await import("@/lib/i18n");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
let status = 200;
let sent: [string, unknown][] = [];

beforeEach(() => {
  status = 200; sent = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    sent.push([String(url), JSON.parse(String(init?.body))]);
    return Response.json({}, { status });
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => setLanguageChoice(""));
  localStorage.removeItem("dmz-language");
  act(() => root.render(createElement(LanguageRow)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const select = () => host.querySelector("select")!;
async function pick(value: string) {
  await act(async () => {
    select().value = value;
    select().dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("the language row", () => {
  it("saves the pick on the account", async () => {
    await pick("en");
    expect(sent).toEqual([["/api/identity/me/language", { language: "en" }]]);
    expect(languageChoice()).toBe("en");
    await pick("");
    expect(sent[1]).toEqual(["/api/identity/me/language", { language: "" }]);
    expect(languageChoice()).toBeNull();
  });

  it("shows automatic as automatic, though the server has a language", () => {
    expect(select().value).toBe("");
  });

  // An account or a browser can still hold the tag in another case (2026-12-26-05).
  it.each(["pt-BR", "pt", "PT-br"])("shows %s as the Portuguese it is, from the account or this browser", (held) => {
    act(() => followAccountLanguage(held));
    expect(select().value).toBe("pt-br");
    act(() => { followAccountLanguage(""); setLanguageChoice(held); });
    expect(select().value).toBe("pt-br");
  });

  // The row sits on a page marked "Saved in this browser" (2026-12-26-04).
  it.each([
    ["en", "Your choice applies to your account, in any browser."],
    ["pt-br", "A escolha vale para a sua conta, em qualquer navegador."],
  ])("says in %s that the pick is the account's, not this browser's", async (code, note) => {
    await act(async () => { await loadLocale(code); });
    act(() => root.render(createElement(LanguageRow, { simple: true, key: code })));
    expect(host.textContent).toContain(note);
    act(() => root.render(createElement(LanguageRow, { key: `${code}-advanced` })));
    expect(host.textContent).toContain(note);
  });

  it("goes back when the account refuses the pick", async () => {
    status = 500;
    await pick("en");
    expect(languageChoice()).toBeNull();
  });
});
