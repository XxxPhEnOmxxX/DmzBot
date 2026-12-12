// In server mode nothing under /api answers a stranger but what `server/identity/public-routes.ts` lists (spec
// 2026-12-12, "Duas catracas"). A new route that answers without a session fails here until it is listed with its reason.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PUBLIC_GETS, PUBLIC_IDENTITY_POSTS } from "../../server/identity/public-routes.ts";
import { serverModePairingRoute } from "../../server/identity/server-mode.ts";
import { clientApiPaths, startIdentityServer, type IdentityServer } from "../../server/testing/identity-server.ts";

const INVENTED = ["/api/made-up", "/api/identity/made-up", "/api/identity/sign-in/made-up", "/api/internal/made-up", "/api/health/made-up"];
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
/** Answered to strangers in every mode by `server/index.ts`, and not on the spec's list: the deployment's name and icon,
 * which the sign-in page shows. Nothing in it is secret. Whether the spec's list takes it is still to be decided. */
const BEFORE_THIS_CHANGE = ["GET /api/brand"];

let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer(); }, 60_000);
afterAll(async () => { await server?.stop(); });

describe("routes without a session in server mode", () => {
  it("refuses every path the client names, and any other", async () => {
    const paths = clientApiPaths();
    expect(paths.length).toBeGreaterThan(100);
    const listed = new Set<string>([...PUBLIC_IDENTITY_POSTS.map((path) => `POST ${path}`), ...PUBLIC_GETS.map((path) => `GET ${path}`)]);
    const answered: string[] = [];
    for (const path of [...paths, ...INVENTED]) {
      for (const method of METHODS) {
        if (listed.has(`${method} ${path}`) || BEFORE_THIS_CHANGE.includes(`${method} ${path}`)) continue;
        const status = await server.call(method, path);
        // Server mode has no pairing: those routes are gone, for anyone.
        if (status === 401 || (status === 404 && serverModePairingRoute(path))) continue;
        answered.push(`${method} ${path} -> ${status}`);
      }
    }
    expect(answered).toEqual([]);
  }, 240_000);

  it("has a handler for every entry of the list", async () => {
    for (const path of PUBLIC_GETS) expect([path, await server.call("GET", path)]).toEqual([path, 200]);
    for (const path of PUBLIC_IDENTITY_POSTS) {
      // An empty body is refused by the route itself; a path nobody handles would answer 401 or 404.
      expect([401, 404], path).not.toContain(await server.call("POST", path));
    }
  }, 60_000);
});
