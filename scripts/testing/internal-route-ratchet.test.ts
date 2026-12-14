// Every internal route of the code has a line in server/identity/internal-route-permissions.ts saying what a turn needs to
// call it (ADR 0012), and the `service` trust of server mode only shrinks. A route added without a line fails here and is
// listed; in the server it is refused.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { INTERNAL_ROUTES, internalLineCovers, internalRuleOf } from "../../server/identity/internal-route-permissions.ts";
import { ROUTE_PERMISSIONS } from "../../server/identity/route-permissions.ts";
import { serverApiRoutes } from "../../server/testing/api-routes.ts";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const ROOT = "/api/internal/";
const SERVER = fileURLToPath(new URL("../../server/", import.meta.url));

/** Routes mounted under a prefix: the code names only the prefix, and answers the rest by what follows it. */
const MOUNTED: Readonly<Record<string, readonly string[]>> = {
  "x/": ["search", "user-posts", "post", "profile"],
  "research/": ["search", "endpoint", "call"],
  "meetings/": ["join", "status", "chat", "leave", "notes"],
  "lent/mcp/": ["a-server"],
  "mcp-http/": ["agents", "browser", "computer", "data", "email", "device"],
  "board/": ["add", "list", "update"],
};

/** Addresses a caller fills in as it runs, as the reader of routes shows them: the routes they reach are named, or mounted, elsewhere. */
const FILLED_IN: Readonly<Record<string, string>> = {
  board: "the prefix of the board's routes, named without its slash (server/routes/board-tools.ts)",
  "board/x": "a tool's call to one of the board's routes",
  "assignment-statusx": "a tool's call to assignment-status, with its query",
  modelsx: "a tool's call to models, with its query",
  x: "a tool's call to the route a map of names gives it",
  "x/mcp": "the MCP proxy's call to the server of its kind (server/harness-mcp-request.ts)",
};

/** Named in the code and answered by no handler of the server, with why. None has a line, so each is refused. */
const NO_HANDLER: Readonly<Record<string, string>> = {
  "POST escalate": "only in the fence of outside work (server/host/outside-fence.ts)",
  "GET box-probe": "answered by the self-test of the bot box itself (server/bot-box/box-probe.ts)",
  "POST computer-control": "the route only reads, and answers a POST with 405 (server/index.ts)",
};

/** Text of the server's code, tests and the tables aside. */
const sources = readdirSync(SERVER, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !/^testing[\\/]/.test(file) && !/^identity[\\/](?:internal-)?route-/.test(file))
  .map((file) => readFileSync(join(SERVER, file), "utf8"));

const read = serverApiRoutes().map((route) => route.path).filter((path) => path.startsWith(ROOT));
const named = read.filter((path) => !(path.slice(ROOT.length) in FILLED_IN));
const mounted = Object.entries(MOUNTED).flatMap(([prefix, names]) => names.map((name) => `${ROOT}${prefix}${name}`));
const known = [...new Set([...named, ...mounted])].sort();
/** `METHOD /path` texts of the code: the fences name their routes this way, so the method is checked too. */
const withMethod = [...new Set(sources.flatMap((text) => [...text.matchAll(/["'`]((?:GET|POST|PUT|PATCH|DELETE) )\/api\/internal\/([\w/-]*[\w-])["'`]/g)].map((hit) => hit[1]! + hit[2]!)))].sort();
const lineOf = (path: string) => METHODS.some((method) => internalRuleOf(method, path));

describe("the table of internal routes", () => {
  it("has a line for every internal route the code names", () => {
    expect(named.length).toBeGreaterThan(80);
    const missing = known.filter((path) => !lineOf(path) && !(`GET ${path.slice(ROOT.length)}` in NO_HANDLER));
    expect(missing, "add a line to server/identity/internal-route-permissions.ts").toEqual([]);
  });

  it("sets aside no address the code no longer has", () => {
    expect(Object.keys(FILLED_IN).filter((path) => !read.includes(ROOT + path))).toEqual([]);
  });

  it("lists every prefix routes are mounted under", () => {
    const prefixes = new Set(sources.flatMap((text) => [...text.matchAll(/["'`]\/api\/internal\/([\w/-]+\/)["'`]/g)].map((hit) => hit[1]!)));
    // `connectors/` is how index.ts picks the kind of bearer; its routes are each named in full.
    prefixes.delete("connectors/");
    prefixes.add("board/");
    expect([...prefixes].sort()).toEqual(Object.keys(MOUNTED).sort());
  });

  it("has a line for every method and route the fences name, but for those no handler answers", () => {
    expect(withMethod.length).toBeGreaterThan(50);
    const ruled = (route: string) => { const [method, path] = route.split(" "); return internalRuleOf(method!, ROOT + path) !== null; };
    expect(withMethod.filter((route) => !ruled(route) && !(route in NO_HANDLER))).toEqual([]);
    expect(Object.keys(NO_HANDLER).filter(ruled)).toEqual([]);
    expect(Object.keys(NO_HANDLER).filter((route) => !withMethod.includes(route) && !named.includes(ROOT + route.split(" ")[1]))).toEqual([]);
  });

  it("matches some route of the code with each of its lines", () => {
    expect(INTERNAL_ROUTES.filter((line) => !known.some((path) => internalLineCovers(line, path))).map((line) => line.path)).toEqual([]);
  });
});

describe("the `service` trust of server mode", () => {
  const left = ROUTE_PERMISSIONS.filter((entry) => entry.rule === "service" || entry.service).flatMap((entry) => entry.methods.map((method) => `${method} ${entry.path}`));

  it("is left on these routes alone, which task 4 of 2026-12-13-05 closes", () => {
    expect(left.sort()).toEqual([
      "DELETE /api/bots/:id/queue/:id",
      "GET /api/attachments/:id",
      "GET /api/auth/session",
      "GET /api/bots",
      "GET /api/bots/:id/requests/:id",
      "GET /api/brand",
      "GET /api/health",
      "GET /api/health/engines",
      "GET /api/seats",
      "GET /api/threads/:id/messages",
      "POST /api/bots/:id/messages/guarded",
      "POST /api/bots/:id/requests/:id/interrupt",
      "POST /api/bots/:id/tasks",
      "POST /api/testing/internal-capability",
      "POST /api/threads/:id/respond",
    ]);
  });

  // Expected to fail until task 4: once no line is left, this test fails for passing, and loses its `.fails`.
  it.fails("is on no route", () => {
    expect(left).toEqual([]);
  });
});
