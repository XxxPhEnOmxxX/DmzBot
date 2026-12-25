import { describe, expect, it } from "vitest";

import { PERMISSIONS, TOKEN_PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { judgeRoute, findRoute, routeIsAdministrative, type Caller } from "./route-gate.ts";
import { ROUTE_PERMISSIONS } from "./route-permissions.ts";

const person = (permissions: readonly Permission[], credential: "browser" | "token" | "operator" = "browser"): Caller => ({ kind: "person", permissions: new Set(permissions), credential });
const OWNER = person(PERMISSIONS);
const MEMBER = person(["bots.create", "rooms.create", "routines.create", "connections.own", "tokens.create"]);
const AUDITOR = person(["audit.view"]);
const NOBODY = person([]);
const STRANGER: Caller = { kind: "stranger" };
const TURN: Caller = { kind: "turn" };

const status = (method: string, path: string, caller: Caller) => {
  const verdict = judgeRoute(method, path, caller);
  return verdict.allow ? "allow" : verdict.status;
};

describe("each rule against each caller", () => {
  it("lets anyone through `public`, and only a signed-in person through `base`", () => {
    for (const caller of [OWNER, NOBODY, STRANGER, TURN]) expect(status("POST", "/api/identity/sign-in", caller)).toBe("allow");
    expect(status("GET", "/api/bots", MEMBER)).toBe("allow");
    expect(status("GET", "/api/bots", NOBODY)).toBe("allow");
    expect(status("GET", "/api/threads/x/messages", STRANGER)).toBe(401);
  });

  it("never lets an operator credential through account, token creation or the table's browser-only lines", () => {
    const operator = person(PERMISSIONS, "operator");
    expect(status("GET", "/api/identity/me", operator)).toBe(403);
    expect(status("POST", "/api/identity/me/tokens", operator)).toBe(403);
    expect(status("POST", "/api/identity/reauth/password", operator)).toBe(403);
    expect(status("POST", "/api/auth/logout", operator)).toBe(403);
    expect(status("POST", "/api/bots", operator)).toBe("allow");
    expect(status("GET", "/api/bots", person([], "operator"))).toBe("allow");
  });

  it("keeps `account` to a browser or the app, never a script token", () => {
    expect(status("GET", "/api/identity/me", MEMBER)).toBe("allow");
    expect(status("GET", "/api/identity/me", person(["bots.create"], "token"))).toBe(403);
    expect(status("GET", "/api/identity/me", STRANGER)).toBe(401);
    expect(status("POST", "/api/auth/logout", person([], "token"))).toBe(403);
  });

  it("asks for the permission of the area, and says which", () => {
    expect(status("GET", "/api/identity/audit", AUDITOR)).toBe("allow");
    expect(judgeRoute("GET", "/api/identity/people", AUDITOR)).toMatchObject({ allow: false, status: 403, code: "permission", permission: "people.manage" });
    expect(status("GET", "/api/identity/people", MEMBER)).toBe(403);
    expect(status("GET", "/api/identity/people", OWNER)).toBe("allow");
    expect(status("PUT", "/api/instances/x/icon", person(["connectors.manage"]))).toBe(403);
    expect(status("PUT", "/api/instances/x/icon", person(["providers.manage"]))).toBe("allow");
    for (const [method, path] of [["PUT", "/api/instances/x/declaration"], ["DELETE", "/api/instances/x/declaration"], ["PUT", "/api/instances/x/credential"], ["DELETE", "/api/instances/x/credential"]] as const) {
      expect(status(method, path, person(["connectors.manage"])), `${method} ${path}`).toBe(403);
      expect(status(method, path, person(["providers.manage"])), `${method} ${path}`).toBe("allow");
    }
  });

  it("asks for connectors.manage to see or change how a server's tools count", () => {
    for (const [method, path] of [["POST", "/api/mcp/servers/notes/tools"], ["PUT", "/api/mcp/servers/notes/tool-classes"]] as const) {
      expect(status(method, path, MEMBER), `${method} ${path}`).toBe(403);
      expect(status(method, path, person(["connectors.manage"])), `${method} ${path}`).toBe("allow");
    }
  });

  it("takes any one of a list, and holds the others to the stricter permission", () => {
    expect(status("GET", "/api/identity/profiles", person(["people.manage"]))).toBe("allow");
    expect(status("GET", "/api/identity/profiles", person(["profiles.manage"]))).toBe("allow");
    expect(status("POST", "/api/identity/profiles", person(["people.manage"]))).toBe(403);
    expect(status("POST", "/api/identity/profiles", person(["profiles.manage"]))).toBe("allow");
    expect(status("PUT", "/api/config", person(["usage.manage"]))).toBe("allow");
    expect(status("PUT", "/api/config", person(["people.manage"]))).toBe(403);
  });

  it("lets a script token do what it carries, and a person without a profile do only what is `base`", () => {
    expect(status("POST", "/api/groups", person(["rooms.create"], "token"))).toBe("allow");
    expect(status("POST", "/api/groups", person([], "token"))).toBe(403);
    expect(status("POST", "/api/identity/me/tokens", person(["bots.create"], "token"))).toBe(403);
    expect(status("POST", "/api/identity/me/tokens", MEMBER)).toBe("allow");
    expect(status("GET", "/api/bots", person([], "token"))).toBe("allow");
  });

  it("counts the engines for anyone, and the seats for a person who may see usage", () => {
    for (const caller of [OWNER, NOBODY, STRANGER, TURN]) expect(status("GET", "/api/health/engines", caller)).toBe("allow");
    expect(status("GET", "/api/seats", person(["usage.manage"]))).toBe("allow");
    expect(judgeRoute("GET", "/api/seats", AUDITOR)).toMatchObject({ allow: false, status: 403, permission: "usage.manage" });
    expect(status("GET", "/api/seats", person(TOKEN_PERMISSIONS, "token"))).toBe(403);
    for (const caller of [STRANGER, TURN]) expect(status("GET", "/api/seats", caller)).toBe(401);
  });

  it("judges the retired routes of the Cloud's Slack worker as any other unknown path, no longer as server_mode", () => {
    for (const [method, path] of [["POST", "/api/bots/x/messages/guarded"], ["GET", "/api/bots/x/requests/y"], ["POST", "/api/bots/x/requests/y/interrupt"]] as const) {
      for (const caller of [OWNER, MEMBER, STRANGER, TURN]) expect(judgeRoute(method, path, caller), path).toEqual(judgeRoute(method, "/api/bots/x/made-up", caller));
    }
  });

  it("opens the test builds' route to its own key, with the reason written down", () => {
    expect(findRoute("POST", "/api/testing/internal-capability")).toMatchObject({ rule: "public", why: expect.stringContaining("404") });
    expect(findRoute("GET", "/api/testing/internal-capability")?.rule).toBe("off");
    expect(findRoute("POST", "/api/testing/org-library")?.rule).toBe("off");
  });

  it("opens `turn` to a turn's bearer alone: never a person, nor this machine's own trust", () => {
    expect(status("POST", "/api/internal/threads", TURN)).toBe("allow");
    for (const caller of [OWNER, NOBODY, person(PERMISSIONS, "token"), STRANGER]) {
      expect(judgeRoute("POST", "/api/internal/threads", caller)).toEqual({ allow: false, status: 401 });
    }
  });

  it("refuses an internal route without a line to a turn too, and one that is off to everyone", () => {
    expect(judgeRoute("POST", "/api/internal/made-up", TURN)).toEqual({ allow: false, status: 403, code: "route_undeclared" });
    expect(judgeRoute("DELETE", "/api/internal/threads", TURN)).toEqual({ allow: false, status: 403, code: "route_undeclared" });
    expect(judgeRoute("POST", "/api/internal/made-up", OWNER)).toEqual({ allow: false, status: 401 });
  });

  it("gives a turn's bearer nothing outside the internal routes but what is public", () => {
    expect(status("GET", "/api/health", TURN)).toBe("allow");
    for (const path of ["/api/bots", "/api/seats", "/api/identity/me", "/api/identity/people"]) expect([path, status("GET", path, TURN)]).toEqual([path, 401]);
  });

  it("answers 404 to everyone on an `off` route, with the reason", () => {
    for (const caller of [OWNER, MEMBER, STRANGER, TURN]) {
      expect(judgeRoute("POST", "/api/auth/pair", caller)).toEqual({ allow: false, status: 404, code: "server_mode" });
      expect(status("GET", "/api/cloud/plan", caller)).toBe(404);
    }
  });
});

describe("access to a bot", () => {
  it("is given only by who manages bots", () => {
    expect(judgeRoute("PUT", "/api/bots/x/access", MEMBER)).toMatchObject({ allow: false, status: 403, permission: "bots.manage" });
    expect(status("PUT", "/api/bots/x/access", person(["bots.manage"]))).toBe("allow");
  });

  it("goes to another owner, one bot or many at once, only by who manages bots", () => {
    for (const who of [NOBODY, MEMBER]) expect(judgeRoute("PUT", "/api/bots/x/reports-to", who)).toMatchObject({ allow: false, status: 403, permission: "bots.manage" });
    expect(status("PUT", "/api/bots/x/reports-to", person(["bots.manage"]))).toBe("allow");
    expect(judgeRoute("PUT", "/api/team/reports-to", person(["server.manage"]))).toMatchObject({ allow: false, status: 403, permission: "bots.manage" });
    expect(status("PUT", "/api/team/reports-to", person(["bots.manage"]))).toBe("allow");
  });
});

describe("a bot's Data tab", () => {
  it("asks for no permission: the route itself opens only a conversation the person can see", () => {
    const routes = [["GET", ""], ["POST", "/page"], ["POST", "/run"], ["POST", "/cancel"], ["PATCH", "/cards/c_1"], ["DELETE", "/cards/c_1"], ["GET", "/cards/c_1/image"], ["GET", "/tables/a%20b/stats"], ["GET", "/tables/orders/histogram"], ["POST", "/export"]] as const;
    for (const [method, rest] of routes) {
      expect([method, rest, status(method, `/api/bots/x/data${rest}`, NOBODY), status(method, `/api/bots/x/data${rest}`, STRANGER)]).toEqual([method, rest, "allow", 401]);
    }
    expect(status("POST", "/api/bots/x/data/anything-else", NOBODY)).toBe(403);
  });
});

describe("what the table does not know", () => {
  it("refuses a route without a line, the owner's request included", () => {
    expect(judgeRoute("GET", "/api/made-up", OWNER)).toEqual({ allow: false, status: 403, code: "route_undeclared" });
    expect(judgeRoute("GET", "/api/made-up", STRANGER)).toEqual({ allow: false, status: 401, code: "route_undeclared" });
    expect(status("GET", "/api/identity/made-up", OWNER)).toBe(403);
  });

  it("refuses a method the line does not list, and reads HEAD as GET", () => {
    expect(status("DELETE", "/api/identity/sign-in", OWNER)).toBe(403);
    expect(status("TRACE", "/api/bots", OWNER)).toBe(403);
    expect(findRoute("HEAD", "/api/bots")).toBe(findRoute("GET", "/api/bots"));
    expect(findRoute("HEAD", "/api/auth/stream-ticket")).toBeNull();
  });

  it("never gives a path the rule of another one", () => {
    for (const path of ["/api/bots/", "/api//bots", "/api/bots%2Fx", "/API/bots", "/api/bots/x/", "/api/bots//x", "/api/bots/./x", "/api/bots/../audit", "/api", "/", ""]) {
      expect([path, findRoute("GET", path)]).toEqual([path, null]);
    }
    // Normalized, as the server reads a URL, the dots are gone and the audit rule is the audit's.
    const normalized = new URL("https://x.test/api/identity/people/../audit").pathname;
    expect(findRoute("GET", normalized)?.rule).toBe("audit.view");
  });

  it("takes a trailing slash only where the line declares it: the stable link of an owner-only page", () => {
    expect(findRoute("GET", "/api/published-pages/abc123/")?.rule).toBe("publish.create");
    expect(findRoute("HEAD", "/api/published-pages/abc123/")?.rule).toBe("publish.create");
    expect(findRoute("POST", "/api/published-pages/abc123/open")?.rule).toBe("publish.create");
    for (const path of ["/api/published-pages/abc123//", "/api/published-pages//", "/api/published-pages/abc123/./", "/api/bots/x/", "/api/bots/"]) {
      expect([path, findRoute("GET", path)?.rule === "publish.create" ? "publish.create" : null]).toEqual([path, null]);
    }
  });

  it("lets the most specific line win", () => {
    expect(findRoute("POST", "/api/identity/invites/accept")?.rule).toBe("public");
    expect(findRoute("POST", "/api/identity/invites/x/resend")?.rule).toBe("people.manage");
    expect(findRoute("GET", "/api/bots/x/browser/live")?.rule).toBe("base");
    expect(findRoute("GET", "/api/bots/x/memory")?.rule).toBe("bots.manage");
    expect(findRoute("GET", "/api/bots/x/computer")?.rule).toBe("bots.trust");
    expect(findRoute("POST", "/api/bots")?.rule).toBe("bots.create");
    expect(findRoute("GET", "/api/bots")?.rule).toBe("base");
    expect(findRoute("GET", "/api/bots/x/bot-api")?.rule).toBe("base");
    expect(findRoute("POST", "/api/bots/x/bot-api")?.rule).toBe("webhooks.create");
  });
});

describe("the backup of the whole server", () => {
  it.each([["GET", "status"], ["POST", "export"], ["POST", "export-jobs"], ["GET", "export-jobs/x"], ["GET", "download/x"], ["POST", "upload"], ["POST", "preview"], ["POST", "restore"], ["POST", "client-state"]])("is off: %s %s", (method, path) => {
    expect(findRoute(method, `/api/workspace-backup/${path}`)?.rule).toBe("off");
  });
});

describe("the table", () => {
  it("never repeats a method and path", () => {
    const seen = new Set<string>();
    for (const entry of ROUTE_PERMISSIONS) {
      for (const method of entry.methods) {
        const key = `${method} ${entry.path}`;
        expect(seen.has(key), key).toBe(false);
        seen.add(key);
      }
    }
  });

  it("explains every line that gives a member less than before, and names a real permission everywhere", () => {
    for (const entry of ROUTE_PERMISSIONS) {
      const rules = Array.isArray(entry.rule) ? entry.rule : [entry.rule];
      for (const rule of rules) {
        if (!["public", "account", "base", "turn", "off"].includes(rule as string)) expect(PERMISSIONS as readonly string[], entry.path).toContain(rule);
      }
    }
    for (const entry of ROUTE_PERMISSIONS.filter((one) => one.rule === "off")) expect(entry.why, entry.path).toBeTruthy();
  });

  it("calls a route administrative when its permission is", () => {
    expect(routeIsAdministrative("POST", "/api/identity/profiles")).toBe(true);
    expect(routeIsAdministrative("PUT", "/api/config")).toBe(true);
    expect(routeIsAdministrative("POST", "/api/bots")).toBe(false);
    expect(routeIsAdministrative("POST", "/api/groups")).toBe(false);
    expect(routeIsAdministrative("GET", "/api/bots")).toBe(false);
    expect(routeIsAdministrative("GET", "/api/made-up")).toBe(false);
  });
});

describe("a line that asks for a second permission too (`also`)", () => {
  const MANAGER = person(["connections.own", "bots.manage"]);
  it.each([
    ["POST", "/api/instances/claude/own-auth/start"], ["GET", "/api/instances/claude/own-auth/status"],
  ])("keeps %s %s to whoever holds both, as before connections.own counted for a member", (method, path) => {
    expect(status(method, path, MEMBER)).toBe(403);
    expect(status(method, path, person(["bots.manage"]))).toBe(403);
    expect(status(method, path, MANAGER)).toBe("allow");
    expect(judgeRoute(method, path, MEMBER)).toMatchObject({ code: "permission", permission: "bots.manage" });
  });

  it("asks nothing more of a member's own connections, their GitHub among them", () => {
    expect(status("GET", "/api/github/sign-in", MEMBER)).toBe("allow");
    expect(status("POST", "/api/github/sign-in/token", MEMBER)).toBe("allow");
    expect(status("GET", "/api/github/sign-in", person(["bots.manage"]))).toBe(403);
    expect(status("GET", "/api/team/my-connections", MEMBER)).toBe("allow");
    expect(status("PUT", "/api/team/my-connections/bots/x", MEMBER)).toBe("allow");
  });
});

describe("the agents' internet access (2026-12-14-28)", () => {
  it.each([["GET", "/api/agent-network"], ["PUT", "/api/agent-network"], ["GET", "/api/agent-network/destinations"]])("asks agents.network: %s %s", (method, path) => {
    expect(findRoute(method, path)?.rule).toBe("agents.network");
  });

  it.each([["GET", "/api/network-connectors"], ["POST", "/api/network-connectors"], ["POST", "/api/network-connectors/enrol"], ["GET", "/api/network-connectors/nc_abcdefghijkl/link"], ["DELETE", "/api/network-connectors/nc_abcdefghijkl"]])("keeps the inherited network connectors off: %s %s", (method, path) => {
    expect(findRoute(method, path)?.rule).toBe("off");
  });
});

describe("an unlisted route of one bot", () => {
  const member = (manages?: (botId: string) => boolean) => ({ kind: "person", permissions: new Set<never>(), credential: "browser", ...(manages ? { manages } : {}) }) as const;

  it("passes whoever answers for that bot and nobody else", () => {
    const of = (botId: string) => botId === "mine";
    expect(judgeRoute("GET", "/api/bots/mine/something-new", member(of))).toMatchObject({ allow: true });
    for (const caller of [member(of), member()]) expect(judgeRoute("GET", "/api/bots/other/something-new", caller)).toMatchObject({ allow: false, status: 403 });
    for (const path of ["/api/bots/mine/access", "/api/bots/mine/reports-to"]) expect(judgeRoute("PUT", path, member(of))).toMatchObject({ allow: false, status: 403 });
    expect(judgeRoute("POST", "/api/bot-presets/x", member(of))).toMatchObject({ allow: false, status: 403 });
  });
});
