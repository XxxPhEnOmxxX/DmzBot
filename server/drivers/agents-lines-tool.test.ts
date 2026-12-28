import { describe, expect, it } from "vitest";

import { CAPABILITY_IDS } from "../../shared/capabilities.ts";
import { classOf } from "../action-class.ts";
import { isReadOnlyAgentTool } from "../agent-tool-policy.ts";
import { callTool } from "./agents-call.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { withDeferMarks } from "./agents-claude-defer.ts";
import { LINES_TOOL_DEFINITIONS } from "./agents-lines-tool.ts";

const listed = (env: Record<string, string> = {}) => availableTools(catalogProfileFromEnv(env)).map(({ name }) => name);
const NAMES = ["lines", "line_act"];

describe("the lines and line_act tools", () => {
  it("take at most 1,100 bytes together, and Claude sends only their names until they are looked for", () => {
    expect(Buffer.byteLength(JSON.stringify(LINES_TOOL_DEFINITIONS))).toBeLessThanOrEqual(1_100);
    for (const tool of withDeferMarks([...LINES_TOOL_DEFINITIONS])) expect(tool).toMatchObject({ _meta: { "anthropic/alwaysLoad": false } });
  });

  it("are listed only where the single line is on, and add nothing else, whatever capability is off", () => {
    for (const env of [{}, { DMZ_LINES: "0" }] as Record<string, string>[]) expect(listed(env).filter((name) => NAMES.includes(name))).toEqual([]);
    const on = listed({ DMZ_LINES: "1", DMZ_TOOLS_OFF: CAPABILITY_IDS.join(",") });
    expect(on).toEqual(expect.arrayContaining(NAMES));
    expect(listed({ DMZ_LINES: "1" }).filter((name) => ![...NAMES, "demands"].includes(name))).toEqual(listed());
  });

  it("offer no way to take a line over, and class acting as a change", () => {
    const act = LINES_TOOL_DEFINITIONS.find(({ name }) => name === "line_act")!;
    expect((act.inputSchema.properties as { action: { enum: string[] } }).action.enum).toEqual(["guide", "pause", "resume", "cancel"]);
    for (const action of ["guide", "pause", "resume", "cancel"]) expect(classOf({ tool: "line_act", server: "agents", args: { action }, threadId: "t" })).toBe("write");
    expect([classOf({ tool: "lines", server: "agents", args: { action: "read" }, threadId: "t" }), isReadOnlyAgentTool("lines"), isReadOnlyAgentTool("line_act")]).toEqual([null, true, false]);
  });

  it("ask the server, and give back its words", async () => {
    const sent: unknown[] = [];
    const call = (name: string, args: object, answer = { ok: true, body: { text: "Said." } as object }) => callTool(name, args as never, { client: { apiResponse: async (path: string, init?: { method?: string; body?: string }) => { sent.push([path, init?.method, init?.body && JSON.parse(init.body)]); return { status: 200, ...answer }; } } } as never);
    expect(await call("lines", {})).toEqual({ text: "Said." });
    await call("lines", { action: "read", line: "abc d", session: "s", page: 2 });
    await call("line_act", { action: "guide", line: "abc", text: "Go", extra: 1 });
    expect(sent).toEqual([
      ["/api/internal/lines?action=list", undefined, undefined],
      ["/api/internal/lines?action=read&line=abc+d&session=s&page=2", undefined, undefined],
      ["/api/internal/line-act", "POST", { action: "guide", line: "abc", text: "Go" }],
    ]);
    expect(await call("line_act", {}, { ok: false, body: { error: "No." } })).toEqual({ text: "No.", isError: true });
  });
});
