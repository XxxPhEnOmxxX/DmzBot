// The judge of ADR 0010: one request, the table in route-permissions.ts, and who is asking. It answers before any handler runs.
// The path is compared as it arrives: no decoding, no stripping of a trailing slash, no case folding. A path that is not
// exactly a route of the table is not that route.
import { isAdministrative, type Permission } from "../../shared/identity/permissions.ts";
import { ROUTE_PERMISSIONS, type Method, type RouteEntry, type RouteRule } from "./route-permissions.ts";

export type Caller =
  | { kind: "person"; permissions: ReadonlySet<Permission>; credential: "browser" | "token" }
  | { kind: "service" }
  | { kind: "stranger" };

export type Verdict =
  | { allow: true; entry: RouteEntry }
  | { allow: false; status: 401 | 403 | 404; code?: "server_mode" | "route_undeclared" | "permission"; permission?: Permission };

type Part = { kind: "literal"; value: string } | { kind: "param" };
interface Compiled {
  entry: RouteEntry;
  parts: readonly Part[];
  /** The pattern ends in `/*`: whatever follows, the path itself included. */
  open: boolean;
  /** Where the entry sits among others that match the same path; see `better`. */
  key: number[];
}

const RANK = { end: 4, literal: 3, param: 2, open: 1 } as const;

function compile(entry: RouteEntry): Compiled {
  const segments = entry.path.split("/").slice(1);
  const open = segments.at(-1) === "*";
  if (open) segments.pop();
  if (segments.some((segment) => segment === "" || segment === "*")) throw new Error(`route path ${entry.path}: "*" only ends a path, and no segment is empty`);
  const parts = segments.map<Part>((segment) => (segment.startsWith(":") ? { kind: "param" } : { kind: "literal", value: segment }));
  const key: number[] = parts.map((part) => RANK[part.kind]);
  key.push(open ? RANK.open : RANK.end);
  return { entry, parts, open, key };
}

/** The more specific of two entries that match one path: a literal segment over a name, a name over `/*`, an exact path over a prefix. */
function better(a: Compiled, b: Compiled): boolean {
  for (let i = 0; i < Math.max(a.key.length, b.key.length); i += 1) {
    const x = a.key[i] ?? RANK.end;
    const y = b.key[i] ?? RANK.end;
    if (x !== y) return x > y;
  }
  return false;
}

// Compiled once, when the module loads, and bucketed by the first segments so a request looks at a few entries, not all.
const BUCKETS = new Map<string, Compiled[]>();
for (const entry of ROUTE_PERMISSIONS) {
  const compiled = compile(entry);
  const literals = compiled.parts.slice(0, 2).map((part) => (part.kind === "literal" ? part.value : "*"));
  // A pattern whose second segment is a name or a prefix can sit under any second segment of its first.
  const second = literals[1] === undefined || literals[1] === "*" ? "*" : literals[1];
  const bucket = `${literals[0] ?? "*"}/${second}`;
  const list = BUCKETS.get(bucket) ?? [];
  list.push(compiled);
  BUCKETS.set(bucket, list);
}

const METHODS = new Set<string>(["GET", "POST", "PUT", "PATCH", "DELETE"]);

function matches(compiled: Compiled, segments: readonly string[]): boolean {
  if (segments.length < compiled.parts.length) return false;
  if (!compiled.open && segments.length !== compiled.parts.length) return false;
  for (let i = 0; i < compiled.parts.length; i += 1) {
    const part = compiled.parts[i]!;
    if (part.kind === "literal" && part.value !== segments[i]) return false;
  }
  return true;
}

const COMPILED = new Map<RouteEntry, Compiled>([...BUCKETS.values()].flat().map((compiled) => [compiled.entry, compiled]));

/** Whether a path is one the entry covers (the method aside); the ratchet asks it of each line against the routes of the code. */
export function routeMatches(entry: RouteEntry, path: string): boolean {
  const segments = path.split("/").slice(1);
  return segments.every((segment) => segment !== "" && segment !== "." && segment !== "..") && matches(COMPILED.get(entry)!, segments);
}

/** The entry that rules a request, or null when the table does not know it. */
export function findRoute(method: string, path: string): RouteEntry | null {
  const upper = method.toUpperCase();
  const verb = upper === "HEAD" ? "GET" : upper;
  if (!METHODS.has(verb) || !path.startsWith("/")) return null;
  const segments = path.split("/").slice(1);
  // An empty segment (a trailing or a doubled slash) or a dot segment is no route of ours.
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return null;
  const first = segments[0]!;
  const second = segments[1] ?? "";
  let best: Compiled | null = null;
  for (const bucket of new Set([`${first}/${second}`, `${first}/*`, `*/*`])) {
    for (const compiled of BUCKETS.get(bucket) ?? []) {
      if (!compiled.entry.methods.includes(verb as Method) || !matches(compiled, segments)) continue;
      if (!best || better(compiled, best)) best = compiled;
    }
  }
  return best?.entry ?? null;
}

const needed = (rule: RouteRule): readonly Permission[] | null =>
  rule === "public" || rule === "account" || rule === "base" || rule === "service" || rule === "off" ? null : Array.isArray(rule) ? rule : [rule as Permission];

export function judgeRoute(method: string, path: string, caller: Caller): Verdict {
  const entry = findRoute(method, path);
  if (!entry) return { allow: false, status: caller.kind === "stranger" ? 401 : 403, code: "route_undeclared" };
  const { rule } = entry;
  if (rule === "off") return { allow: false, status: 404, code: "server_mode" };
  if (rule === "public") return { allow: true, entry };
  if (caller.kind === "stranger") return { allow: false, status: 401 };
  if (caller.kind === "service") {
    return entry.service || rule === "service" ? { allow: true, entry } : { allow: false, status: 403, code: "permission" };
  }
  if (rule === "service") return { allow: false, status: 403, code: "permission" };
  if (rule === "account") return caller.credential === "browser" ? { allow: true, entry } : { allow: false, status: 403, code: "permission" };
  if (rule === "base") return { allow: true, entry };
  const wanted = needed(rule)!;
  if (wanted.some((permission) => caller.permissions.has(permission))) return { allow: true, entry };
  return { allow: false, status: 403, code: "permission", permission: wanted[0] };
}

/** True when the route asks for an administrative permission: what `admin-audit-plan` records when it changes something. */
export function routeIsAdministrative(method: string, path: string): boolean {
  const entry = findRoute(method, path);
  const wanted = entry ? needed(entry.rule) : null;
  return Boolean(wanted?.some((permission) => isAdministrative(permission)));
}
