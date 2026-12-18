// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";

import { AppTileView, type AppTileProps } from "./AppTile";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("an app tile that is each person's own and closed on this server", () => {
  it.each([["sandbox", "company's account isn't used"], ["checking", "still checking its bot sandbox"]] as const)("shows why and takes no Connect (%s)", async (blocked, words) => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const props = { card: { slug: "gmail", label: "Gmail", blurb: "Mail" }, serviceStatus: { connected: false, own: true, blocked }, pendingUrl: undefined, aliasDraft: null,
      busy: false, configured: true, inventoryPhase: "ready", mode: "self-hosted", policy: undefined, usedBy: [], limited: [], canChangeBots: false, whom: null, actions: {} } as unknown as AppTileProps;
    await act(async () => { root.render(createElement(AppTileView, props)); });
    expect(host.querySelector('[data-app-blocked="gmail"]')?.textContent).toContain(words);
    expect(host.querySelector("button")!.disabled).toBe(true);
    await act(async () => { root.unmount(); });
  });
});
