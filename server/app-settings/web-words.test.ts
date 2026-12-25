// What the bots read about settings speaks of the web page only: no setting's words send the person to a desktop app.
import { describe, expect, it } from "vitest";

import type { AppConfig } from "../config.ts";
import { createSettingsRegistry } from "./registry.ts";

const nothing = async () => null;
const entries = createSettingsRegistry({
  folders: { of: () => [], save: () => ({ folders: [] }), seen: () => ({ bots: [], rooms: [] }) },
  cfg: () => ({}) as AppConfig, saveConfig: nothing, bots: () => [], sections: () => [], reorderBots: nothing, groupBots: nothing,
  pinBot: nothing, patchBot: nothing, restoreThreadMode: () => {}, call: nothing, read: nothing, credentials: () => ({}) as never, window: { read: () => undefined, write: () => null },
  engines: () => [], addEngine: nothing, removeEngine: nothing, declarations: { state: () => "missing", save: nothing },
});
describe("the words of the settings registry", () => {
  it("send nobody to the desktop app", () => {
    const stale = entries.filter((entry) => /desktop app|window frame|on phones|on the rail/i.test(`${entry.label}\n${entry.help}\n${"allowed" in entry ? String(entry.allowed) : ""}`));
    expect(stale.map((entry) => entry.id)).toEqual([]);
  });

  it("hold no setting the web page cannot change or show", () => {
    const ids = entries.map((entry) => entry.id);
    for (const id of ["appearance.showComputers", "appearance.windowFrame", "appearance.sidebarColor", "general.openAtLogin", "computer.lending", "data.keepHere"]) expect(ids).not.toContain(id);
  });
});
