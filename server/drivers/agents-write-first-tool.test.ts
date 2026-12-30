import { describe, expect, it } from "vitest";

import { CAPABILITY_IDS } from "../../shared/capabilities.ts";
import { classOf } from "../action-class.ts";
import { callTool } from "./agents-call.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { withDeferMarks } from "./agents-claude-defer.ts";
import { WRITE_FIRST_TOOL, WRITE_FIRST_TOOL_DEFINITION } from "./agents-write-first-tool.ts";

const tools = (env: Record<string, string> = {}) => availableTools(catalogProfileFromEnv(env));

describe("the tool that writes first to someone outside", () => {
  it("takes at most 900 bytes, and Claude sends only its name until it is looked for", () => {
    expect(Buffer.byteLength(JSON.stringify(WRITE_FIRST_TOOL_DEFINITION))).toBeLessThanOrEqual(900);
    expect(withDeferMarks([WRITE_FIRST_TOOL_DEFINITION])[0]).toMatchObject({ _meta: { "anthropic/alwaysLoad": false } });
  });

  it("is listed only where the way is open, never in a group, and the rest is the same", () => {
    expect(tools().map(({ name }) => name)).not.toContain(WRITE_FIRST_TOOL);
    expect(tools({ DMZ_WRITE_FIRST: "0" })).toEqual(tools());
    expect(tools({ DMZ_WRITE_FIRST: "1" }).filter(({ name }) => name !== WRITE_FIRST_TOOL)).toEqual(tools());
    expect(tools({ DMZ_WRITE_FIRST: "1", DMZ_TOOLS_OFF: CAPABILITY_IDS.join(",") }).map(({ name }) => name)).toContain(WRITE_FIRST_TOOL);
    expect(tools({ DMZ_WRITE_FIRST: "1", DMZ_MESSENGER_GROUP: "1" }).map(({ name }) => name)).not.toContain(WRITE_FIRST_TOOL);
  });

  it("takes a template and its fields only where a channel has them, in few bytes more", () => {
    const written = (env: Record<string, string>) => tools(env).find(({ name }) => name === WRITE_FIRST_TOOL)!.inputSchema as { properties: Record<string, unknown>; required: string[] };
    expect(written({ DMZ_WRITE_FIRST: "1" })).toEqual(WRITE_FIRST_TOOL_DEFINITION.inputSchema);
    const templated = written({ DMZ_WRITE_FIRST: "templates" });
    expect(Object.keys(templated.properties)).toEqual([...Object.keys(WRITE_FIRST_TOOL_DEFINITION.inputSchema.properties), "template"]);
    // Closing a matter takes its title alone, as where there are no templates.
    expect(templated.required).toEqual(["matter"]);
    expect(tools({ DMZ_WRITE_FIRST: "templates" }).filter(({ name }) => name !== WRITE_FIRST_TOOL)).toEqual(tools());
    const bytes = (one: object) => Buffer.byteLength(JSON.stringify(one));
    expect(bytes(tools({ DMZ_WRITE_FIRST: "templates" }).find(({ name }) => name === WRITE_FIRST_TOOL)!) - bytes(WRITE_FIRST_TOOL_DEFINITION)).toBeLessThanOrEqual(400);
  });

  it("names no kind of messenger, and is sending for who reads its class", () => {
    expect(JSON.stringify(WRITE_FIRST_TOOL_DEFINITION)).not.toMatch(/telegram|whatsapp/i);
    expect(classOf({ tool: WRITE_FIRST_TOOL, server: "agents", args: {}, threadId: "t" })).toBe("send-pay");
  });

  it("asks the server, and gives back its words", async () => {
    const sent: unknown[] = [];
    const call = (args: object, answer = { ok: true, body: { text: "Asked." } as object }) => callTool(WRITE_FIRST_TOOL, args as never, { client: { apiResponse: async (path: string, init: { method: string; body: string }) => { sent.push([path, init.method, JSON.parse(init.body)]); return answer; } } } as never);
    expect(await call({ to: "Rui", text: "Hi", matter: "Part", at: null, extra: 1 })).toEqual({ text: "Asked." });
    expect(sent).toEqual([["/api/internal/write-first", "POST", { to: "Rui", text: "Hi", matter: "Part" }]]);
    await call({ to: "Rui", matter: "Part", template: { name: "visit", fields: { when: "Monday" } } });
    expect(sent.at(-1)).toEqual(["/api/internal/write-first", "POST", { to: "Rui", matter: "Part", template: { name: "visit", fields: { when: "Monday" } } }]);
    sent.length = 1;
    await call({ close: true, matter: "Part" });
    expect(sent.at(-1)).toEqual(["/api/internal/write-first", "POST", { matter: "Part", close: true }]);
    expect(await call({}, { ok: false, body: { error: "No." } })).toEqual({ text: "No.", isError: true });
  });
});
