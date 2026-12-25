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
});
