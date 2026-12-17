// Every route of the code has a line in server/identity/route-permissions.ts, and the table gives no one more than the
// scope gate of local mode gives today (ADR 0010, 1 and 2). A route added without a line fails here and is listed.
import { describe, expect, it } from "vitest";

import { findRoute, routeMatches } from "../../server/identity/route-gate.ts";
import { ROUTE_PERMISSIONS } from "../../server/identity/route-permissions.ts";
import { requiredScope, serviceAllowed } from "../../server/request-auth.ts";
import { NOT_SERVER_ROUTES, serverApiRoutes } from "../../server/testing/api-routes.ts";
import { clientApiPaths } from "../../server/testing/identity-server.ts";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const FEATURES = { sharedComputers: true, perBotLocalVm: true };

/** Paths the table lists that the scan finds in no `/api` text of the code: the app's well-known address, served outside
 * /api, the pairing page, and X's status, whose "x" the client scan takes for a filled-in id (x-connector.ts serves it). */
const OUTSIDE_API = new Set(["/.well-known/dmzbot/environment", "/pair/extension", "/api/x/status"]);

const server = serverApiRoutes();
const client = clientApiPaths().filter((path) => !(path in NOT_SERVER_ROUTES));
const known = [...new Set([...server.map((route) => route.path), ...client])].sort();

describe("the route-permission table", () => {
  it("has a line for every path the server and the client name", () => {
    expect(server.length).toBeGreaterThan(300);
    expect(client.length).toBeGreaterThan(100);
    const missing = known.filter((path) => !METHODS.some((method) => findRoute(method, path)));
    expect(missing).toEqual([]);
  });

  it("matches some route of the code with each of its lines", () => {
    const unused = ROUTE_PERMISSIONS.filter((entry) => !OUTSIDE_API.has(entry.path) && !known.some((path) => routeMatches(entry, path)));
    expect(unused.map((entry) => `${entry.methods.join(",")} ${entry.path}`)).toEqual([]);
  });

  // Server mode gives any person these on purpose, which local mode keeps to its admin. Each is checked per person
  // where the comment says.
  const RELEASED = new Set([
    // 2026-12-17-02, a conversation's notes, its own person's alone: server/routes/bot-memory.ts
    "/api/bots/:id/memory/thread/:id",
    // 2026-12-17-08, voice: server/host/voice-access.ts
    "/api/live/call", "/api/live/call/end", "/api/live/relay", "/api/live/session", "/api/tts/transcribe",
    // 2026-12-17-10, a check-back, its conversation's person or the bot's owner: server/routes/check-backs.ts
    "/api/check-backs/:id/cancel",
    // 2026-12-17-10, each person's own room order: server/routes/group-order.ts
    "/api/groups/order",
    // 2026-12-17-10, holding a member takes the right to stop its work: server/routes/room-holds.ts
    "/api/groups/:id/holds",
    // 2026-12-17-10, after a usage limit, a conversation of one's own: server/host/limit-resume-access.ts
    "/api/limit-resets", "/api/limit-resets/continue", "/api/limit-resets/release",
    // 2026-12-16-16, what bots learned about the person who asks: server/routes/me.ts
    "/api/me/learned", "/api/me/learned/:id/remove",
    // 2026-12-17-13, history, undo and tidy-up of a person's own layer and of a room's: server/routes/memory-history.ts
    "/api/bots/:id/memory/mine/journal", "/api/bots/:id/memory/mine/journal/:id/revert", "/api/bots/:id/memory/mine/upkeep", "/api/bots/:id/memory/mine/tidy",
    "/api/groups/:id/memory/:id/journal", "/api/groups/:id/memory/:id/upkeep",
    // 2026-12-17-06, whether bots have X; the plan's count is for who manages providers: server/routes/x-connector.ts
    "/api/x/status",
    // 2026-12-17-17, one's own AI apps into one's own bots; MCP servers still ask: server/routes/setup-import-upload.ts
    "/api/setup-import/preview", "/api/setup-import/apply",
  ]);

  it("never gives a person more than the scope gate does", () => {
    const wrong: string[] = [];
    // The server's own samples only: they take the shape each regex asks of an id, which a client's "x" does not.
    for (const { path } of server) {
      for (const method of METHODS) {
        const entry = findRoute(method, path);
        if (entry?.rule === "base" && !RELEASED.has(entry.path) && requiredScope(method, path, FEATURES, true) !== "client") wrong.push(`${method} ${path} is base, and local mode asks for admin`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("leaves to a stranger, of what SERVICE_ALLOW opens in local mode, only what is public", () => {
    const open = [...new Set(known.flatMap((path) => METHODS.filter((method) => serviceAllowed(method, path) && findRoute(method, path)?.rule === "public")
      .map((method) => `${method} ${findRoute(method, path)!.path}`)))];
    expect(open.sort()).toEqual(["GET /api/brand", "GET /api/health", "GET /api/health/engines", "POST /api/testing/internal-capability"]);
  });

  it("asks for a turn's bearer on every internal route, and on no other", () => {
    for (const path of [...known, "/api/internal/made-up"]) {
      for (const method of METHODS) expect([method, path, findRoute(method, path)?.rule === "turn"]).toEqual([method, path, path.startsWith("/api/internal/")]);
    }
  });

  it("closes every pairing route of local mode", () => {
    for (const path of ["/api/auth/pair", "/api/pair", "/api/auth/pairing", "/api/auth/pairing/x", "/api/auth/email/start", "/api/auth/email/verify", "/api/auth/email/app-verify", "/api/auth/member-code", "/api/auth/cli-login"]) {
      for (const method of METHODS) expect([method, path, findRoute(method, path)?.rule]).toEqual([method, path, "off"]);
    }
  });
});
