// @vitest-environment happy-dom
// The account's language arrives after the first draw: the bar draws again in it (2026-12-29).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { StoreProvider } from "@/state/store";
import { Sidebar } from "./Sidebar";

let root: Root;
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  setLocale("en");
  vi.unstubAllGlobals();
});

it("draws again when the page's language changes, with nothing else changing", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Sidebar, { open: true, onClose: () => {} }))));
  expect(container.querySelector('[aria-label="New or share"]')).not.toBeNull();
  await act(async () => { setLocale("pt-br"); });
  expect(container.querySelector('[aria-label="Criar ou compartilhar"]'), "the bar still speaks the old language").not.toBeNull();
});
