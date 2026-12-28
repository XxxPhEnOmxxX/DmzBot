import { expect, it } from "vitest";

import { CAPABILITY_IDS } from "../../shared/capabilities.ts";
import { classOf } from "../action-class.ts";
import { isReadOnlyAgentTool } from "../agent-tool-policy.ts";
import { callTool } from "./agents-call.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { withDeferMarks } from "./agents-claude-defer.ts";
import { DEMANDS_TOOL_DEFINITION } from "./agents-demands-tool.ts";

const listed = (env: Record<string, string> = {}) => availableTools(catalogProfileFromEnv(env)).map(({ name }) => name);
const ACTIONS = (DEMANDS_TOOL_DEFINITION.inputSchema.properties.action as { enum: string[] }).enum;

it("takes at most 1,500 bytes, and Claude sends only its name until it is looked for", () => {
  expect(Buffer.byteLength(JSON.stringify(DEMANDS_TOOL_DEFINITION))).toBeLessThanOrEqual(1_500);
  expect(withDeferMarks([DEMANDS_TOOL_DEFINITION])[0]).toMatchObject({ _meta: { "anthropic/alwaysLoad": false } });
});

it("is listed only with the single line, whatever capability is off", () => {
  for (const env of [{}, { DMZ_LINES: "0" }] as Record<string, string>[]) expect(listed(env)).not.toContain("demands");
  expect(listed({ DMZ_LINES: "1", DMZ_TOOLS_OFF: CAPABILITY_IDS.join(",") })).toContain("demands");
});

it("has no way to give a yes, answer for a person, cancel or reopen, and asks nothing for the bot's own work", () => {
  expect(ACTIONS).toEqual(["list", "read", "open", "update", "close", "same", "assign", "take", "link", "undo"]);
  for (const action of ACTIONS) expect([action, classOf({ tool: "demands", server: "agents", args: { action }, threadId: "t" })]).toEqual([action, null]);
  expect(classOf({ tool: "demands", server: "agents", args: { action: "elsewhere" }, threadId: "t" }), "one in another line").toBe("write");
  expect(isReadOnlyAgentTool("demands")).toBe(false);
});

it("asks the server, and gives back its words", async () => {
  const sent: unknown[] = [];
  const call = (args: object, answer: { ok: boolean; body: object } = { ok: true, body: { text: "Said." } }) => callTool("demands", args as never, { client: { apiResponse: async (path: string, init?: { method?: string; body?: string }) => { sent.push([path, init?.method, JSON.parse(init!.body!)]); return answer; } } } as never);
  expect(await call({ action: "update", need: "x", due: null })).toEqual({ text: "Said." });
  expect(sent).toEqual([["/api/internal/demands", "POST", { action: "update", need: "x" }]]);
  expect(await call({}, { ok: false, body: { error: "No." } })).toEqual({ text: "No.", isError: true });
});
