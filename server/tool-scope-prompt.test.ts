import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { CORE_TOOLS, OWN_SWITCH_TOOLS, TOOL_GROUP_MEMBERS } from "./drivers/agents-tool-groups.ts";
import { PROVENANCE_PROMPT } from "./provenance-label.ts";
import { computerSelectionPrompt } from "./surface.ts";
import * as prompts from "./system-prompt.ts";
import { toolScopePrompt } from "./tool-scope-prompt.ts";
import { SESSION_SEARCH_SYSTEM_PROMPT } from "./workspace.ts";

const HARNESS = [
  prompts.CREDENTIAL_PROMPT, prompts.THREADS_PROMPT, prompts.WIDGET_PROMPT, prompts.TRIGGER_PROMPT, prompts.PROFILE_PROMPT,
  prompts.LEARN_PROMPT, prompts.LEARN_RULES_PROMPT, prompts.TEAM_MEMORY_PROMPT, prompts.LONG_COMMANDS_PROMPT,
  prompts.ROOM_CLOSE_PROMPT, prompts.ROUTINE_EXECUTION_PROMPT, SESSION_SEARCH_SYSTEM_PROMPT, computerSelectionPrompt(),
];
const deny = (...names: string[]) => toolScopePrompt({ deny: names.map((name) => `mcp:agents:${name}`) });
const part = (id: string, text: string) => ({ id, label: id, text });
const agentsTools = [...CORE_TOOLS, ...OWN_SWITCH_TOOLS.memory, ...OWN_SWITCH_TOOLS.research, ...Object.values(TOOL_GROUP_MEMBERS).flatMap((group) => [...group.tools])];

describe("toolScopePrompt", () => {
  // Golden: the harness text as it was before the selection reached the prompt. A bot without one gets these bytes.
  it("leaves every text and part of a bot without a selection byte for byte", () => {
    expect(createHash("sha256").update(HARNESS.join("\u0000")).digest("hex")).toBe("32669413d373106c8fe2cda66e36773983f1f04b797d8b4bc9a7eb1d059c5696");
    for (const scope of [undefined, { allow: ["native:*", "mcp:agents:*", "mcp:browser:*", "mcp:data:*", "mcp:composio:*", "mcp:email:*"] }]) {
      const can = toolScopePrompt(scope);
      for (const text of HARNESS) expect(can.say(text)).toBe(text);
      const parts = ["coordination", "roster", "availability", "mentions", "composio", "browser", "data", "credential", "routine", "team-memory", "active-routines"].map((id) => part(id, HARNESS.join("")));
      expect(can.parts(parts)).toEqual(parts);
      expect(can.memory({ managedWrites: true })).toEqual({ managedWrites: true });
    }
  });

  it("takes out the text of denied tools and keeps the rest", () => {
    const can = deny("trigger", "trigger_info", "delete_trigger", "memory_update");
    expect(can.say(prompts.TRIGGER_PROMPT)).toBe("");
    expect(can.say(prompts.TRIGGER_PROMPT.trim())).toBe("");
    expect(can.say(prompts.ROUTINE_EXECUTION_PROMPT)).not.toMatch(/trigger/);
    expect(can.say(prompts.ROUTINE_EXECUTION_PROMPT)).toContain("Execute this routine now");
    expect(can.say(prompts.CREDENTIAL_PROMPT)).toBe(prompts.CREDENTIAL_PROMPT);
    expect(can.memory({ managedWrites: true })).toEqual({ managedWrites: true, noWrites: true });
    const [rules] = can.parts([part("coordination", `${PROVENANCE_PROMPT} You are the Chief.\nSave a preference with memory_update action prefer.\nReturn one answer.`)]);
    expect(rules!.text).toBe(`${PROVENANCE_PROMPT} You are the Chief.\nReturn one answer.`);
  });

  it("names no denied tool when the selection leaves none", () => {
    const can = toolScopePrompt({ allow: ["native:*"] });
    const said = HARNESS.map((text) => can.say(text)).join("\n");
    for (const name of agentsTools.filter((one) => one.includes("_"))) expect(said, name).not.toContain(name);
    expect(said).not.toMatch(/trigger action|use burst/);
  });

  it("drops one sentence when only its tool is denied", () => {
    const said = deny("mcp_server").say(prompts.CREDENTIAL_PROMPT);
    expect(said).not.toContain("mcp_server sets up");
    expect(said).toContain("request_credential");
    // show_widget still updates a card while update_widget is left.
    expect(deny("show_widget").say(prompts.WIDGET_PROMPT)).toBe(prompts.WIDGET_PROMPT);
    const widget = deny("show_widget", "update_widget").say(prompts.WIDGET_PROMPT);
    expect(widget).not.toContain("show_widget");
    expect(widget).toContain("ask only what you cannot find");
  });

  it("leaves out the team for a bot that cannot hand work on, and the parts of servers it cannot use", () => {
    const can = toolScopePrompt({ deny: ["mcp:agents:coordinate_bots", "mcp:composio:*", "mcp:data:*", "mcp:browser:*"] });
    const out = can.parts([
      part("coordination", `${PROVENANCE_PROMPT} Use coordinate_bots.`), part("roster", "[TEAM ROSTER]"), part("availability", "free"),
      part("composio", "apps"), part("data", "tables"), part("browser", "web"), part("team-memory", `Their note names coordinate_bots.${prompts.TEAM_MEMORY_PROMPT}`),
    ]);
    expect(out.map((one) => one.text)).toEqual([PROVENANCE_PROMPT, "", "", "", "", "", `Their note names coordinate_bots.${prompts.TEAM_MEMORY_PROMPT}`]);
  });

  it("cues only the tools the selection leaves", () => {
    const env = { DMZ_BOT_ID: "b", DMZ_MEMORY_ENABLED: "1" };
    const all = toolScopePrompt(undefined).cues(env);
    const first = /\n(\w+): /.exec(all)![1]!;
    expect(deny(first).cues(env)).not.toContain(`\n${first}: `);
    expect(toolScopePrompt({ allow: [] }).cues(env)).toBe("");
  });
});
