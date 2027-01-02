// An AI engine and its account belong to the installation (ADR 0017, item 4): nobody signs in to an engine, or sets one
// up, for themselves. A person's own connections (apps, mail, GitHub) are another matter and stay with connections.own. The code and the
// texts are read by src/engine-accounts.guard.test.ts.
import { describe, expect, it } from "vitest";

import { PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { judgeRoute, type Caller } from "./route-gate.ts";
import { ROUTE_PERMISSIONS } from "./route-permissions.ts";

const person = (permissions: readonly Permission[]): Caller => ({ kind: "person", permissions: new Set(permissions), credential: "browser" });
const EVERYTHING_ELSE = person(PERMISSIONS.filter((permission) => permission !== "providers.manage"));
const PROVIDERS = person(["providers.manage"]);

const ACCOUNT_ROUTES = [
  ["POST", "/api/instances/claude/auth/start"], ["POST", "/api/instances/claude/auth/complete"], ["POST", "/api/instances/claude/auth/cancel"],
  ["POST", "/api/instances/claude/auth/sign-out"], ["GET", "/api/instances/claude/auth/status"],
  ["PUT", "/api/instances/claude/credential"], ["DELETE", "/api/instances/claude/credential"],
  ["POST", "/api/instances/claude/credential/start"], ["POST", "/api/instances/claude/credential/complete"],
  ["PUT", "/api/instances/qwen/declaration"], ["DELETE", "/api/instances/qwen/declaration"],
  ["POST", "/api/instances/claude-accounts"], ["DELETE", "/api/instances/claude"], ["GET", "/api/instances/hidden"],
  // Asked for under any name, a sign-in of a person's own is an engine's like the others.
  ["POST", "/api/instances/claude/own-auth/start"],
] as const;

describe("an engine's account is the installation's", () => {
  it.each(ACCOUNT_ROUTES)("%s %s is for providers.manage only, whatever else a person holds", (method, path) => {
    expect(judgeRoute(method, path, EVERYTHING_ELSE)).toMatchObject({ allow: false, status: 403, permission: "providers.manage" });
    expect(judgeRoute(method, path, PROVIDERS).allow).toBe(true);
  });

  it("has no route to an engine under another permission: a member reads the list and nothing more", () => {
    const others = ROUTE_PERMISSIONS.filter((route) => route.path.startsWith("/api/instances") && route.rule !== "providers.manage");
    expect(others.map((route) => [route.path, route.methods, route.rule])).toEqual([["/api/instances", ["GET"], "base"]]);
  });
});
