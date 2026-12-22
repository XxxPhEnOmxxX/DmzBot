// Every agents tool sits in exactly one capability or in the always-on list, and turning one off takes out that group's
// tools and nothing else, byte for byte.
import { describe, expect, it } from "vitest";

import { AGENTS_ACTION_TOOLS, AGENTS_TOOL_ALIASES } from "../../shared/agents-tool-names.ts";
import { CAPABILITIES, CAPABILITY_IDS } from "../../shared/capabilities.ts";
import { SETTINGS_TOOL_GROUPS, TOOL_GROUP_TOKENS, type SettingsToolGroup } from "../../shared/tool-groups.ts";
import { WATCHER_OPTIONS_CARD_BOT_ID } from "../../shared/options-card.ts";
import { DATA_TOOLS } from "../data/tools.ts";
import { EMAIL_TOOLS } from "../email/tools.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { agentsMcp } from "./agents-mcp.ts";
import { ALWAYS_ON_TOOLS, serverTurnedOff } from "./agents-tool-groups.ts";

/** Every host switch on: a Chief's DmzBot on a server with a cloud computer, images, hosting and research. */
const FULLEST = {
  DMZ_BOT_ID: "bot-full", DMZ_SKILL_AUTHORING_ENABLED: "1", DMZ_SHARED_COMPUTERS_ENABLED: "1", DMZ_VOICE_NOTES: "1", DMZ_SPEECH: "1", DMZ_CHIEF_OF_STAFF: "1",
  DMZ_COMPUTER_SELECTION: "1", DMZ_X_RESEARCH: "1", DMZ_RESEARCH: "1", DMZ_TEAM_PEOPLE: "1", DMZ_IMAGE_GENERATION: "1", DMZ_VIDEO_GENERATION: "1", DMZ_APP_HOSTING: "1",
  DMZ_MEETINGS: "1", DMZ_CHIEF: "1",
};
const listed = (env: Record<string, string>) => availableTools(catalogProfileFromEnv(env));
const names = (env: Record<string, string>) => listed(env).map((tool) => tool.name);
/** The catalog's every tool, across the profiles that between them mount all of it. */
const EVERY_TOOL = new Set([
  ...names(FULLEST),
  ...names({ ...FULLEST, DMZ_BOT_ID: WATCHER_OPTIONS_CARD_BOT_ID }),
]);
const buckets: Array<[string, ReadonlySet<string>]> = [
  ...CAPABILITY_IDS.map((id): [string, ReadonlySet<string>] => [id, new Set(CAPABILITIES[id].tools)]),
  ["always on", ALWAYS_ON_TOOLS],
];
/** The capabilities whose tools the agents server lists. */
const LISTED = CAPABILITY_IDS.filter((id) => CAPABILITIES[id].tools.length);

describe("tool groups on the agents server", () => {
  it("puts every catalog tool in exactly one capability or the always-on list, and names no tool the catalog lacks", () => {
    for (const tool of EVERY_TOOL) {
      expect(buckets.filter(([, members]) => members.has(tool)).map(([bucket]) => bucket), tool).toHaveLength(1);
    }
    for (const [bucket, members] of buckets) for (const tool of members) expect(EVERY_TOOL.has(tool), `${bucket}: ${tool}`).toBe(true);
  });

  it("leaves out each group's tools and nothing else, the rest byte for byte", () => {
    const full = listed(FULLEST);
    for (const group of LISTED) {
      const without = listed({ ...FULLEST, DMZ_TOOLS_OFF: group });
      expect(JSON.stringify(without), group).toBe(JSON.stringify(full.filter((tool) => !CAPABILITIES[group].tools.includes(tool.name))));
      expect(without.length, group).toBeLessThan(full.length);
    }
  });

  it("with every capability off keeps only what is always on", () => {
    expect(names({ ...FULLEST, DMZ_TOOLS_OFF: CAPABILITY_IDS.join(",") }).sort()).toEqual([...ALWAYS_ON_TOOLS].sort());
    expect([...ALWAYS_ON_TOOLS]).toEqual(expect.arrayContaining(["tool_result_read", "skill_read", "attach_file"]));
  });

  it("refuses a turned-off tool by every name it answers to, saying what is off and where it comes back", async () => {
    for (const id of LISTED) {
      const tools = CAPABILITIES[id].tools;
      const answer = (name: string) => agentsMcp({ ...FULLEST, DMZ_TOOLS_OFF: id, ...(name === "create_options_card" ? { DMZ_BOT_ID: WATCHER_OPTIONS_CARD_BOT_ID } : {}) });
      const spelled = [...tools, ...tools.flatMap((tool) => AGENTS_ACTION_TOOLS[tool]?.members ?? [])]
        .filter((name) => tools.includes(name) || AGENTS_TOOL_ALIASES[name]);
      for (const name of new Set(spelled)) {
        const { error } = await answer(name)({ id: 1, method: "tools/call", params: { name, arguments: {} } }) as { error: { code: number; message: string } };
        expect(error.code, name).toBe(-32602);
        expect(error.message, name).toBe(`${name} is turned off for you (${CAPABILITIES[id].label}). The person can turn it back on in your Settings (Access, Tools).`);
      }
    }
    const unknown = await agentsMcp({ ...FULLEST, DMZ_TOOLS_OFF: "pages" })({ id: 1, method: "tools/call", params: { name: "made_up", arguments: {} } });
    expect(unknown).toMatchObject({ error: { message: "Unknown tool: made_up" } });
  });

  it("does not call a tool turned off that this bot never had", async () => {
    const plain = await agentsMcp({ DMZ_BOT_ID: "bot", DMZ_TOOLS_OFF: "setup" })({ id: 1, method: "tools/call", params: { name: "create_bot", arguments: {} } });
    expect(plain).toMatchObject({ error: { message: "Unknown tool: create_bot" } });
  });

  it("is the same list for a variable naming no group, an unknown one or none", () => {
    const full = JSON.stringify(listed(FULLEST));
    for (const value of ["", "browser", "meetings", "email", ",,"]) expect(JSON.stringify(listed({ ...FULLEST, DMZ_TOOLS_OFF: value })), value).toBe(full);
  });

  it("stands Data and Email for their own servers", () => {
    expect(serverTurnedOff(["data"], "data")).toBe(true);
    expect(serverTurnedOff(["data"], "email")).toBe(false);
    expect(serverTurnedOff(["email", "pages"], "email")).toBe(true);
    expect(serverTurnedOff(["browser"], "data")).toBe(false);
    expect(serverTurnedOff(undefined, "data")).toBe(false);
  });

  it("says roughly what each group costs a request, a token being about four bytes of definitions", () => {
    const full = listed({ ...FULLEST, DMZ_VIDEO_GENERATION: "0" });
    const bytes: Record<SettingsToolGroup, number> = {
      pages: 0, images: 0,
      data: JSON.stringify(DATA_TOOLS).length,
      email: JSON.stringify(EMAIL_TOOLS).length,
    };
    for (const group of ["data", "pages", "images"] as const) {
      bytes[group] += full.filter((tool) => CAPABILITIES[group].tools.includes(tool.name)).reduce((sum, tool) => sum + JSON.stringify(tool).length, 0);
    }
    for (const group of SETTINGS_TOOL_GROUPS) {
      const tokens = bytes[group] / 4;
      expect(TOOL_GROUP_TOKENS[group], `${group}: about ${Math.round(tokens)}`).toBeGreaterThan(tokens * 0.8);
      expect(TOOL_GROUP_TOKENS[group], `${group}: about ${Math.round(tokens)}`).toBeLessThan(tokens * 1.25);
    }
  });
});
