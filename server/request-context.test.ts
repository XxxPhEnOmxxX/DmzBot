// What a route log keeps of a path: the words at the positions that name a route, never what identifies a thing.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { enterRequest, noteWrite, routeOf } from "./request-context.ts";
import { serverApiRoutes } from "./testing/api-routes.ts";

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

/** Each family of route that carries a secret, or an id, in its path. `§` is where it goes. */
const FAMILIES: Record<string, string> = {
  "public link": "/p/§/", "public link file": "/p/§/§",
  "inbound webhook": "/hooks/§/§", "bot API": "/hooks/api/bots/§/messages",
  "invite": "/api/identity/invites/§", "password reset": "/api/identity/reset/§",
  "page files": "/api/page-files/§/§", "owner page files": "/api/owner-page-files/§/§", "published page": "/api/published-pages/§/open",
  "local app files": "/api/local-app-files/§/§", "download": "/api/bots/§/browser/download/§", "shared template": "/api/share/§/download",
  "desktop viewer": "/api/desktop-viewer/§/§", "sign-in callback": "/api/mcp/servers/§/sign-in/§", "webhook address": "/api/webhooks/§/address",
};
/** Secrets of every shape, among them words that name routes. */
const SECRETS = ["AbCdEfGhIjKlMnOpQrStUv", "abcdefghij-lmnopqrstuv", "api", "p", "bots", "identity", "download"];

describe("a route log", () => {
  it.each(Object.entries(FAMILIES))("keeps only the route's own words for a %s", (_family, pattern) => {
    vi.stubEnv("DMZ_GET_WRITES", "warn");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    // Position decides: whatever stands where the secret goes, the line is the same.
    const lines = new Set(SECRETS.map((secret) => routeOf(pattern.replaceAll("§", secret))));
    expect(lines.size).toBe(1);
    enterRequest("GET", pattern.replaceAll("§", SECRETS[0]!));
    noteWrite("a file");
    expect(JSON.stringify(warned.mock.calls)).not.toContain(SECRETS[0]);
  });

  it("keeps the area of the API and nothing of an address nobody knows", () => {
    expect(routeOf("/api/bots/abc/messages")).toBe("/api/bots/:id/:id");
    expect(routeOf("/p/abc/")).toBe("/p/:id/");
    expect(routeOf("/api/AbCdEf")).toBe("/api/:id");
    expect(routeOf("/AbCdEf/bots")).toBe("/:id/:id");
  });

  it("knows the area of every route the server has, and none of them takes a parameter there", () => {
    for (const { path } of serverApiRoutes()) {
      const area = path.split("/")[2]!;
      expect(routeOf(path).split("/")[2], `${path}: add its area to AREAS`).toBe(area);
    }
  });

  it("is what every log line about a request's path goes through", () => {
    for (const line of readFileSync(new URL("./index.ts", import.meta.url), "utf8").split("\n")) {
      for (const [logged] of line.matchAll(/console\.\w+\([^;]*\$\{(?:path|url\.pathname|req\.url)\}/g)) expect(logged).toBe("");
    }
  });
});
