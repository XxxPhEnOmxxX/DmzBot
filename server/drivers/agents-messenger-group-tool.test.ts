import { describe, expect, it } from "vitest";

import { CAPABILITY_IDS } from "../../shared/capabilities.ts";
import { classOf } from "../action-class.ts";
import { callTool } from "./agents-call.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { MESSENGER_GROUP_TOOL, MESSENGER_GROUP_TOOL_DEFINITION } from "./agents-messenger-group-tool.ts";

const names = (env: Record<string, string> = {}) => availableTools(catalogProfileFromEnv(env)).map(({ name }) => name);

describe("what a bot has in a messenger's group", () => {
  it("is what it knows, its notes there and the marked connections, whatever else is on", () => {
    const all = { DMZ_MESSENGER_GROUP: "1", DMZ_MESSENGER: "1", DMZ_LINES: "1", DMZ_MEMORY_ENABLED: "1", DMZ_SKILL_AUTHORING_ENABLED: "1", DMZ_X_RESEARCH: "1", DMZ_COORDINATOR: "1", DMZ_COMPUTER_SELECTION: "1" };
    expect(names(all).sort()).toEqual([MESSENGER_GROUP_TOOL, "memory_update", "skill_read", "skills_list"].sort());
    expect(names({ ...all, DMZ_TOOLS_OFF: CAPABILITY_IDS.join(",") })).toContain(MESSENGER_GROUP_TOOL);
    expect(names({ ...all, DMZ_MEMORY_ENABLED: "0" })).not.toContain("memory_update");
  });

  it("has the messenger too in the work of a trigger of the group, which may ask to speak there", () => {
    const work = { DMZ_MESSENGER_GROUP: "trigger", DMZ_MESSENGER: "1", DMZ_MEMORY_ENABLED: "1", DMZ_SKILL_AUTHORING_ENABLED: "1", DMZ_LINES: "1", DMZ_X_RESEARCH: "1", DMZ_COORDINATOR: "1", DMZ_COMPUTER_SELECTION: "1", DMZ_SHARED_COMPUTERS_ENABLED: "1" };
    expect(names(work).sort()).toEqual([MESSENGER_GROUP_TOOL, "messenger", "memory_update", "skill_read", "skills_list"].sort());
  });

  it("is nowhere else, and changes no other list", () => {
    expect(names()).not.toContain(MESSENGER_GROUP_TOOL);
    expect(names({ DMZ_MESSENGER_GROUP: "0" })).toEqual(names());
  });

  it("takes at most 700 bytes, names no messenger, and is asked about by the server itself", () => {
    expect(Buffer.byteLength(JSON.stringify(MESSENGER_GROUP_TOOL_DEFINITION))).toBeLessThanOrEqual(700);
    expect(JSON.stringify(MESSENGER_GROUP_TOOL_DEFINITION)).not.toMatch(/telegram|whatsapp/i);
    for (const action of ["list", "call"]) expect(classOf({ tool: MESSENGER_GROUP_TOOL, server: "agents", args: { action }, threadId: "t" })).toBeNull();
  });

  it("asks the server, and gives back its words", async () => {
    const sent: unknown[] = [];
    const call = (args: object, answer = { ok: true, body: { text: "Said." } as object }) => callTool(MESSENGER_GROUP_TOOL, args as never, { client: { apiResponse: async (path: string, init: { method: string; body: string }) => { sent.push([path, init.method, JSON.parse(init.body)]); return answer; } } } as never);
    expect(await call({ action: "call", connection: "crm", tool: "save", arguments: { a: 1 }, extra: 1 })).toEqual({ text: "Said." });
    await call({ action: "list" });
    expect(sent).toEqual([["/api/internal/group-connections", "POST", { action: "call", connection: "crm", tool: "save", arguments: { a: 1 } }], ["/api/internal/group-connections", "POST", { action: "list" }]]);
    expect(await call({}, { ok: false, body: { error: "No." } })).toEqual({ text: "No.", isError: true });
  });
});
