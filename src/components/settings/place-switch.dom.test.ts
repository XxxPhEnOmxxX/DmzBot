// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { PlaceSwitch } from "./SettingsNav";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("offers main's menu of places beside the place Settings shows, naming the page to open there", async () => {
  const settingsMenu = vi.fn(async () => {});
  vi.stubGlobal("ogb", { workspaces: { settingsPlaces: async () => 3, settingsMenu, onChanged: () => () => {} } });
  flushSync(() => root.render(createElement(PlaceSwitch, { page: "ai" })));
  await vi.waitFor(() => expect(host.querySelector("[data-settings-place-switch]")).not.toBeNull());
  const button = host.querySelector<HTMLButtonElement>("[data-settings-place-switch]")!;
  expect(button.getAttribute("aria-label")).toBe("Switch place");
  expect(button.getAttribute("aria-haspopup")).toBe("menu");
  button.click();
  expect(settingsMenu).toHaveBeenCalledWith("ai");
});

it("offers no switch with one place, in a browser, or on a paired desktop", async () => {
  vi.stubGlobal("ogb", { workspaces: { settingsPlaces: async () => 1, settingsMenu: vi.fn(), onChanged: () => () => {} } });
  flushSync(() => root.render(createElement(PlaceSwitch, { page: "ai" })));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(host.querySelector("[data-settings-place-switch]")).toBeNull();
  vi.stubGlobal("ogb", { remoteClient: { active: true }, workspaces: { settingsPlaces: async () => 3, settingsMenu: vi.fn() } });
  flushSync(() => root.render(createElement(PlaceSwitch, { page: "devices" })));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(host.querySelector("[data-settings-place-switch]")).toBeNull();
});
