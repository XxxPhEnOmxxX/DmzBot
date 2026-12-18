// @vitest-environment happy-dom
// The line under a settings page's title holds an avatar, which is a block: it must not sit inside a paragraph.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";

import { initialState, StoreContext } from "@/state/store";
import { fullContext, pageById } from "./settings-index";
import { SettingsPageHeader } from "./SettingsPageHeader";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("puts no block inside a paragraph on Your account", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const header = createElement(SettingsPageHeader, { page: pageById("account"), ctx: fullContext(), place: { name: "Fixture office", kind: "server", color: null, named: true }, narrow: false });
  act(() => root.render(createElement(StoreContext.Provider, { value: { state: { ...initialState, bots: [] }, dispatch: () => {} } as never }, header)));
  expect(host.querySelector("[data-settings-scope]")).not.toBeNull();
  expect(host.querySelector("p div")).toBeNull();
  act(() => root.unmount());
});
