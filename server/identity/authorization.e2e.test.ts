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
});
