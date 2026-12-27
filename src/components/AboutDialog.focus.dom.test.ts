// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { pressKey, tabbable } from "@/testing/focus-keys";
import { AboutDialog } from "./AboutDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
function Host() {
  const [open, setOpen] = useState(false);
  return createElement("div", null,
    createElement("button", { type: "button", "data-opener": "", onClick: () => setOpen(true) }, "Open"),
    createElement(AboutDialog, { open, onClose: () => setOpen(false) }),
  );
}
const opener = () => document.querySelector<HTMLElement>("[data-opener]")!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

beforeEach(async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(Host)));
  opener().focus();
  await act(async () => opener().click());
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

it("starts on Close and keeps Tab and Shift+Tab inside", () => {
  const controls = tabbable(dialog()!);
  expect(document.activeElement).toBe(controls.at(-1));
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
