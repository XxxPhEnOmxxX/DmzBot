// @vitest-environment happy-dom
// "About you" in server mode has the person's own picture, written through their own profile and never the server's.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale, t } from "@/lib/i18n";
import { initialState, StoreContext } from "@/state/store";
import { buttonText, scriptFetch } from "@/testing/identity-dom";
import { ProfileFields } from "./ProfileSettings";

vi.mock("@/state/per-person", () => ({ usePerPerson: () => true }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => ({ status: "server", me: { person: { name: "Ana", email: "ana@example.test" } } }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const settle = async () => { for (let i = 0; i < 12; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };

it("shows the person's picture and removes it through their own profile", async () => {
  const { sent } = scriptFetch([
    { match: "/api/me", method: "GET", body: { aboutMe: "" } },
    { match: "/api/me/learned", method: "GET", body: { learned: [] } },
    { match: "/api/me", method: "PUT", body: { name: "Ana", email: "ana@example.test", aboutMe: "" } },
  ]);
  const dispatch = vi.fn();
  const state = { ...initialState, bots: [], config: { profile: { name: "Ana", email: "", avatarUrl: "/api/attachments/a.webp" } } };
  act(() => root.render(createElement(StoreContext.Provider, { value: { state, dispatch } as never }, createElement(ProfileFields))));
  await settle();
  expect(host.querySelector('img[src="/api/attachments/a.webp"]')).not.toBeNull();
  await act(async () => buttonText(host, t("settings.profile.avatar.remove"))!.click());
  await settle();
  expect(sent).toContainEqual(expect.objectContaining({ method: "PUT", path: "/api/me" }));
  expect(sent.some((request) => request.path === "/api/config" && request.method === "PUT")).toBe(false);
  expect(dispatch).toHaveBeenCalledWith({ type: "profileSaved", profile: { avatarUrl: undefined } });
});
