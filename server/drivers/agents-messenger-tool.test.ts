import { describe, expect, it } from "vitest";

import { CAPABILITY_IDS } from "../../shared/capabilities.ts";
import { classOf } from "../action-class.ts";
import { callTool } from "./agents-call.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { withDeferMarks } from "./agents-claude-defer.ts";
import { MESSENGER_TOOL, MESSENGER_TOOL_DEFINITION } from "./agents-messenger-tool.ts";

const tools = (env: Record<string, string> = {}) => availableTools(catalogProfileFromEnv(env));

describe("the messenger tool", () => {
  it("takes at most 700 bytes, and Claude sends only its name until it is looked for", () => {
    expect(Buffer.byteLength(JSON.stringify(MESSENGER_TOOL_DEFINITION))).toBeLessThanOrEqual(700);
    expect(withDeferMarks([MESSENGER_TOOL_DEFINITION])[0]).toMatchObject({ _meta: { "anthropic/alwaysLoad": false } });
  });

  it("is listed only in a conversation of a messenger, whatever capability is off, and the rest is the same", () => {
    expect(tools().map(({ name }) => name)).not.toContain(MESSENGER_TOOL);
    expect(tools({ DMZ_MESSENGER: "0" })).toEqual(tools());
    expect(tools({ DMZ_MESSENGER: "1" }).filter(({ name }) => name !== MESSENGER_TOOL)).toEqual(tools());
    expect(tools({ DMZ_MESSENGER: "1", DMZ_TOOLS_OFF: CAPABILITY_IDS.join(",") }).map(({ name }) => name)).toContain(MESSENGER_TOOL);
  });

  it("names no kind of messenger, and asks nobody's yes: the server decides whom it may go to", () => {
    expect(JSON.stringify(MESSENGER_TOOL_DEFINITION)).not.toMatch(/telegram|whatsapp/i);
    for (const action of ["transfer", "stop_messages"]) expect(classOf({ tool: MESSENGER_TOOL, server: "agents", args: { action }, threadId: "t" })).toBeNull();
  });

  it("asks the server, and gives back its words", async () => {
    const sent: unknown[] = [];
    const call = (args: object, answer = { ok: true, body: { text: "Said." } as object }) => callTool(MESSENGER_TOOL, args as never, { client: { apiResponse: async (path: string, init: { method: string; body: string }) => { sent.push([path, init.method, JSON.parse(init.body)]); return answer; } } } as never);
    expect(await call({ action: "transfer", to: "Stock", extra: 1 })).toEqual({ text: "Said." });
    expect(sent).toEqual([["/api/internal/messenger", "POST", { action: "transfer", to: "Stock" }]]);
    expect(await call({}, { ok: false, body: { error: "No." } })).toEqual({ text: "No.", isError: true });
  });
});
