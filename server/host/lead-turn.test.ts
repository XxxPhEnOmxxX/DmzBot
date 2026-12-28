// What a turn in which a leader says who does it goes without, and when it may know what it is about.
import { expect, it } from "vitest";

import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import { builtInsOff, capabilitiesOff } from "../tool-groups.ts";
import { createLeadTurns } from "./lead-turn.ts";

const turns = (inherits = false) => createLeadTurns({ givesOut: (thread) => thread === "lead", inheritsMcp: () => inherits });
const WORDS = 'DmzBot woke you.\n- d1: "Order shirts"; urgent', TYPE = "DmzBot woke you.\n- d1: what it is about is not yours to read; urgent";

it("goes without the engine's own tools and without any server but the one it answers through", () => {
  const lead = turns(), bot = { name: "Lead", toolsOff: ["pages", "web"] };
  expect(builtInsOff(capabilitiesOff(lead.without("lead", bot)), "claudeAgent")).toEqual({ builtInsOff: ["files", "web", "subagents"] });
  expect(lead.without("lead", bot).toolsOff, "what was off stays off, once").toEqual(["pages", "web", "files", "subagents"]);
  const scope = lead.scope("lead", "claudeAgent", undefined);
  expect(["crm", "browser", "data", "email", "composio", "computer"].filter((server) => canUseMcpServer(scope, server))).toEqual([]);
  expect(allowsTool(scope, { kind: "mcp", server: "agents", name: "demands" })).toBe(true);
});

it("only takes away from what the bot has", () => {
  const scope = turns().scope("lead", "claudeAgent", { allow: ["native:Read", "mcp:crm:*", "mcp:agents:demands"], deny: ["mcp:agents:memory_log"] });
  expect(scope).toEqual({ allow: ["native:Read", "mcp:agents:demands"], deny: ["mcp:agents:memory_log"] });
});

it("changes nothing of another conversation of the same bot", () => {
  const lead = turns(), bot = { toolsOff: ["pages"] }, scope = { deny: ["mcp:crm:*"] };
  expect([lead.without("chat", bot), lead.scope("chat", "claudeAgent", scope), lead.scope("chat", "codex", undefined)]).toEqual([bot, scope, undefined]);
  expect(() => lead.assertCut("chat", "codex", WORDS, true)).not.toThrow();
});

it("tells what it is about only where every one of those tools can be taken away", () => {
  expect(["claudeAgent", "codex", "groq", undefined].map((kind) => turns().mayTell(kind))).toEqual([true, false, false, false]);
  expect(turns(true).mayTell("claudeAgent"), "the machine's own servers come in too").toBe(false);
  expect(turns().scope("lead", "qoderAgent", undefined), "an engine that takes no selection still gives it out").toBeUndefined();
});

it("starts no turn that knows what it is about on an engine that came in its place", () => {
  expect(() => turns().assertCut("lead", "claudeAgent", WORDS, true)).not.toThrow();
  expect(() => turns().assertCut("lead", "codex", TYPE, true)).not.toThrow();
  expect(() => turns().assertCut("lead", "codex", WORDS, true)).toThrow(/other engine/);
  expect(() => turns().assertCut("lead", "codex", WORDS.replace("Order shirts", "- d1: what it is about is not yours to read"), true), "words that say so are not that").toThrow();
  expect(() => turns().assertCut("lead", "codex", "And now?", false), "a person who operates it wrote").not.toThrow();
});
