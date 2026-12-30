// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ConfirmDialog } from "./ConfirmDialog";
import { phoneLayerBack, phoneLayerCount } from "@/lib/phone-layers";

let root: Root;
const onCancel = vi.fn();
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); onCancel.mockReset(); root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const show = (pending?: boolean) => act(async () => root.render(createElement(ConfirmDialog, { open: true, title: "Delete?", body: "All of it.", confirmLabel: "Delete", pending, onCancel, onConfirm: () => {} })));
const escape = () => act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })); });
const outside = () => act(async () => { document.querySelector("[role=alertdialog]")!.parentElement!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });

it("closes with Escape and with a press outside", async () => {
  await show();
  await escape();
  expect(onCancel).toHaveBeenCalledTimes(1);
  await outside();
  expect(onCancel).toHaveBeenCalledTimes(2);
});

it("stays, like its Cancel button, while what was confirmed is under way", async () => {
  await show(true);
  await escape();
  await outside();
  expect(onCancel).not.toHaveBeenCalled();
  await show(false);
  await escape();
  expect(onCancel).toHaveBeenCalledOnce();
});

it("shows its Cancel button as off while it is, and only then", async () => {
  const cancel = () => [...document.querySelectorAll("button")].find(({ textContent }) => textContent === "Cancel")!;
  await show(true);
  expect(cancel().disabled).toBe(true);
  expect(cancel().className).toContain("disabled:opacity-50");
  expect(cancel().className, "no fill under the pointer while it is off").not.toMatch(/(^| )hover:/);
  await show();
  expect(cancel().disabled).toBe(false);
});

it("is what a phone's back closes while it shows, and is left alone while what was confirmed is under way", async () => {
  await show(true);
  expect(phoneLayerCount()).toBe(1);
  await act(async () => phoneLayerBack());
  expect(onCancel).not.toHaveBeenCalled();
  await show(false);
  await act(async () => phoneLayerBack());
  expect(onCancel).toHaveBeenCalledOnce();
  await act(async () => root.render(null));
  expect(phoneLayerCount()).toBe(0);
});
