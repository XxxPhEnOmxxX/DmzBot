// Which permission each setting of the app_settings tool takes on a server (Q189): the area of what it saves.
import { describe, expect, it } from "vitest";

import type { AppConfig } from "../config.ts";
import { configPatchPermissions } from "../config-permissions.ts";
import { SELF_SETTINGS, settingNeeds, settingPermission } from "./permissions.ts";
import { createSettingsRegistry } from "./registry.ts";

let saved: Record<string, unknown> | null = null;
const nothing = async () => null;
const entries = createSettingsRegistry({
  preferences: { read: () => ({}), save: () => null, quietUntil: () => null, channels: () => ["web"] },
  folders: { of: () => [], save: () => ({ folders: [] }), seen: () => ({ bots: [], rooms: [] }) },
  cfg: () => ({}) as AppConfig, saveConfig: async (patch) => { saved = patch; return null; }, bots: () => [], reorderBots: nothing,
  pinBot: nothing, patchBot: nothing, call: nothing, read: nothing, credentials: () => ({}) as never, window: { read: () => undefined, write: () => null },
  engines: () => [], addEngine: nothing, removeEngine: nothing, declarations: { state: () => "missing", save: nothing }, restoreThreadMode: () => {},
});

/** Settings whose current value, given back, reaches the settings file: what they save says their area. */
const areas: [string, readonly string[]][] = [];
for (const entry of entries) {
  if (entry.tier !== "safe" || entry.value.safeParse({ botId: "b" }).success || entry.id.startsWith("bots.") && /approvalModes|name|color|model|archived|tools|settings|picture|skills/.test(entry.id)) continue;
  saved = null;
  await entry.write(entry.current({}));
  if (saved) areas.push([entry.id, configPatchPermissions(Object.fromEntries(Object.keys(saved).map((part) => [part, {}])))]);
}

describe("the permission of each setting", () => {
  it("is the one its part of the settings file takes", () => {
    expect(areas.length).toBeGreaterThan(30);
    for (const [id, permissions] of areas) expect([id, [settingPermission(id)]]).toEqual([id, permissions]);
  });

  it("is who manages bots for what a bot itself has", () => {
    const ofBots = ["bots.order", "bots.pinned", "bots.approvalModes", "bots.name", "bots.color", "bots.model", "bots.archived", "bots.tools", "bots.settings", "bots.picture", "bots.skills", "sidebar.showHelper"];
    for (const id of ofBots) {
      expect(entries.some((entry) => entry.id === id), id).toBe(true);
      expect([id, settingPermission(id)]).toEqual([id, "bots.manage"]);
    }
  });

  it("is the area of what a key opens, and of the engines", () => {
    expect(settingPermission("engines")).toBe("providers.manage");
    const keys = Object.fromEntries(entries.filter((entry) => entry.tier === "secret").map((entry) => [entry.id.slice(5), settingPermission(entry.id)]));
    expect(keys).toMatchObject({ composioApiKey: "connectors.manage", boxToken: "server.manage", onePasswordToken: "server.manage" });
    for (const [id, permission] of Object.entries(keys)) if (!["composioApiKey", "boxToken", "onePasswordToken"].includes(id)) expect([id, permission]).toEqual([id, "providers.manage"]);
  });

  it("keeps the server's own profile the server's, while each person's own rows (SELF_SETTINGS) are decided by who asked", () => {
    expect([...SELF_SETTINGS].sort()).toEqual(["profile.aboutMe", "profile.email", "profile.name", "profile.photo", "profile.preferredChannel", "profile.quietHours", "sidebar.folders"]);
    for (const id of SELF_SETTINGS) expect(entries.some((entry) => entry.id === id), id).toBe(true);
  });

  it("is the server's for looks, the window, the server's own profile and whatever is not known", () => {
    for (const id of ["appearance.skin", "general.sendKey", "remote.wifi", "profile.name", "profile.email", "profile.aboutMe", "profile.photo", "skills.library", "people.signIn", "made-up", "constructor", "keys.constructor"]) {
      expect([id, settingPermission(id)]).toEqual([id, "server.manage"]);
    }
  });
});

describe("a new value", () => {
  it("also takes bots.trust where it lets a bot reach further", () => {
    const trusted = ["bots.manage", "bots.trust"];
    expect(settingNeeds("bots.approvalModes", { botId: "b", mode: "full" })).toEqual(trusted);
    expect(settingNeeds("bots.approvalModes", { botId: "b", mode: "auto" })).toEqual(["bots.manage"]);
    expect(settingNeeds("bots.settings", { botIds: ["b"], computer: "local" })).toEqual(trusted);
    expect(settingNeeds("bots.settings", { botIds: ["b"], autoStartVps: true })).toEqual(trusted);
    expect(settingNeeds("bots.settings", { botId: "b", title: "Counts" })).toEqual(["bots.manage"]);
    expect(settingNeeds("bots.newBotTemplate", { profile: { approvalMode: "full" } })).toEqual(["server.manage", "bots.trust"]);
    expect(settingNeeds("bots.newBotTemplate", { profile: { title: "Counts" } })).toEqual(["server.manage"]);
    expect(settingNeeds("general.language", "pt-br")).toEqual(["server.manage"]);
  });
});
