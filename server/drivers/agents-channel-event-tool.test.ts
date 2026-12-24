import { describe, expect, it } from "vitest";

import { CAPABILITY_IDS } from "../../shared/capabilities.ts";
import { toolListFloorBytes } from "../tool-list-budget.ts";
import { callTool } from "./agents-call.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { CHANNEL_EVENT_TOOL_DEFINITION } from "./agents-channel-event-tool.ts";
import { withDeferMarks } from "./agents-claude-defer.ts";

const listed = (env: Record<string, string> = {}) => availableTools(catalogProfileFromEnv(env)).map(({ name }) => name);
type Sent = { path: string; body: { id: string; type: string; fields?: unknown } };
/** The harness, answering each send with the next of `answers`; an Error is a connection that broke. */
function harness(...answers: (Error | { ok: boolean; body: object })[]) {
  const sent: Sent[] = [];
  const apiResponse = async (path: string, init: { body: string }) => {
    sent.push({ path, body: JSON.parse(init.body) });
    const answer = answers.shift()!;
    if (answer instanceof Error) throw answer;
    return { status: answer.ok ? 200 : 409, ...answer };
  };
  return { sent, call: (args: object) => callTool("channel_event", args as never, { client: { apiResponse } } as never) };
}
const DONE = { ok: true, body: { text: "Done." } };

describe("the channel_event tool", () => {
  it("is at most 350 bytes, and Claude sends only its name until it is looked for", () => {
    expect(Buffer.byteLength(JSON.stringify(CHANNEL_EVENT_TOOL_DEFINITION))).toBeLessThanOrEqual(350);
    expect(toolListFloorBytes([CHANNEL_EVENT_TOOL_DEFINITION])).toBeLessThanOrEqual(350);
    expect(withDeferMarks([CHANNEL_EVENT_TOOL_DEFINITION])[0]).toMatchObject({ _meta: { "anthropic/alwaysLoad": false } });
  });

  it("is listed only where the conversation's channel takes events from its bot, and adds nothing else", () => {
    expect(listed()).not.toContain("channel_event");
    expect(listed({ DMZ_CHANNEL_EVENTS: "0" })).not.toContain("channel_event");
    expect(listed({ DMZ_CHANNEL_EVENTS: "1" }).filter((name) => name !== "channel_event")).toEqual(listed());
    expect(listed({ DMZ_CHANNEL_EVENTS: "1" })).toContain("channel_event");
  });

  it("stays with every capability off: the channel alone decides it", () => {
    expect(listed({ DMZ_CHANNEL_EVENTS: "1", DMZ_TOOLS_OFF: CAPABILITY_IDS.join(",") })).toContain("channel_event");
  });

  it("sends the type and the fields with an id of its own, a new one for each call", async () => {
    const { sent, call } = harness(DONE, DONE);
    expect(await call({ type: "hand_over", fields: { team: "billing" } })).toEqual({ text: "Done." });
    await call({ type: "finished" });
    expect(sent[0]).toEqual({ path: "/api/internal/channel-event", body: { id: expect.stringMatching(/^[0-9a-f-]{36}$/), type: "hand_over", fields: { team: "billing" } } });
    expect(sent[1]!.body).toEqual({ id: expect.any(String), type: "finished" });
    expect(sent[1]!.body.id).not.toBe(sent[0]!.body.id);
  });

  it("sends the same id again when the connection broke, and gives up after the second", async () => {
    const once = harness(new Error("socket hang up"), DONE);
    expect(await once.call({ type: "finished" })).toEqual({ text: "Done." });
    expect(once.sent[1]).toEqual(once.sent[0]);
    const never = harness(new Error("socket hang up"), new Error("socket hang up"));
    const told = await never.call({ type: "finished" });
    expect(told).toMatchObject({ isError: true, text: expect.stringMatching(/may or may not/) });
    expect(never.sent).toHaveLength(2);
  });

  it("tells a refusal as an error, and does not send it again", async () => {
    const { sent, call } = harness({ ok: false, body: { error: "No." } });
    expect(await call({ type: "made_up" })).toEqual({ text: "No.", isError: true });
    expect(sent).toHaveLength(1);
  });
});
