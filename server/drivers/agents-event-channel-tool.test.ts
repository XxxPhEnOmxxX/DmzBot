import { describe, expect, it } from "vitest";

import { toolListFloorBytes } from "../tool-list-budget.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { withDeferMarks } from "./agents-claude-defer.ts";
import { callEventChannelTool, EVENT_CHANNEL_TOOL_DEFINITION } from "./agents-event-channel-tool.ts";
import { turnedOffRefusal } from "./agents-tool-groups.ts";

const listed = (off: string[] = []) => availableTools({ ...catalogProfileFromEnv({}), ...(off.length ? { toolsOff: off as never } : {}) }).map(({ name }) => name);

describe("the event_flow tool", () => {
  it("is at most 700 bytes, 425 at its shortest, and Claude sends only its name until it is looked for", () => {
    expect(Buffer.byteLength(JSON.stringify(EVENT_CHANNEL_TOOL_DEFINITION))).toBeLessThanOrEqual(700);
    expect(toolListFloorBytes([EVENT_CHANNEL_TOOL_DEFINITION]), "past this a full Antigravity session leaves a connected app's tool out").toBeLessThanOrEqual(425);
    expect(withDeferMarks([EVENT_CHANNEL_TOOL_DEFINITION])[0]).toMatchObject({ _meta: { "anthropic/alwaysLoad": false } });
  });

  it("is neither listed nor answered with automations off, as any tool of theirs", () => {
    expect(listed()).toContain("event_flow");
    expect(listed(["automations"])).not.toContain("event_flow");
    expect(turnedOffRefusal("event_flow", "event_flow", ["automations"])).toBe(turnedOffRefusal("trigger", "trigger", ["automations"])!.replace("trigger", "event_flow"));
  });

  it("sends its arguments as they are, and tells a refusal as an error", async () => {
    const sent: unknown[] = [];
    const context = (ok: boolean) => ({ client: { apiResponse: async (path: string, init: { body: string }) => { sent.push([path, JSON.parse(init.body)]); return { ok, status: ok ? 200 : 409, body: ok ? { text: "Done." } : { error: "No." } }; } } }) as never;
    expect(await callEventChannelTool({ action: "list" }, context(true))).toEqual({ text: "Done." });
    expect(await callEventChannelTool({ action: "read" }, context(false))).toEqual({ text: "No.", isError: true });
    expect(sent[0]).toEqual(["/api/internal/event-channel", { action: "list" }]);
  });
});
