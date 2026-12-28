import { describe, expect, it } from "vitest";

import { anySidePanel, botPanelFloats, onlyNarrowSidePanels, panelsMovingSidebar, sidebarFoldsForPanel, type OpenSidePanels } from "./sidebar-fold";
import { SIDEBAR_AND_BOT_PANEL_FIT, SIDEBAR_AND_NARROW_PANEL_FIT, SIDEBAR_AND_PANEL_FIT } from "./use-media-query";

const none: OpenSidePanels = { simple: true, bot: false, room: false, inbox: false, inboxWide: false, notifications: false, wide: false };
const minWidth = (query: string) => Number(/min-width: (\d+)px/.exec(query)![1]);
/** What the media queries say at a window `width` wide. */
const fitsAt = (width: number) => ({ wide: width >= minWidth(SIDEBAR_AND_PANEL_FIT), narrow: width >= minWidth(SIDEBAR_AND_NARROW_PANEL_FIT) });
const folds = (panels: Partial<OpenSidePanels>, width: number) => sidebarFoldsForPanel({ ...none, ...panels }, fitsAt(width));

describe("when the sidebar folds beside a side panel", () => {
  it("sets the narrow fit at the open sidebar, a 440 chat and a 320 panel", () => {
    expect(minWidth(SIDEBAR_AND_NARROW_PANEL_FIT)).toBe(56 + 280 + 440 + 320);
  });

  it("never folds with no side panel open, at any width", () => {
    for (const width of [800, 1095, 1096, 1279, 1280]) expect(folds({}, width)).toBe(false);
  });

  it.each([
    ["a room's panel", { room: true }],
    ["Simple's inbox", { inbox: true }],
    ["Notifications", { notifications: true }],
    ["Simple's bot panel with Notifications", { bot: true, notifications: true }],
  ])("keeps the sidebar open beside %s from 1096 up, and folds it narrower", (_name, panels) => {
    expect(folds(panels, 1095)).toBe(true);
    expect(folds(panels, 1096)).toBe(false);
    expect(folds(panels, 1100)).toBe(false);
    expect(folds(panels, 1280)).toBe(false);
  });

  it.each([
    ["Advanced's bot panel", { simple: false, bot: true }],
    ["Advanced's inbox", { simple: false, inbox: true }],
    ["a widened inbox", { inbox: true, inboxWide: true }],
    ["Computer, Inspector, Activity or Fork", { wide: true }],
    ["the bot panel with a wide one", { bot: true, wide: true }],
  ])("keeps folding beside %s until 1280, since it is wider than 320", (_name, panels) => {
    expect(onlyNarrowSidePanels({ ...none, ...panels })).toBe(false);
    expect(folds(panels, 1096)).toBe(true);
    expect(folds(panels, 1279)).toBe(true);
    expect(folds(panels, 1280)).toBe(false);
  });
});

describe("Simple's bot panel and the sidebar", () => {
  it("never folds or narrows the sidebar, at any width: the chat makes the room, and below 1026 the panel floats", () => {
    expect(minWidth(SIDEBAR_AND_BOT_PANEL_FIT)).toBe(56 + 280 + 320 + 370);
    expect(onlyNarrowSidePanels({ ...none, bot: true }), "at 370 it is wider than 320").toBe(false);
    for (const width of [760, 900, 920, 1025, 1026, 1095, 1096, 1100, 1279, 1280, 1600]) {
      expect(folds({ bot: true }, width)).toBe(false);
      expect(anySidePanel(panelsMovingSidebar({ ...none, bot: true }))).toBe(false);
      expect(botPanelFloats({ ...none, bot: true }, width >= minWidth(SIDEBAR_AND_BOT_PANEL_FIT))).toBe(width < 1026);
    }
  });

  it("leaves the rule for every other panel as it was, beside the bot panel too", () => {
    expect(folds({ bot: true, wide: true }, 1100)).toBe(true);
    expect(folds({ bot: true, room: true }, 1095)).toBe(true);
    expect(anySidePanel(panelsMovingSidebar({ ...none, bot: true, inbox: true }))).toBe(true);
  });

  it("keeps Advanced's wider bot panel on the old rule", () => {
    expect(folds({ simple: false, bot: true }, 1100)).toBe(true);
    expect(botPanelFloats({ ...none, simple: false, bot: true }, false)).toBe(false);
  });
});
