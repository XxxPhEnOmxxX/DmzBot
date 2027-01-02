// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";

import { t } from "@/lib/i18n";
import { Details } from "./Details";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
const draw = (props: { anchor?: string; openFor?: boolean }, ...children: ReactNode[]) =>
  act(async () => root.render(createElement(Details, { ...props, children })));
const button = () => host.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
const content = () => document.getElementById(button().getAttribute("aria-controls")!)!;
const isOpen = () => {
  expect(button().getAttribute("aria-expanded")).toBe(String(!content().hidden));
  return !content().hidden;
};

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

it("starts collapsed, and its button opens and closes it", async () => {
  await draw({}, "git status");
  expect(button().textContent).toBe(t("details.title"));
  expect(content().textContent).toBe("git status");
  expect(isOpen()).toBe(false);
  await act(async () => button().click());
  expect(isOpen()).toBe(true);
  await act(async () => button().click());
  expect(isOpen()).toBe(false);
});

it("opens when what was asked for is inside it, from the start or later", async () => {
  await draw({ openFor: true }, "a");
  expect(isOpen()).toBe(true);
  await act(async () => root.render(null));
  await draw({ openFor: false }, "a");
  expect(isOpen()).toBe(false);
  await draw({ openFor: true }, "a");
  expect(isOpen()).toBe(true);
});

it("stays as the person left it until it is asked for again", async () => {
  await draw({ openFor: true }, "a");
  await act(async () => button().click());
  await draw({ openFor: true }, "b");
  expect(isOpen()).toBe(false);
  await draw({ openFor: false }, "b");
  expect(isOpen()).toBe(false);
  await draw({ openFor: true }, "b");
  expect(isOpen()).toBe(true);
  await draw({ openFor: false }, "b");
  expect(isOpen()).toBe(true);
});

it("keeps nothing: drawn again, it is collapsed", async () => {
  await draw({}, "a");
  await act(async () => button().click());
  await act(async () => root.render(null));
  await draw({}, "a");
  expect(isOpen()).toBe(false);
});

it("is not drawn without children", async () => {
  await draw({ openFor: true });
  expect(host.innerHTML).toBe("");
  await draw({ openFor: true }, null, false, undefined, "");
  expect(host.innerHTML).toBe("");
});

it("carries the anchor a search or a link looks for", async () => {
  await draw({ anchor: "backup-model" }, "a");
  expect(host.querySelector('[data-settings-block="backup-model"]')!.contains(button())).toBe(true);
  await draw({}, "a");
  expect(host.querySelector("[data-settings-block]")).toBeNull();
});
