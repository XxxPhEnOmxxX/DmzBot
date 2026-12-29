// Every internal route of the code has a line in server/identity/internal-route-permissions.ts saying what a turn needs to
// call it (ADR 0012), and no route of server mode is open to the `service` trust. A route added without a line fails here and is
// listed; in the server it is refused.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { AGENTS_TOOLS } from "../../server/drivers/agents-tool-groups.ts";
import { INTERNAL_ROUTES, internalLineCovers, internalRuleOf, internalUseOf, ROUTE_USES } from "../../server/identity/internal-route-permissions.ts";
import { ROUTE_PERMISSIONS } from "../../server/identity/route-permissions.ts";
import { serverApiRoutes } from "../../server/testing/api-routes.ts";
import { AGENTS_TOOL_ALIASES } from "../../shared/agents-tool-names.ts";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const ROOT = "/api/internal/";
const SERVER = fileURLToPath(new URL("../../server/", import.meta.url));

/** Routes mounted under a prefix: the code names only the prefix, and answers the rest by what follows it. */
const MOUNTED: Readonly<Record<string, readonly string[]>> = {
  "x/": ["search", "user-posts", "post", "profile"],
  "research/": ["search", "endpoint", "call"],
  "mcp-http/": ["agents", "browser", "computer", "data", "email", "device"],
  "skill-burgers/": ["edit", "undo"],
};

/** Addresses a caller fills in as it runs, as the reader of routes shows them: the routes they reach are named, or mounted, elsewhere. */
const FILLED_IN: Readonly<Record<string, string>> = {
  "assignment-statusx": "a tool's call to assignment-status, with its query",
  modelsx: "a tool's call to models, with its query",
  x: "a tool's call to the route a map of names gives it",
  "x/mcp": "the MCP proxy's call to the server of its kind (server/harness-mcp-request.ts)",
};

/** Named in the code and answered by no handler of the server, with why. None has a line, so each is refused. */
const NO_HANDLER: Readonly<Record<string, string>> = {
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
    expect([...prefixes].sort()).toEqual(Object.keys(MOUNTED).sort());
  });

  it("has a line for every method and route the fences name, but for those no handler answers", () => {
    expect(withMethod.length).toBeGreaterThan(5);
    const ruled = (route: string) => { const [method, path] = route.split(" "); return internalRuleOf(method!, ROOT + path) !== null; };
    expect(withMethod.filter((route) => !ruled(route) && !(route in NO_HANDLER))).toEqual([]);
    expect(Object.keys(NO_HANDLER).filter(ruled)).toEqual([]);
    expect(Object.keys(NO_HANDLER).filter((route) => !withMethod.includes(route) && !named.includes(ROOT + route.split(" ")[1]))).toEqual([]);
  });

  it("matches some route of the code with each of its lines", () => {
    expect(INTERNAL_ROUTES.filter((line) => !known.some((path) => internalLineCovers(line, path))).map((line) => line.path)).toEqual([]);
  });
});

describe("what each internal route is part of", () => {
  const routes = INTERNAL_ROUTES.flatMap((line) => line.methods.map((method) => ({ route: `${method} ${line.path.slice(ROOT.length)}`, use: internalUseOf(method, line) })));

  it("is said for every one: the tools it serves, the server it stands for, or why it asks for none", () => {
    expect(routes.filter(({ use }) => !use).map(({ route }) => route), "say it in ROUTE_USES of server/identity/internal-route-permissions.ts").toEqual([]);
    expect(Object.keys(ROUTE_USES).filter((key) => !routes.some(({ route }) => route === key)), "a line for no route").toEqual([]);
    expect(routes.filter(({ use }) => use && "none" in use && use.none.trim().length < 20).map(({ route }) => route), "say why").toEqual([]);
  });

  it("names only tools that exist, and every tool of a capability is on some route", () => {
    const named = new Set(routes.flatMap(({ use }) => use && "tools" in use ? use.tools : []));
    const real = new Set([...AGENTS_TOOLS, ...Object.keys(AGENTS_TOOL_ALIASES)]);
    expect([...named].filter((tool) => !real.has(tool))).toEqual([]);
    const reached = new Set([...named].flatMap((tool) => AGENTS_TOOL_ALIASES[tool]?.tools ?? [tool]));
    expect(AGENTS_TOOLS.filter((tool) => !reached.has(tool))).toEqual([]);
  });
});

describe("the `service` trust of server mode", () => {
  it("is on no route: being on this machine is no credential", () => {
    const left = ROUTE_PERMISSIONS.filter((entry) => (entry.rule as string) === "service" || "service" in entry);
    expect(left.flatMap((entry) => entry.methods.map((method) => `${method} ${entry.path}`))).toEqual([]);
  });
});
