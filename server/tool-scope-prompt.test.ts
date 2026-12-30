import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { AGENTS_ACTION_TOOLS } from "../shared/agents-tool-names.ts";
import { CAPABILITIES, CAPABILITY_IDS } from "../shared/capabilities.ts";
import { AGENTS_TOOLS } from "./drivers/agents-tool-groups.ts";
import { peerRosterPrompt } from "./peer-roster.ts";
import { PROVENANCE_PROMPT } from "./provenance-label.ts";
import { computerSelectionPrompt, surfacePrompt } from "./surface.ts";
import * as prompts from "./system-prompt.ts";
import { toolScopePrompt } from "./tool-scope-prompt.ts";
import { recentWorkPrompt } from "./recent-work.ts";
import { threadNotesPrompt } from "./thread-notes.ts";
import { memoryNotesPrompt, memoryRulesPrompt, SESSION_SEARCH_SYSTEM_PROMPT } from "./workspace.ts";

const HARNESS = [
  prompts.CREDENTIAL_PROMPT, prompts.THREADS_PROMPT, prompts.WIDGET_PROMPT, prompts.TRIGGER_PROMPT, prompts.PROFILE_PROMPT,
  prompts.LEARN_PROMPT, prompts.LEARN_RULES_PROMPT, prompts.TEAM_MEMORY_PROMPT, prompts.LONG_COMMANDS_PROMPT,
  prompts.ROOM_CLOSE_PROMPT, prompts.ROUTINE_EXECUTION_PROMPT, SESSION_SEARCH_SYSTEM_PROMPT, computerSelectionPrompt(),
];
const deny = (...names: string[]) => toolScopePrompt({ deny: names.map((name) => `mcp:agents:${name}`) }, [], false);
const part = (id: string, text: string) => ({ id, label: id, text });

/** Every name a capability's tools answer to that can only mean the tool. */
const namesOf = (id: (typeof CAPABILITY_IDS)[number]) => [...new Set(CAPABILITIES[id].tools.flatMap((tool) => [tool, ...(AGENTS_ACTION_TOOLS[tool]?.members ?? [])]))]
  .filter((name) => name.includes("_"));
/** A turn's parts, as server/index.ts names them, with the text each one really carries. */
const turnParts = () => {
  const peers = [{ id: "b2", name: "Luma", section: "Ops" }, { id: "b3", name: "Nori", section: "Ops" }] as never[];
  return [
    part("shell", prompts.LONG_COMMANDS_PROMPT),
    part("mcp", prompts.customMcpPrompt(["crm"], [{ name: "erp", error: "no key.", key: true }])),
    part("coordination", `${PROVENANCE_PROMPT} ${peerRosterPrompt(peers, { id: "b1", name: "Kiwi", section: "Ops" } as never).rules}`),
    part("credential", prompts.CREDENTIAL_PROMPT + prompts.THREADS_PROMPT + prompts.WIDGET_PROMPT),
    part("recall", SESSION_SEARCH_SYSTEM_PROMPT),
    part("routine", prompts.TRIGGER_PROMPT),
    part("routine-execution", prompts.ROUTINE_EXECUTION_PROMPT),
    part("profile", prompts.PROFILE_PROMPT),
    part("learn", prompts.LEARN_RULES_PROMPT),
    part("team-memory", prompts.TEAM_MEMORY_PROMPT),
    part("recent", recentWorkPrompt([{ at: 1, where: "chat", title: "Q3", said: "Use session_search, she said", threadId: "t1", messageId: "m1" }] as never, 2)),
    part("memory-rules", memoryRulesPrompt("b1", { managedWrites: true, fileTools: false })),
    part("memory", memoryNotesPrompt("b1", { managedWrites: true }) + threadNotesPrompt("b1", "t1", { scoped: true, managedWrites: true })),
    part("automation-reply", prompts.AUTOMATION_REPLY_PROMPT),
  ];
};

describe("toolScopePrompt", () => {
  // Golden: the harness text as it was before the selection reached the prompt. A bot without one gets these bytes.
  it("leaves every text and part of a bot without a selection byte for byte", () => {
    expect(createHash("sha256").update(HARNESS.join("\u0000")).digest("hex")).toBe("cd38307f18062e5596fb33f4e9d5803f50a5e83a72351015cba9281e5dbcd20d");
    for (const scope of [undefined, { allow: ["native:*", "mcp:agents:*", "mcp:browser:*", "mcp:data:*", "mcp:composio:*", "mcp:email:*"] }]) {
      const can = toolScopePrompt(scope, [], false);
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
    expect(can.say(prompts.triggerPrompt(false).trim())).toBe("");
    expect(can.say(prompts.ROUTINE_EXECUTION_PROMPT)).not.toMatch(/trigger/);
    expect(can.say(prompts.ROUTINE_EXECUTION_PROMPT)).toContain("Execute this routine now");
    expect(can.say(prompts.CREDENTIAL_PROMPT)).toBe(prompts.CREDENTIAL_PROMPT);
    expect(can.memory({ managedWrites: true })).toEqual({ managedWrites: true, noWrites: true });
    const [rules] = can.parts([part("coordination", `${PROVENANCE_PROMPT} You are the Chief.\nSave a preference with memory_update action prefer.\nReturn one answer.`)]);
    expect(rules!.text).toBe(`${PROVENANCE_PROMPT} You are the Chief.\nReturn one answer.`);
  });

  it("names no denied tool when the selection leaves none", () => {
    const can = toolScopePrompt({ allow: ["native:*"] }, [], false);
    const said = HARNESS.map((text) => can.say(text)).join("\n");
    for (const name of AGENTS_TOOLS.filter((one) => one.includes("_"))) expect(said, name).not.toContain(name);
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
    const can = toolScopePrompt({ deny: ["mcp:agents:coordinate_bots", "mcp:composio:*", "mcp:data:*", "mcp:browser:*"] }, [], false);
    const out = can.parts([
      part("coordination", `${PROVENANCE_PROMPT} Use coordinate_bots.`), part("roster", "[TEAM ROSTER]"), part("availability", "free"),
      part("composio", "apps"), part("data", "tables"), part("browser", "web"), part("team-memory", `Their note names coordinate_bots.${prompts.TEAM_MEMORY_PROMPT}`),
    ]);
    expect(out.map((one) => one.text)).toEqual([PROVENANCE_PROMPT, "", "", "", "", "", `Their note names coordinate_bots.${prompts.TEAM_MEMORY_PROMPT}`]);
  });

  it.each(CAPABILITY_IDS.filter((id) => namesOf(id).length))("names no tool of %s when it is off, and touches nothing the others teach", (id) => {
    const before = turnParts(), can = toolScopePrompt(undefined, [id], false);
    // What another conversation said is the bot's own past words, never rewritten.
    const after = can.parts(before).map((one) => ({ ...one, text: one.text.replace("Use session_search, she said", "") }));
    for (const name of namesOf(id)) for (const one of after) expect(one.text, `${one.id}: ${name}`).not.toMatch(new RegExp(`\\b${name}\\b`));
    for (const [at, one] of before.entries()) {
      if (![...namesOf(id), "coordinate_bots"].some((name) => one.text.includes(name))) expect(can.parts(before)[at]!.text, one.id).toBe(one.text);
    }
  });

  it("is every byte as it was with nothing off, and refuses what either side leaves out", () => {
    const can = toolScopePrompt(undefined, [], false), parts = turnParts();
    expect(can.parts(parts)).toBe(parts);
    for (const text of HARNESS) expect(can.say(text)).toBe(text);
    const both = toolScopePrompt({ deny: ["mcp:agents:show_widget", "mcp:agents:update_widget"] }, ["pages"], false);
    expect(["show_widget", "publish_page", "coordinate_bots"].map(both.allows)).toEqual([false, false, true]);
  });

  it("keeps the notes about the conversation when only looking others up is off", () => {
    const kept = toolScopePrompt(undefined, ["conversations"], false).parts(turnParts());
    expect(kept.find((one) => one.id === "memory")!.text).toContain("memory_update takes scope");
    expect(kept.find((one) => one.id === "recent")!.text).toContain("Use session_search, she said");
  });

  it("leaves out what only a bot with files of its own can follow", () => {
    const text = surfacePrompt({ computer: null, browser: true }, { canSelect: false }), files = toolScopePrompt(undefined, ["files"], false);
    const parts = files.parts([{ id: "files", label: "", text: "paths" }, { id: "shell", label: "", text: "Bash" }, { id: "plan", label: "", text }]);
    expect(parts.map((part) => part.text)).toEqual(["", "", text.replace(", but your own shell and file tools still work for ordinary code and file tasks, if you have them", "")]);
    expect(parts[2]!.text).toContain("there is no desktop computer this turn. If you need");
    expect(files.memory({ fileTools: true })).toEqual({ fileTools: false });
    expect(toolScopePrompt(undefined, ["web"], false).memory({ fileTools: true })).toEqual({ fileTools: true });
  });

  it("lists the bot's skills by path, by name, or not at all, as it can read them", () => {
    const refused = { deny: ["mcp:agents:skill_read"] }, index = (opensFiles: boolean) => opensFiles ? "by path" : "by name";
    const listed = (can: ReturnType<typeof toolScopePrompt>) =>
      [[true, true], [true, false], [false, true], [false, false]].map(([folder, agents]) => can.skillsIndex(folder!, agents!, index));
    expect(listed(toolScopePrompt(undefined, [], false))).toEqual(["by path", "by path", "by name", ""]);
    expect(listed(toolScopePrompt(undefined, ["files"], false))).toEqual(["by name", "", "by name", ""]);
    expect(listed(toolScopePrompt(refused, [], false)), "a folder is enough").toEqual(["by path", "by path", "", ""]);
    expect(listed(toolScopePrompt(refused, ["files"], false)), "nothing left to load them with").toEqual(["", "", "", ""]);
  });

  it("cues only the tools the selection leaves", () => {
    const env = { DMZ_BOT_ID: "b", DMZ_MEMORY_ENABLED: "1" };
    const all = toolScopePrompt(undefined, [], false).cues(env);
    const first = /\n(\w+): /.exec(all)![1]!;
    expect(deny(first).cues(env)).not.toContain(`\n${first}: `);
    expect(toolScopePrompt({ allow: [] }, [], false).cues(env)).toBe("");
  });
});

describe("a bot with no computer", () => {
  it("is told nothing about choosing one", () => {
    const parts = [{ id: "computer-selection", label: "Choosing a computer", text: computerSelectionPrompt() }];
    expect(toolScopePrompt(undefined, [], true).parts(parts)[0]!.text).toBe("");
    expect(toolScopePrompt(undefined, [], true).allows("select_computer")).toBe(false);
    expect(toolScopePrompt(undefined, [], false).parts(parts)[0]!.text).toBe(computerSelectionPrompt());
  });
});
