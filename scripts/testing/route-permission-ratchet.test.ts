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

/** Paths the table lists that no `/api` text of the code names: the app's well-known address, served outside /api. */
const OUTSIDE_API = new Set(["/.well-known/dmzbot/environment", "/pair/extension"]);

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

  it("never gives a person more than the scope gate does", () => {
    const wrong: string[] = [];
    // The server's own samples only: they take the shape each regex asks of an id, which a client's "x" does not.
    for (const { path } of server) {
      for (const method of METHODS) {
        const entry = findRoute(method, path);
        if (entry?.rule === "base" && requiredScope(method, path, FEATURES, true) !== "client") wrong.push(`${method} ${path} is base, and local mode asks for admin`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("marks `service` on the routes SERVICE_ALLOW names, and only those", () => {
    const wrong: string[] = [];
    for (const path of known) {
      for (const method of METHODS) {
        const entry = findRoute(method, path);
        // A bot's internal routes: local mode's service trust reaches them, server mode asks for the turn's bearer instead.
        if (entry?.rule === "turn") continue;
        const marked = entry !== null && (entry.service === true || entry.rule === "service");
        if (serviceAllowed(method, path) !== marked) wrong.push(`${method} ${path}: SERVICE_ALLOW ${serviceAllowed(method, path)}, table ${marked}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("asks for a turn's bearer on every internal route, and on no other", () => {
    for (const path of [...known, "/api/internal/made-up"]) {
      for (const method of METHODS) expect([method, path, findRoute(method, path)?.rule === "turn"]).toEqual([method, path, path.startsWith("/api/internal/")]);
    }
    expect(ROUTE_PERMISSIONS.filter((entry) => entry.rule === "turn" && entry.service)).toEqual([]);
  });

  it("closes every pairing route of local mode", () => {
    for (const path of ["/api/auth/pair", "/api/pair", "/api/auth/pairing", "/api/auth/pairing/x", "/api/auth/email/start", "/api/auth/email/verify", "/api/auth/email/app-verify", "/api/auth/member-code", "/api/auth/cli-login"]) {
      for (const method of METHODS) expect([method, path, findRoute(method, path)?.rule]).toEqual([method, path, "off"]);
    }
  });
});
