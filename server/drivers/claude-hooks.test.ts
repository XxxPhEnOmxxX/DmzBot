import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { claudeDoor } from "./claude-hooks.ts";

describe("claudeDoor", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "claude-door-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const door = { url: "http://127.0.0.1:2", token: "t" };
  const wire = (input: { door?: typeof door; servers: string[]; own?: Record<string, unknown>; platform?: NodeJS.Platform }) => {
    const own: Record<string, any> = input.own ?? {}, env: NodeJS.ProcessEnv = {};
    claudeDoor({ own, env, door: input.door, servers: input.servers, tokenFile: join(dir, "x", "mcp-door"), spare: false, helperPath: "/h/it's.ts", platform: input.platform ?? "linux" });
    return { own, env };
  };

  it("changes nothing without a door or without a server of the person's", () => {
    expect(wire({ servers: ["crm"] })).toEqual({ own: {}, env: {} });
    expect(wire({ door, servers: [] })).toEqual({ own: {}, env: {} });
  });

  it("guards each server, keeps the other hooks and stops the call when the helper itself fails", () => {
    const { own, env } = wire({ door, servers: ["crm", "a.b"], own: { hooks: { PostToolUse: ["kept"], PreToolUse: ["theirs"] } } });
    // After the call the same helper marks what came back; a resource read has no result of this shape to rewrite.
    expect(own.hooks.PostToolUse).toEqual(["kept", { matcher: "mcp__(?:crm|a\\.b)__.*", hooks: own.hooks.PreToolUse[1].hooks }]);
    expect(own.hooks.PreToolUse).toEqual(["theirs", { matcher: "mcp__(?:crm|a\\.b)__.*|ReadMcpResourceTool", hooks: [{ type: "command",
      command: `'${process.execPath}' '/h/it'\\''s.ts' 'crm' 'a.b' || exit 2`, timeout: 90 }] }]);
    expect(env).toEqual({ DMZ_MCP_DOOR_URL: door.url, DMZ_MCP_DOOR_TOKEN_FILE: join(dir, "x", "mcp-door") });
  });

  it("starts the helper directly on Windows, where the shell line is not one language", () => {
    const { own } = wire({ door, servers: ["crm"], platform: "win32" });
    expect(own.hooks.PreToolUse[0].hooks[0]).toEqual({ type: "command", command: process.execPath, args: ["/h/it's.ts", "crm"], timeout: 90 });
  });
});
