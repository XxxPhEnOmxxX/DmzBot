import { describe, expect, it } from "vitest";

import { buildMcpServers } from "./pi-mcp-servers.ts";

describe("Pi's mounts of the person's own servers behind the door (2026-12-13-13, F4c2)", () => {
  const custom = { crm: { command: "crm-server", args: [], env: {} }, web: { type: "http" as const, url: "https://web.example/mcp", headers: {} } };
  const mounted = (door?: { url: string; token: string }) =>
    buildMcpServers({ threadId: "t", text: "hi", integrations: { custom, ...(door ? { mcpDoor: door } : {}) } }) as Record<string, { args: string[]; env: Record<string, string> }>;

  it("puts each behind a process of ours that holds the door", () => {
    const servers = mounted({ url: "http://127.0.0.1:1", token: "bearer" });
    expect(servers.crm!.args[0]).toMatch(/mcp-gate\.[tj]s$/);
    expect(servers.web!.args.some((arg) => /mcp-remote-proxy\.[tj]s$/.test(arg))).toBe(true);
    for (const name of ["crm", "web"]) expect(servers[name]!.env).toMatchObject({ DMZ_MCP_TOKEN_DOOR: "bearer", DMZ_MCP_DOOR_SERVER: name });
  });

  it("mounts them as before without a door", () => {
    expect(JSON.stringify(mounted())).not.toContain("DOOR");
  });
});
