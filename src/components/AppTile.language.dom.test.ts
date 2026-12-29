// @vitest-environment happy-dom
// A tile is memoised: the account's language, which arrives after the first draw, has to reach it (2026-12-29).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { setLocale, t } from "@/lib/i18n";
import { AppTile, type AppTileProps } from "./AppTile";

let root: Root;
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  setLocale("en");
  vi.unstubAllGlobals();
});

it("draws again when the page's language changes, with the same props", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  const nothing = () => {};
  const props: AppTileProps = {
    card: { slug: "gmail", label: "Gmail", blurb: "mail", logo: null, domain: null }, serviceStatus: undefined, pendingUrl: undefined, aliasDraft: null, busy: false, configured: true,
    inventoryPhase: "ready", mode: null, usedBy: [], limited: false, canChangeBots: true, releaseLine: null, whom: null,
    actions: { connect: nothing, openUrl: nothing, toggleAlias: nothing, setAliasDraft: nothing, aliasRequired: nothing, changeBots: nothing, disconnect: nothing, openBotApps: nothing, chooseWhom: nothing },
  } as unknown as AppTileProps;
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(createElement(AppTile, props)));
  const before = t("connectors.action.connect");
  expect(container.textContent).toContain(before);
  await act(async () => { setLocale("pt-br"); });
  expect(t("connectors.action.connect")).not.toBe(before);
  expect(container.textContent).toContain(t("connectors.action.connect"));
});
