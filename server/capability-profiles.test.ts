import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CAPABILITY_PROFILES } from "../shared/capability-profiles.ts";
import { CAPABILITY_IDS } from "../shared/capabilities.ts";
import { createCapabilityProfiles, type ProfiledBot } from "./capability-profiles.ts";
import { capabilitiesOff } from "./tool-groups.ts";

let dir: string, file: string;
const open = () => createCapabilityProfiles({ file, now: () => Date.parse("2026-12-23T12:00:00Z") });
const off = (bot: ProfiledBot, profiles = open()) => capabilitiesOff(profiles.effective(bot));
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "capability-profiles-")); file = join(dir, "capability-profiles.json"); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });

describe("the ready-made profiles", () => {
  it("turn off what the spec lists", () => {
    expect(Object.fromEntries(open().list().map(({ id, off }) => [id, off]))).toEqual({
      support: ["data", "pages", "automations", "skill-authoring", "setup", "credentials", "images", "voice", "files", "subagents"],
      analyst: ["automations", "skill-authoring", "setup", "credentials", "images", "voice"],
      chief: ["data", "pages", "skill-authoring", "credentials", "images", "voice"],
    });
    for (const profile of open().list()) expect(profile, profile.id).toMatchObject({ altered: false });
    expect(open().list().filter(({ suggests }) => suggests?.browser === false).map(({ id }) => id)).toEqual(["support", "chief"]);
  });

  it("count as measured only with the write-up of the run, a file of this repository", () => {
    for (const { id, measured } of open().list()) {
      const writeUp = CAPABILITY_PROFILES[id].measured;
      expect(measured, id).toBe(writeUp !== undefined);
      if (writeUp !== undefined) expect(existsSync(new URL(`../${writeUp}`, import.meta.url)), `${id}: ${writeUp}`).toBe(true);
    }
    expect(open().list().filter(({ measured }) => measured).map(({ id }) => id)).toEqual(["support", "analyst"]);
  });

  it("name only capabilities there are, in the catalog's order", () => {
    for (const { off } of Object.values(CAPABILITY_PROFILES)) expect(off).toEqual(CAPABILITY_IDS.filter((id) => off.includes(id)));
  });
});

describe("what a bot goes without", () => {
  it("is its own list and its profile's, less what it keeps", () => {
    expect(off({})).toEqual([]);
    expect(off({ toolsOff: ["pages"] })).toEqual(["pages"]);
    expect(off({ capabilityProfile: "analyst", toolsOff: ["pages"], toolsOn: ["voice", "setup"] })).toEqual(["pages", "automations", "skill-authoring", "credentials", "images"]);
  });

  it("keeps off what the bot itself turned off, whatever its exceptions say", () => {
    expect(off({ capabilityProfile: "analyst", toolsOff: ["voice"], toolsOn: ["voice"] })).toContain("voice");
    expect(off({ toolsOn: ["memory"], memoryEnabled: false })).toEqual(["memory"]);
  });

  it("ignores a profile this server does not know", () => {
    expect(off({ capabilityProfile: "gone", toolsOff: ["pages"] })).toEqual(["pages"]);
  });

  it("hands back the very same bot when it has no profile, and never changes the one it is given", () => {
    const plain = { id: "b", toolsOff: ["pages"] }, held = Object.freeze({ id: "b", capabilityProfile: "chief" as const });
    expect(open().effective(plain)).toBe(plain);
    expect(open().effective(held)).toMatchObject({ toolsOff: ["data", "pages", "skill-authoring", "credentials", "images", "voice"] });
    expect(held).not.toHaveProperty("toolsOff");
  });
});

describe("adjusting a profile", () => {
  it("holds for every bot of it at once, after a restart too, and is marked until it goes back", () => {
    const profiles = open();
    expect(profiles.adjust("analyst", ["voice", "data"])).toMatchObject({ id: "analyst", off: ["data", "voice"], altered: true, alteredAt: "2026-12-23T12:00:00.000Z" });
    for (const from of [profiles, open()]) expect(off({ capabilityProfile: "analyst" }, from)).toEqual(["data", "voice"]);
    expect(profiles.adjust("analyst", null)).toMatchObject({ altered: false });
    expect(off({ capabilityProfile: "analyst" })).toEqual([...CAPABILITY_PROFILES.analyst.off]);
  });

  it("takes the mark off when the list is the original again, in any order", () => {
    const profiles = open();
    profiles.adjust("chief", []);
    expect(profiles.adjust("chief", [...CAPABILITY_PROFILES.chief.off].reverse())).toMatchObject({ altered: false });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ profiles: {} });
  });

  it("writes only the altered ones, for the server's account alone", () => {
    expect(existsSync(file)).toBe(false);
    open().adjust("chief", ["voice"]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ profiles: { chief: { off: ["voice"], at: "2026-12-23T12:00:00.000Z" } } });
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("takes no list from the file that a request could not send", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    writeFileSync(file, JSON.stringify({ profiles: { chief: { off: ["memory"], at: "x" }, analyst: { off: ["data"], at: "x" } } }));
    expect(off({ capabilityProfile: "chief" })).toEqual([...CAPABILITY_PROFILES.chief.off]);
    expect(warned).toHaveBeenCalledTimes(1);
    expect(off({ capabilityProfile: "analyst" })).toEqual(["data"]);
  });

  it("uses the ready-made ones when the file cannot be read, and says so once", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    writeFileSync(file, "{nope");
    const profiles = open();
    expect(off({ capabilityProfile: "chief" }, profiles)).toEqual([...CAPABILITY_PROFILES.chief.off]);
    profiles.list();
    expect(warned).toHaveBeenCalledTimes(1);
  });
});
