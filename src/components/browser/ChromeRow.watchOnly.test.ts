// Who may only view a bot watches its browser: the panel offers no control, and says why (decisions.md#controle-do-navegador).
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { liveControl } from "@/lib/browser-stream-v1";
import { setLocale } from "@/lib/i18n";
import { ChromeRow } from "./ChromeRow";

const props: ComponentProps<typeof ChromeRow> = {
  botName: "Scout", tabs: [], nav: { url: "about:blank", loading: false, canGoBack: false, canGoForward: false },
  connected: true, control: null, takeStatus: "", commandsReady: false, closesLastTab: false, profileName: "Work", fullscreen: false, maximized: false, menu: null,
  onCommand: vi.fn(), onAddress: vi.fn(), onTake: vi.fn(), onHandBack: vi.fn(), onFullscreen: vi.fn(), onMaximize: vi.fn(), onProfiles: vi.fn(),
};
const pill = (canOperate: boolean) => renderToStaticMarkup(createElement(ChromeRow, { ...props, control: { canOperate, controller: "agent", generation: 1, dialog: null } }))
  .match(/<button[^>]*data-pill="bot".*?<\/button>/u)![0];

describe("a browser someone may only watch", () => {
  it("offers no take-control, and says why", () => {
    setLocale("en");
    expect(pill(false)).toContain('disabled=""');
    expect(pill(false)).toContain('title="You can view Scout, not chat with it."');
    expect(pill(false)).not.toContain("Take control");
    expect(pill(true)).toContain("Take control");
    expect(pill(true)).not.toContain('disabled=""');
  });

  it("reads on the phone view what the server says the person may do", () => {
    expect(liveControl({ held: false, canOperate: false }, 1).canOperate).toBe(false);
    expect(liveControl({ held: false }, 1).canOperate).toBe(true);
  });
});
