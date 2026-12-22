import { describe, expect, it } from "vitest";

import { parseToolsOff, TOOL_GROUPS, toolsOffFromEnv } from "./tool-groups.ts";

describe("tool groups", () => {
  it("saves a list of known groups once each, in one order, and refuses anything else", () => {
    expect(parseToolsOff(["voice", "pages", "automations", "pages"])).toEqual(["pages", "automations", "voice"]);
    expect(parseToolsOff([])).toEqual([]);
    for (const bad of [["browser"], ["meetings"], "pages", null, [1], { pages: true }]) expect(parseToolsOff(bad)).toBeNull();
  });

  it("refuses what a bot turns off with a switch of its own, and Claude's own tools until its driver takes them", () => {
    for (const id of ["memory", "mcp:crm", "files", "web", "subagents"]) expect(parseToolsOff([id]), id).toBeNull();
  });

  it("reads the proxy's variable, ignoring a name it does not know", () => {
    expect(toolsOffFromEnv("email,future,meetings,memory")).toEqual(["memory", "email"]);
    expect(toolsOffFromEnv(undefined)).toEqual([]);
    expect(toolsOffFromEnv("")).toEqual([]);
    expect(toolsOffFromEnv(TOOL_GROUPS.join(","))).toEqual([...TOOL_GROUPS]);
  });
});
