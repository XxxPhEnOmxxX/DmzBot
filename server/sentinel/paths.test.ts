import { describe, expect, it } from "vitest";

import { defaultSentinelOut, isInside } from "./paths.ts";

describe("sentinel paths", () => {
  it("keeps Sentinel's files in the platform's state folder, outside the data dir", () => {
    expect(defaultSentinelOut("/Users/maus/.dmzbot", "darwin", "/Users/maus", {})).toBe("/Users/maus/Library/Application Support/dmzbot-sentinel");
    expect(defaultSentinelOut("/home/maus/.dmzbot", "linux", "/home/maus", {})).toBe("/home/maus/.local/state/dmzbot-sentinel");
    expect(defaultSentinelOut("/home/maus/.dmzbot", "linux", "/home/maus", { XDG_STATE_HOME: "/var/state/maus" })).toBe("/var/state/maus/dmzbot-sentinel");
    // a relative XDG_STATE_HOME is invalid by the spec and ignored
    expect(defaultSentinelOut("/home/maus/.dmzbot", "linux", "/home/maus", { XDG_STATE_HOME: "state" })).toBe("/home/maus/.local/state/dmzbot-sentinel");
    expect(defaultSentinelOut("C:\\Users\\maus\\.dmzbot", "win32", "C:\\Users\\maus", { LOCALAPPDATA: "D:\\Local" })).toBe("D:\\Local\\dmzbot-sentinel");
  });

  it("gives any other data dir its own subfolder, the same one every time", () => {
    const other = defaultSentinelOut("/srv/dmz-data", "linux", "/home/maus", {});
    expect(other).toMatch(/^\/home\/maus\/\.local\/state\/dmzbot-sentinel\/data-[0-9a-f]{12}$/);
    expect(defaultSentinelOut("/srv/dmz-data", "linux", "/home/maus", {})).toBe(other);
    expect(defaultSentinelOut("/srv/dmz-data-2", "linux", "/home/maus", {})).not.toBe(other);
  });

  it("knows when a folder is inside another", () => {
    expect(isInside("/d/dmz/sentinel", "/d/dmz", "linux")).toBe(true);
    expect(isInside("/d/dmz", "/d/dmz", "linux")).toBe(true);
    expect(isInside("/d/dmz-sentinel", "/d/dmz", "linux")).toBe(false);
    expect(isInside("/d", "/d/dmz", "linux")).toBe(false);
    expect(isInside("C:\\d\\dmz\\x", "C:\\d\\dmz", "win32")).toBe(true);
    // A name that merely begins with two dots is a child; only ".." itself, or a step through it, leaves the folder.
    expect(isInside("/d/dmz/..notes", "/d/dmz", "linux")).toBe(true);
    expect(isInside("C:\\d\\dmz\\..notes", "C:\\d\\dmz", "win32")).toBe(true);
    expect(isInside("/d/dmz/..", "/d/dmz", "linux")).toBe(false);
    expect(isInside("/d/dmz/../dmz-other/x", "/d/dmz", "linux")).toBe(false);
    expect(isInside("C:\\d\\dmz\\..\\x", "C:\\d\\dmz", "win32")).toBe(false);
  });
});
