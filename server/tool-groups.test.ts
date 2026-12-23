import { describe, expect, it } from "vitest";

import { CAPABILITIES } from "../shared/capabilities.ts";
import { TOOL_GROUPS } from "../shared/tool-groups.ts";
import { availableToolGroups, builtInsOff, capabilitiesOff, filesOff, toolsOffPart } from "./tool-groups.ts";

describe("tool groups a bot has off", () => {
  it("tells the bot what is off and who can turn it back on, and says nothing when nothing is", () => {
    const part = toolsOffPart({ toolsOff: ["pages", "meetings"] });
    expect(part.id).toBe("tools-off");
    expect(part.text).toContain("Turned off for you: Pages and apps.");
    expect(part.text).toContain("under Capabilities in this bot's settings");
    expect(part.text, "with its settings tool it can do it when asked").toContain("app_settings");
    expect(toolsOffPart({ toolsOff: ["pages", "setup"] }).text).not.toContain("app_settings");
    expect(toolsOffPart({ toolsOff: ["meetings"] }).text, "there are no meeting tools to turn back on").toBe("");
    expect(toolsOffPart({ toolsOff: [] }).text).toBe("");
    expect(toolsOffPart({ toolsOff: ["browser"] }).text).toBe("");
    expect(toolsOffPart(undefined).text).toBe("");
  });

  it("names a capability the catalog added, too", () => {
    expect(toolsOffPart({ toolsOff: ["automations", "data"] }).text).toContain("Turned off for you: Data and extraction, Routines and waits.");
  });

  it("stays within 250 bytes for the four longest names and 450 for all of them", () => {
    const bytes = (toolsOff: readonly string[]) => Buffer.byteLength(toolsOffPart({ toolsOff, memoryEnabled: false }, "claudeAgent").text);
    const longest = [...TOOL_GROUPS].sort((a, b) => Buffer.byteLength(toolsOffPart({ toolsOff: [b] }, "claudeAgent").text) - Buffer.byteLength(toolsOffPart({ toolsOff: [a] }, "claudeAgent").text)).slice(0, 4);
    expect(Buffer.byteLength(toolsOffPart({ toolsOff: longest }, "claudeAgent").text)).toBeLessThanOrEqual(250);
    expect(bytes(TOOL_GROUPS)).toBeLessThanOrEqual(450);
  });

  it("takes Claude's own tools from Claude alone, and tells no other AI it lost them", () => {
    const off = capabilitiesOff({ toolsOff: ["web", "pages", "files"] });
    expect(builtInsOff(off, "claudeAgent")).toEqual({ builtInsOff: [...CAPABILITIES.files.natives!, "WebSearch", "WebFetch"] });
    expect(filesOff(off, "claudeAgent")).toBe(true);
    for (const engine of ["codex", undefined]) { expect(builtInsOff(off, engine)).toEqual({}); expect(filesOff(off, engine)).toBe(false); }
    expect(builtInsOff(["pages"], "claudeAgent")).toEqual({});
    expect(filesOff(["web"], "claudeAgent")).toBe(false);
    const bot = { toolsOff: ["files", "pages"] };
    expect(toolsOffPart(bot, "claudeAgent").text).toContain("for you: Pages and apps, Terminal and files.");
    expect(toolsOffPart(bot, "codex").text).toContain("for you: Pages and apps.");
    expect(toolsOffPart({ toolsOff: ["files"] }, "codex").text).toBe("");
  });

  it("counts Memory, which has a switch of its own, and no permission a bot was never given", () => {
    expect(capabilitiesOff({ toolsOff: ["pages", "meetings", "data"], memoryEnabled: false })).toEqual(["memory", "data", "pages"]);
    expect(capabilitiesOff({ memoryEnabled: true })).toEqual([]);
    expect(capabilitiesOff(undefined)).toEqual([]);
    expect(toolsOffPart({ memoryEnabled: false }).text).toContain("Turned off for you: Memory.");
  });

  it("tells the bot its research was taken away, though that is no trim a conversation keeps", () => {
    expect(toolsOffPart({ xResearch: false }).text).toContain("Turned off for you: Research.");
    expect(toolsOffPart({ xResearch: false, toolsOff: ["research", "voice"] }).text).toMatch(/for you: Voice, Research\./);
    expect(capabilitiesOff({ xResearch: false })).toEqual([]);
  });

  it("offers the groups this workspace has, Pages and apps always", () => {
    expect(availableToolGroups({ data: false, images: false, email: false })).toEqual(["pages"]);
    expect(availableToolGroups({ data: true, images: true, email: true })).toEqual(["data", "pages", "images", "email"]);
  });
});
