// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { initialState, StoreContext, type AppState } from "@/state/store";
import { BrowserViewerPill } from "./viewer-pill-host";

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 0)); });
const button = (name: string) => [...container.querySelectorAll("button")].find((one) => one.textContent?.trim() === name || one.getAttribute("aria-label") === name);

it("during a request, I'm done answers it and folds the viewer", async () => {
  const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetch);
  const help = { botId: "scout", threadId: "t1", messageId: "m1", site: "", place: "browser" as const, instruction: "Sign in." };
  const state = { ...initialState, computerControl: { scout: { held: false, helpReason: null, help } } } as unknown as AppState;
  const value = { state, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  const onCollapse = vi.fn();
  await act(async () => root.render(createElement(StoreContext.Provider, { value },
    createElement(BrowserViewerPill, { bot: { id: "scout" }, you: true, pending: false, onTake: vi.fn(), onStop: vi.fn(), onCollapse }))));
  await act(async () => button("I'm done")!.click()); await settle();
  expect(String(fetch.mock.calls[0]?.[0])).toContain("/api/bots/scout/sign-in-cards/m1/done");
  expect(onCollapse).toHaveBeenCalledOnce();
});
