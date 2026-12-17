// @vitest-environment happy-dom
// "About you" in server mode lists what bots learned about the person, with a way to remove each.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale, t } from "@/lib/i18n";
import { initialState, StoreContext } from "@/state/store";
import { buttonText, scriptFetch } from "@/testing/identity-dom";
import { AboutMeSettings } from "./AboutMeSettings";

vi.mock("@/state/per-person", () => ({ usePerPerson: () => true }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const settle = async () => { for (let i = 0; i < 12; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };

it("lists the person's learned facts and removes one, rewriting About you", async () => {
  const fact = { id: "f1", text: "Is vegetarian", botName: "DmzBot", at: 1 };
  const { sent } = scriptFetch([
    { match: "/api/me", method: "GET", body: { aboutMe: "- Is vegetarian" } },
    { match: "/api/me/learned", method: "GET", body: { learned: [fact] } },
    { match: "/api/me/learned/f1/remove", method: "POST", body: { aboutMe: "", learned: [] } },
  ]);
  act(() => root.render(createElement(StoreContext.Provider, { value: { state: { ...initialState, bots: [] }, dispatch: () => {} } as never }, createElement(AboutMeSettings))));
  await settle();
  expect(host.textContent).toContain("Is vegetarian");
  await act(async () => buttonText(host, t("settings.profile.learned.remove"))!.click());
  await settle();
  expect(sent).toContainEqual(expect.objectContaining({ method: "POST", path: "/api/me/learned/f1/remove" }));
  expect(host.querySelector("textarea")!.value).toBe("");
  expect(buttonText(host, t("settings.profile.learned.remove"))).toBeNull();
});
