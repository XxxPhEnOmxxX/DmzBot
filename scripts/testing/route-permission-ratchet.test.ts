// Every route of the code has a line in server/identity/route-permissions.ts (ADR 0010). A route added without a line
// fails here and is listed.
import { describe, expect, it } from "vitest";

import { findRoute, routeMatches } from "../../server/identity/route-gate.ts";
import { ROUTE_PERMISSIONS } from "../../server/identity/route-permissions.ts";
import { NOT_SERVER_ROUTES, serverApiRoutes } from "../../server/testing/api-routes.ts";
import { clientApiPaths } from "../../server/testing/identity-server.ts";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/** Paths the table lists that the scan finds in no `/api` text of the code: the app's well-known address, served outside
 * /api, the pairing page, and X's status, whose "x" the client scan takes for a filled-in id (x-connector.ts serves it). */
const OUTSIDE_API = new Set([
  "/.well-known/dmzbot/environment", "/api/x/status",
  // Served by handlers that build the path from a constant or a prefix, which the text scan cannot read (request-auth.ts's
  // CLIENT_ALLOW used to spell them out, and the scan found them there).
  "/api/draft-block", "/api/email-draft", "/api/presence/here", "/api/team-files/delete", "/api/team-files/folder", "/api/team-files/rename",
  "/api/github/sign-in/*",
  // One handler (data/routes.ts) reads what follows /data from a pattern.
  ...["cancel", "cards/:id", "cards/:id/image", "export", "run", "tables/:id/histogram", "tables/:id/stats"].map((rest) => `/api/bots/:id/data/${rest}`),
  // No route: the command line that polled it is gone (2026-12-14-26, step 5); the line stays so server mode keeps it closed.
  "/api/auth/cli-login/*",
  // No client names them any more (2026-12-14-26, 7-C2a): the lines stay so server mode keeps the routes closed (route-gate and per-person tests).
  "/api/workspace-backup/*", "/api/usb-phones/*", "/api/phones/*",
  // The same, once the retired remote-access policy that listed the sign-in paths left (2026-12-21-07).
  "/api/auth/pairing/*", "/api/auth/email/*", "/api/auth/member-code", "/api/shared-computers/*",
]);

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
