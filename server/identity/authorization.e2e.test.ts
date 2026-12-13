// The gate of server mode on the real server: a person with one permission passes in that permission's area and is told
// which permission is missing everywhere else (ADR 0010, spec 2026-12-13-autorizacao).
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

// One route of each area, picked so that no other permission opens it.
const AREA: ReadonlyArray<readonly [Permission, string, string]> = [
  ["people.manage", "GET", "/api/identity/people"],
  ["security.manage", "GET", "/api/identity/policy"],
  ["audit.view", "GET", "/api/identity/audit"],
  ["providers.manage", "GET", "/api/keys"],
  ["usage.manage", "GET", "/api/usage"],
  ["bots.manage", "GET", "/api/bot-presets"],
  ["server.manage", "GET", "/api/diagnostics"],
  ["routines.create", "POST", "/api/routines"],
  ["rooms.create", "POST", "/api/groups"],
];

let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer(); }, 60_000);
afterAll(async () => { await server?.stop(); });

describe("one permission, one area", () => {
  it("passes in its own area and is refused, by name, in every other", async () => {
    for (const [held] of AREA) {
      const cookie = server.cookieFor([held]);
      for (const [needed, method, path] of AREA) {
        const { status, body } = await server.answer(method, path, cookie);
        if (needed === held) {
          expect([method, path, status < 400 || body.code !== "permission"]).toEqual([method, path, true]);
          expect(body.code, `${held} on ${path}`).not.toBe("route_undeclared");
        } else {
          expect([held, method, path, status, body.code, body.permission]).toEqual([held, method, path, 403, "permission", needed]);
        }
      }
    }
  }, 120_000);

  it("keeps the owner's own pages out of a script token's reach, and answers a stranger 401", async () => {
    expect((await server.answer("GET", "/api/identity/people")).status).toBe(401);
    expect((await server.answer("GET", "/api/made-up", server.ownerCookie())).body.code).toBe("route_undeclared");
  });

  it("refuses a WebSocket upgrade without the permission before the handshake", async () => {
    const cookie = server.cookieFor([]);
    const { status, body } = await server.answer("GET", "/api/desktop-viewer/local/shared/websockify", cookie, { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" });
    expect([status, body.code]).toEqual([403, "permission"]);
  });

  it("keeps what a bot may reach apart from how it looks: bots.manage alone cannot set a folder or Full approval", async () => {
    const cookie = server.cookieFor(["bots.manage"]);
    for (const body of [{ cwd: "/tmp" }, { approvalMode: "full" }, { computer: "local" }, { vpsAlias: "x" }]) {
      const { status, body: answer } = await server.answer("PATCH", "/api/bots/nobody", cookie, {}, body);
      expect([JSON.stringify(body), status, answer.permission]).toEqual([JSON.stringify(body), 403, "bots.trust"]);
    }
    const { status, body } = await server.answer("PATCH", "/api/bots/nobody", cookie, {}, { name: "New name" });
    expect([status, body.permission]).not.toEqual([403, "bots.trust"]);
    const trusted = server.cookieFor(["bots.manage", "bots.trust"]);
    expect((await server.answer("PATCH", "/api/bots/nobody", trusted, {}, { cwd: "/tmp" })).body.permission).not.toBe("bots.trust");
  });

  it("keeps a program apart from an address: connectors.manage adds an MCP by address, not by command", async () => {
    const cookie = server.cookieFor(["connectors.manage"]);
    const byCommand = await server.answer("POST", "/api/mcp/servers", cookie, {}, { name: "tool", command: "node", args: [] });
    expect([byCommand.status, byCommand.body.permission]).toEqual([403, "bots.trust"]);
    const byAddress = await server.answer("POST", "/api/mcp/servers", cookie, {}, { name: "remote", url: "https://mcp.example.test/sse" });
    expect(byAddress.body.permission).not.toBe("bots.trust");
    const keys = server.cookieFor(["providers.manage"]);
    const cli = await server.answer("PATCH", "/api/instances/claude", keys, {}, { cli: "/bin/x" });
    expect([cli.status, cli.body.permission]).toEqual([403, "bots.trust"]);
  });

  it("settings: a change touching two areas is refused whole when one is missing, and a reading shows only the areas held", async () => {
    const usage = server.cookieFor(["usage.manage"]);
    const mixed = await server.answer("PATCH", "/api/config", usage, {}, { language: "en", budgets: {} });
    expect([mixed.status, mixed.body.permission]).toEqual([403, "server.manage"]);
    const own = await server.answer("PATCH", "/api/config", usage, {}, { computerName: "x" });
    expect([own.status, own.body.permission]).toEqual([403, "server.manage"]);
    const read = await server.answer("GET", "/api/config", usage);
    expect(read.status).toBe(200);
    expect(JSON.stringify(read.body)).not.toContain("last4");
    const everything = await server.answer("GET", "/api/config", server.cookieFor(["providers.manage", "connectors.manage", "usage.manage", "server.manage"]));
    expect(everything.status).toBe(200);
  });
});
