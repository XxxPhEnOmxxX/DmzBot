import { describe, expect, it } from "vitest";

import { agentsServerEnv } from "../agents-turn.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";

type Listed = { name: string; description: string; inputSchema: { properties: Record<string, { enum?: string[] }> } };
const listed = (env: NodeJS.ProcessEnv, name: string) => availableTools(catalogProfileFromEnv(env)).find((tool) => tool.name === name) as unknown as Listed;

describe("the automation tools with no event service", () => {
  it("do not offer app events", () => {
    const env = { DMZ_APP_EVENTS: "0" };
    const trigger = listed(env, "trigger"), info = listed(env, "trigger_info");
    expect(trigger.inputSchema.properties.when!.enum).toEqual(["schedule", "webhook", "limit_reset"]);
    expect(Object.keys(trigger.inputSchema.properties)).not.toEqual(expect.arrayContaining(["app"]));
    expect(Object.keys(trigger.inputSchema.properties)).not.toContain("event");
    expect(Object.keys(trigger.inputSchema.properties)).not.toContain("account");
    expect(trigger.description).not.toMatch(/app_event|connected app/);
    expect(info.inputSchema.properties.action!.enum).toEqual(["list", "script"]);
    expect(info.description).not.toMatch(/when=app_event|events:/);
  });

  it("offer them where the service is there", () => {
    expect(listed({}, "trigger").inputSchema.properties.when!.enum).toContain("app_event");
    expect(listed({}, "trigger_info").inputSchema.properties.action!.enum).toContain("events");
  });

  it("follow the server's answer", () => {
    const env = (appEvents?: boolean) => agentsServerEnv(
      { bot: { id: "bot-a" }, threadId: "t", room: false, teamComputer: false, host: { appEvents } } as unknown as Parameters<typeof agentsServerEnv>[0],
      { generation: "g", depth: 0, skillAuthoring: false }, () => "bearer", "http://127.0.0.1:1",
    ).DMZ_APP_EVENTS;
    expect(env(false)).toBe("0");
    expect(env(true)).toBe("1");
  });
});
