import { describe, expect, it } from "vitest";

import { leavesOut } from "../shared/capabilities.ts";
import { CAPABILITY_PROFILES } from "../shared/capability-profiles.ts";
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

  it("says apart what nobody connected, by the name request_connection takes, and what someone turned off", () => {
    const bot = { toolsOff: ["pages", "images", "voice"], notConnected: ["images", "voice", "browser"] as const };
    const { text } = toolsOffPart(bot, "claudeAgent");
    expect(text).toContain("Not connected to you: Images and video (images), Voice (voice), Built-in browser (browser).");
    expect(text).toContain("request_connection");
    expect(text).toContain("Turned off for you: Pages and apps.");
    expect(toolsOffPart({ notConnected: ["browser"] }).text).not.toContain("Turned off");
    expect(toolsOffPart({ toolsOff: ["research"], notConnected: ["research"], xResearch: false }).text, "a permission taken away is not asked back").toContain("Turned off for you: Research.");
    // To somebody outside it is all one: what can't be done there.
    const there = toolsOffPart(bot, "claudeAgent", true).text;
    expect(there).toContain("Not available here: Pages and apps, Images and video (images), Voice (voice), Built-in browser (browser).");
    expect(there).not.toMatch(/Not connected|Turned off/u);
  });

  it("outside, has the bot keep a request for what nobody connected, and still say nothing about it there", () => {
    const { text } = toolsOffPart({ toolsOff: ["pages", "automations"], notConnected: ["automations"] }, "claudeAgent", true);
    expect(text).toContain("Routines and waits (automations).");
    expect(text).toContain("first call request_connection once with its id");
    expect(text).toContain("then say in one line you can't do that here");
    expect(text).toContain("never mention settings");
    expect(text).toContain("that you asked");
    // What someone switched off is not the bot's to ask back.
    expect(toolsOffPart({ toolsOff: ["pages"] }, "claudeAgent", true).text).not.toContain("request_connection");
  });

  it("names the settings capability as the app's own, so that asking for another theme reaches it", () => {
    expect(toolsOffPart({ toolsOff: ["setup"], notConnected: ["setup"] }).text).toContain("This DmzBot app's settings (theme, language) and team setup (setup)");
    expect(toolsOffPart({ toolsOff: ["setup"] }).text).toContain("Turned off for you: Settings and team setup.");
  });

  it("does not say that an AI goes without tools of its own that it cannot leave out", () => {
    const bot = { toolsOff: ["files", "images"], notConnected: ["files", "images"] as const };
    expect(toolsOffPart(bot, "codex").text).not.toContain("Terminal and files");
    expect(toolsOffPart(bot, "claudeAgent").text).toContain("Terminal and files (files)");
  });

  it("makes the bot say both that it is off and where it turns back on, in no more bytes than before", () => {
    // Asked only to "say it is off and turns back on", a bot that serves customers left the second half out (F9).
    const text = toolsOffPart({ toolsOff: ["pages", "setup"] }).text;
    expect(text).toMatch(/one line must say both: it is off and turns back on under Capabilities in this bot's settings\.$/);
    expect(Buffer.byteLength(text.replace(/(?<=for you: ).*?(?=\.)/, "")), "the notice without its names").toBeLessThanOrEqual(127);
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
    expect(builtInsOff(off, "claudeAgent")).toEqual({ builtInsOff: ["files", "web"] });
    expect(filesOff(off, "claudeAgent")).toBe(true);
    for (const engine of ["codex", undefined]) { expect(builtInsOff(off, engine)).toEqual({}); expect(filesOff(off, engine)).toBe(false); }
    expect(builtInsOff(["pages"], "claudeAgent")).toEqual({});
    expect(filesOff(["web"], "claudeAgent")).toBe(false);
    const bot = { toolsOff: ["files", "pages"] };
    expect(toolsOffPart(bot, "claudeAgent").text).toContain("for you: Pages and apps, Terminal and files.");
    expect(toolsOffPart(bot, "codex").text).toContain("for you: Pages and apps.");
    expect(toolsOffPart({ toolsOff: ["files"] }, "codex").text).toBe("");
    expect(toolsOffPart(bot, "claudeAgent", true).text).toContain("Not available here: Pages and apps, Terminal and files.");
  });

  it("says which AI can go without tools of its own: Codex not until a real turn has proven it", () => {
    for (const id of ["files", "web", "subagents"] as const) {
      expect(leavesOut("claudeAgent", id)).toBe(true);
      for (const engine of ["codex", "piAgent", "toString", undefined]) expect(leavesOut(engine, id), `${engine} ${id}`).toBe(false);
    }
    // A tool of ours is ours to leave out, whichever AI runs.
    for (const engine of ["codex", undefined]) expect(leavesOut(engine, "pages")).toBe(true);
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

  it("in a conversation from outside says only that it can't be done there, and never costs more than the notice inside", () => {
    const outside = (bot: Parameters<typeof toolsOffPart>[0]) => toolsOffPart(bot, undefined, true).text;
    expect(outside({ toolsOff: ["pages"] })).toContain("Not available here: Pages and apps.");
    expect(outside({ toolsOff: ["pages"] })).not.toMatch(/Capabilities|app_settings|turned off|turns? back/i);
    expect(outside({ toolsOff: [] })).toBe("");
    for (const bot of [...TOOL_GROUPS.map((group) => ({ toolsOff: [group] })), { memoryEnabled: false }, { xResearch: false }, { toolsOff: [...TOOL_GROUPS], memoryEnabled: false }, ...Object.values(CAPABILITY_PROFILES).map(({ off }) => ({ toolsOff: [...off] }))]) {
      expect(Buffer.byteLength(outside(bot)), JSON.stringify(bot)).toBeLessThanOrEqual(Buffer.byteLength(toolsOffPart(bot).text));
    }
  });

  it("offers the groups this workspace has, Pages and apps always", () => {
    expect(availableToolGroups({ data: false, images: false, email: false })).toEqual(["pages"]);
    expect(availableToolGroups({ data: true, images: true, email: true })).toEqual(["data", "pages", "images", "email"]);
  });
});

describe("a built-in skill nobody connected", () => {
  it("is named among what the bot may ask for, on every AI", () => {
    for (const driver of ["claudeAgent", "codex"]) expect(toolsOffPart({ notConnected: ["dmzbot-docs", "social-posts"] }, driver).text).toContain("DmzBot Docs skill (dmzbot-docs), Social Post Previews skill (social-posts)");
  });
});
