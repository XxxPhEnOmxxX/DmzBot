import { findRoute } from "../identity/route-gate.ts";
import type { RouteRule } from "../identity/route-permissions.ts";

/** What the table of a server in server mode asks of whoever calls `method path`: "base" (any signed-in person), a
 * permission, a list of them, "off"... Tests of who may reach a route say it with this, where they once asked
 * `requiredScope(...)` for "client" or "admin" (2026-12-14-26, 4b.4). An undeclared route is `null`. */
export function routeRule(method: string, path: string): RouteRule | null {
  return findRoute(method, path)?.rule ?? null;
}
