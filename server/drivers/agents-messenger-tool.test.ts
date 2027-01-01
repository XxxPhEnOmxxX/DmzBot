import { describe, expect, it } from "vitest";

import { CAPABILITY_IDS } from "../../shared/capabilities.ts";
import { classOf } from "../action-class.ts";
import { callTool } from "./agents-call.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { withDeferMarks } from "./agents-claude-defer.ts";
import { BOTH_MESSENGER_TOOL_DEFINITION, LEFT_MESSENGER_TOOL_DEFINITION, MATTER_MESSENGER_TOOL_DEFINITION, MESSENGER_TOOL, MESSENGER_TOOL_DEFINITION } from "./agents-messenger-tool.ts";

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

describe("the messenger tool where someone outside is answered only about a matter", () => {
  it("is the one tool there is, with what reports back and what says the message is about something else", () => {
    const listed = tools({ DMZ_MESSENGER: "1", DMZ_MESSENGER_MATTER: "1", DMZ_DMZBOT: "1", DMZ_SKILL_AUTHORING: "1", DMZ_TEAM_PEOPLE: "1" });
    expect(listed.map(({ name }) => name)).toEqual([MESSENGER_TOOL]);
    expect(listed[0]!.description).toBe(MATTER_MESSENGER_TOOL_DEFINITION.description);
    expect(MATTER_MESSENGER_TOOL_DEFINITION.name).toBe(MESSENGER_TOOL);
    expect(Buffer.byteLength(JSON.stringify(MATTER_MESSENGER_TOOL_DEFINITION))).toBeLessThanOrEqual(700);
    expect(MATTER_MESSENGER_TOOL_DEFINITION.inputSchema.properties.action.enum).toEqual(["report", "off_matter"]);
    for (const action of ["report", "off_matter"]) expect(classOf({ tool: MESSENGER_TOOL, server: "agents", args: { action }, threadId: "t" })).toBeNull();
  });

  it("asks the server with what is reported", async () => {
    const sent: unknown[] = [];
    await callTool(MESSENGER_TOOL, { action: "report", text: "It arrived.", quote: "arrived", matter: "The part" } as never, { client: { apiResponse: async (_path: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return { ok: true, body: {} }; } } } as never);
    expect(sent).toEqual([{ action: "report", text: "It arrived.", quote: "arrived", matter: "The part" }]);
    await callTool(MESSENGER_TOOL, { action: "report", text: "Yes.", done: true, owes: false } as never, { client: { apiResponse: async (_path: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return { ok: true, body: {} }; } } } as never);
    expect(sent.at(-1)).toEqual({ action: "report", text: "Yes.", done: true, owes: false });
  });
});

describe("the messenger tool for the owner of a personal bot with a channel of their own", () => {
  const actions = (env: Record<string, string>) => (tools(env).find(({ name }) => name === MESSENGER_TOOL)?.inputSchema as { properties: { action: { enum: string[] } } } | undefined)?.properties.action.enum;
  const LEFT = ["left_read", "left_ignore", "left_block", "left_settings"];

  it("reads and settles what strangers left, and has the rest only where it answers a messenger", () => {
    expect(actions({ DMZ_MESSENGER: "left" })).toEqual(LEFT);
    expect(actions({ DMZ_MESSENGER: "both" })).toEqual(["transfer", "stop_messages", "speak", ...LEFT]);
    expect(actions({ DMZ_MESSENGER: "1" })).not.toContain("left_read");
    expect(actions({})).toBeUndefined();
  });

  it("takes at most 700 bytes and names no messenger", () => {
    for (const definition of [LEFT_MESSENGER_TOOL_DEFINITION, BOTH_MESSENGER_TOOL_DEFINITION]) {
      expect(Buffer.byteLength(JSON.stringify(definition))).toBeLessThanOrEqual(700);
      expect(JSON.stringify(definition)).not.toMatch(/telegram|whatsapp/i);
    }
  });

  it("sends the number and the settings as they were given", async () => {
    const sent: unknown[] = [];
    const client = { apiResponse: async (_path: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return { ok: true, body: { text: "Done." } }; } };
    await callTool(MESSENGER_TOOL, { action: "left_block", number: 3 } as never, { client } as never);
    await callTool(MESSENGER_TOOL, { action: "left_settings", off: false, every_hours: 24 } as never, { client } as never);
    expect(sent).toEqual([{ action: "left_block", number: 3 }, { action: "left_settings", off: false, every_hours: 24 }]);
  });
});
