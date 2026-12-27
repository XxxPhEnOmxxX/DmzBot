// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { initialState, StoreContext, type AppState, type Bot } from "@/state/store";
import { pressKey, tabbable } from "@/testing/focus-keys";
import { ArchivedBotsPanel } from "./ArchivedBotsPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const archived = (name: string): Bot => ({
  id: name, threadId: `${name}-main`, name, title: "", description: "", notifications: true, color: "green",
  unread: false, hidden: true, modelSelection: { instanceId: "test", model: "test" }, messages: [],
});

let root: Root;
function Host({ bots }: { bots: Bot[] }) {
  const [open, setOpen] = useState(false);
  return createElement("div", null,
    createElement("button", { type: "button", "data-opener": "", onClick: () => setOpen(true) }, "Open"),
    open ? createElement(ArchivedBotsPanel, { bots, onClose: () => setOpen(false), onRestored: () => {} }) : null,
  );
}
const render = (bots: Bot[]) => act(async () => root.render(createElement(StoreContext.Provider,
  { value: { state: { ...initialState, bots } as AppState, dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn() } as never },
  createElement(Host, { bots }))));
const opener = () => document.querySelector<HTMLElement>("[data-opener]")!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

beforeEach(async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await render([archived("Waffle"), archived("Crumb")]);
  opener().focus();
  await act(async () => opener().click());
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

it("keeps Tab and Shift+Tab inside", () => {
  const controls = tabbable(dialog()!);
  controls.at(-1)!.focus();
  expect(pressKey("Tab").defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(controls[0]);
  expect(pressKey("Tab", { shiftKey: true }).defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(controls.at(-1));
});

it("closes on Escape and gives focus back to what opened it", async () => {
  await act(async () => { pressKey("Escape"); });
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(opener());
});

it("takes focus back when the row that had it leaves the list", async () => {
  dialog()!.querySelector<HTMLElement>('[aria-label="Delete Crumb"]')!.focus();
  await render([archived("Waffle")]);
  expect(document.activeElement).toBe(dialog());
});
