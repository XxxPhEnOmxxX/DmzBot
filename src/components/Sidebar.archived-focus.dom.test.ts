// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
import { pressKey } from "@/testing/focus-keys";
import { Sidebar } from "./Sidebar";

vi.mock("@/lib/interface-mode", async (original) => ({ ...await original<typeof import("@/lib/interface-mode")>(), useAdvancedMode: () => true }));

const bot = (id: string, hidden: boolean): Bot => ({
  id, name: id, threadId: `${id}-main`, title: "", description: "", color: "green", unread: false, hidden,
  notifications: true, messages: [], modelSelection: { instanceId: "test", model: "test" },
});
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  localStorage.clear();
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

it("gives focus back to the + button after archived bots, opened from its menu, closes", async () => {
  await act(async () => root.render(createElement(BotEditorStore, {
    value: {
      state: { ...initialState, connected: true, bots: [bot("Scout", false), bot("Waffle", true)], selectedId: "Scout", activeView: "chat" },
      dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
    },
    children: createElement(Sidebar, { open: true, onClose: () => {} }),
  })));
  const plus = document.querySelector<HTMLElement>('[aria-label="New or share"]')!;
  plus.focus();
  await act(async () => plus.click());
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((one) => one.textContent!.startsWith("Archived bots"))!;
  item.focus();
  await act(async () => item.click());
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  await act(async () => { pressKey("Escape"); });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(plus);
});
