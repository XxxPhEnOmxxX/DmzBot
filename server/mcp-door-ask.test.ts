import { describe, expect, it } from "vitest";

import { takeDoor } from "./mcp-door-ask.ts";

describe("takeDoor", () => {
  it("is no door only when nothing of one is there", () => {
    expect(takeDoor({ PATH: "/bin" })).toBeUndefined();
  });

  it("refuses when part of the door was lost on the way, and leaves nothing of it behind", async () => {
    const env: NodeJS.ProcessEnv = { DMZ_MCP_TOKEN_DOOR: "bearer", PATH: "/bin" };
    const door = takeDoor(env)!;
    expect(env).toEqual({ PATH: "/bin" });
    expect(await door("send_email", {})).toMatchObject({ isError: true });
  });

  // Claude's process holds these for its hook (drivers/claude-hooks.ts), and the servers Claude starts inherit them.
  it("is no door when what it finds is the engine's own hook, which asks for these calls itself", () => {
    const env: NodeJS.ProcessEnv = { DMZ_MCP_DOOR_URL: "http://127.0.0.1:9", DMZ_MCP_DOOR_TOKEN_FILE: "/turn/token", PATH: "/bin" };
    expect(takeDoor(env)).toBeUndefined();
    expect(env).toEqual({ PATH: "/bin" });
  });
});
