// The judge of ADR 0010: one request, the table in route-permissions.ts, and who is asking. It answers before any handler
// runs. How a path is matched to a line is in route-match.ts.
import { isAdministrative, type Permission } from "../../shared/identity/permissions.ts";
import { internalRuleOf } from "./internal-route-permissions.ts";
import { createRouteTable } from "./route-match.ts";
import { ROUTE_PERMISSIONS, type RouteEntry, type RouteRule } from "./route-permissions.ts";

export type Caller =
  | { kind: "person"; permissions: ReadonlySet<Permission>; credential: "browser" | "token" | "operator";
      /** Whether the person answers for this bot through its group (server/bot-responsibility.ts). */
      manages?(botId: string): boolean }
  /** A live turn of a bot, by its bearer: a credential for the internal routes alone. */
  | { kind: "turn" }
  | { kind: "stranger" };

export type Verdict =
  | { allow: true; entry: RouteEntry }
  | { allow: false; status: 401 | 403 | 404; code?: "server_mode" | "route_undeclared" | "permission"; permission?: Permission };

const TABLE = createRouteTable(ROUTE_PERMISSIONS);

/** Whether a path is one the entry covers (the method aside); the ratchet asks it of each line against the routes of the code. */
export const routeMatches = (entry: RouteEntry, path: string): boolean => TABLE.covers(entry, path);

/** The entry that rules a request, or null when the table does not know it.
 * Security: a handler may decode its path (`/api/skill-burgers/x%2Fruns` is `x/runs` to it), so the table reads an encoded
 * slash as the slash it will become, and a `%2F` cannot make one segment out of what the handler splits in two. */
export function findRoute(method: string, path: string): RouteEntry | null {
  const written = TABLE.find(method, path);
  // The path as written names no route: an encoded slash never makes one out of segments the line does not join.
  if (!written || !/%2f/i.test(path)) return written;
  // Where it does, the line of the path the handler will read (the encoded slash decoded) is the one that counts; a decoded
  // path no line declares leaves the line as written, which the handler answers as the unknown name it is.
  return TABLE.find(method, path.replace(/%2f/gi, "/")) ?? written;
}

const needed = (rule: RouteRule): readonly Permission[] | null =>
  rule === "public" || rule === "account" || rule === "base" || rule === "turn" || rule === "off" ? null : Array.isArray(rule) ? rule : [rule as Permission];

/** Security invariant: the turn's bearer is the only credential of an internal route. A person's session is none, the
 * owner's included, and neither is being on this machine. What the turn may do there is asked once its bot and whoever
 * asked are known (server/host/internal-turn-gate.ts). */
function judgeTurn(method: string, path: string, caller: Caller, entry: RouteEntry): Verdict {
  const line = internalRuleOf(method, path);
  if (line?.turn === "off") return { allow: false, status: 404, code: "server_mode" };
  if (caller.kind !== "turn") return { allow: false, status: 401 };
  return line ? { allow: true, entry } : { allow: false, status: 403, code: "route_undeclared" };
}

export function judgeRoute(method: string, path: string, caller: Caller): Verdict {
  const entry = findRoute(method, path);
  if (!entry) return { allow: false, status: caller.kind === "stranger" ? 401 : 403, code: "route_undeclared" };
  const { rule } = entry;
  if (rule === "off") return { allow: false, status: 404, code: "server_mode" };
  if (rule === "public") return { allow: true, entry };
  if (rule === "turn") return judgeTurn(method, path, caller, entry);
  if (caller.kind === "stranger" || caller.kind === "turn") return { allow: false, status: 401 };
  if (rule === "account") return caller.credential === "browser" ? { allow: true, entry } : { allow: false, status: 403, code: "permission" };
  // Security invariant: an operator credential (dmzbot team apply|export) makes no token and touches no account, session or reauth.
  if (caller.credential === "operator" && (needed(rule)?.includes("tokens.create") || entry.also === "tokens.create")) return { allow: false, status: 403, code: "permission", permission: "tokens.create" };
  const oneBot = entry.managerToo ? /^\/api\/bots\/([\w-]+)/.exec(path)?.[1] : undefined;
  if (rule === "base" || entry.ownerToo || (oneBot !== undefined && caller.manages?.(oneBot) === true)) return { allow: true, entry };
  const wanted = needed(rule)!;
  if (!wanted.some((permission) => caller.permissions.has(permission))) return { allow: false, status: 403, code: "permission", permission: wanted[0] };
  if (entry.also && !caller.permissions.has(entry.also)) return { allow: false, status: 403, code: "permission", permission: entry.also };
  return { allow: true, entry };
}

/** True when the route asks for an administrative permission: what `admin-audit-plan` records when it changes something. */
export function routeIsAdministrative(method: string, path: string): boolean {
  const entry = findRoute(method, path);
  const wanted = entry ? needed(entry.rule) : null;
  return Boolean(wanted?.some((permission) => isAdministrative(permission)));
}
