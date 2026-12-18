// How a table of routes is read (route-permissions.ts, internal-route-permissions.ts): which line rules a method and path.
// The path is compared as it arrives: no decoding, no case folding, and a trailing slash only where a line declares it
// (`/api/published-pages/:id/`). A path that is not exactly a route of the table is not that route.
export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

type Part = { kind: "literal"; value: string } | { kind: "param" };
interface Compiled<T> {
  entry: T;
  parts: readonly Part[];
  /** The pattern ends in `/*`: whatever follows, the path itself included. */
  open: boolean;
  /** The pattern ends in a slash (`/:id/`): only a path that ends in one is this route. */
  slash: boolean;
  /** Where the entry sits among others that match the same path; see `better`. */
  key: number[];
}

const RANK = { end: 4, literal: 3, param: 2, open: 1 } as const;
const METHODS = new Set<string>(["GET", "POST", "PUT", "PATCH", "DELETE"]);

function compile<T extends { path: string }>(entry: T): Compiled<T> {
  const segments = entry.path.split("/").slice(1);
  const slash = !entry.path.endsWith("/*") && segments.length > 1 && segments.at(-1) === "";
  if (slash) segments.pop();
  const open = segments.at(-1) === "*";
  if (open) segments.pop();
  if (segments.some((segment) => segment === "" || segment === "*")) throw new Error(`route path ${entry.path}: "*" only ends a path, and no segment is empty`);
  const parts = segments.map<Part>((segment) => (segment.startsWith(":") ? { kind: "param" } : { kind: "literal", value: segment }));
  const key: number[] = parts.map((part) => RANK[part.kind]);
  key.push(open ? RANK.open : RANK.end);
  return { entry, parts, open, slash, key };
}

/** The more specific of two entries that match one path: a literal segment over a name, a name over `/*`, an exact path over a prefix. */
function better(a: Compiled<unknown>, b: Compiled<unknown>): boolean {
  for (let i = 0; i < Math.max(a.key.length, b.key.length); i += 1) {
    const x = a.key[i] ?? RANK.end;
    const y = b.key[i] ?? RANK.end;
    if (x !== y) return x > y;
  }
  return false;
}

function matches(compiled: Compiled<unknown>, segments: readonly string[], slash: boolean): boolean {
  if (compiled.slash !== slash) return false;
  if (segments.length < compiled.parts.length) return false;
  if (!compiled.open && segments.length !== compiled.parts.length) return false;
  for (let i = 0; i < compiled.parts.length; i += 1) {
    const part = compiled.parts[i]!;
    if (part.kind === "literal" && part.value !== segments[i]) return false;
  }
  return true;
}

/** A path's segments, and whether it ends in one slash, or null: an empty segment (a doubled slash) or a dot segment is no
 * route of ours, and a lone trailing slash is only kept for a line that declares it. */
function segmentsOf(path: string): { segments: string[]; slash: boolean } | null {
  if (!path.startsWith("/")) return null;
  const segments = path.split("/").slice(1);
  const slash = segments.length > 1 && segments.at(-1) === "";
  if (slash) segments.pop();
  return segments.some((segment) => segment === "" || segment === "." || segment === "..") ? null : { segments, slash };
}

/** A table compiled once, and bucketed by the first segments so a request looks at a few entries, not all. */
export function createRouteTable<T extends { methods: readonly Method[]; path: string }>(entries: readonly T[]) {
  const buckets = new Map<string, Compiled<T>[]>();
  const byEntry = new Map<T, Compiled<T>>();
  for (const entry of entries) {
    const compiled = compile(entry);
    const literals = compiled.parts.slice(0, 2).map((part) => (part.kind === "literal" ? part.value : "*"));
    // A pattern whose second segment is a name or a prefix can sit under any second segment of its first.
    const second = literals[1] === undefined || literals[1] === "*" ? "*" : literals[1];
    const bucket = `${literals[0] ?? "*"}/${second}`;
    const list = buckets.get(bucket) ?? [];
    list.push(compiled);
    buckets.set(bucket, list);
    byEntry.set(entry, compiled);
  }
  return {
    /** Whether a path is one the entry covers (the method aside). */
    covers(entry: T, path: string): boolean {
      const read = segmentsOf(path);
      return read !== null && matches(byEntry.get(entry)!, read.segments, read.slash);
    },
    /** The entry that rules a request, or null when the table does not know it. HEAD reads as GET. */
    find(method: string, path: string): T | null {
      const upper = method.toUpperCase();
      const verb = upper === "HEAD" ? "GET" : upper;
      const read = METHODS.has(verb) ? segmentsOf(path) : null;
      if (!read) return null;
      const { segments, slash } = read;
      const first = segments[0]!;
      const second = segments[1] ?? "";
      let best: Compiled<T> | null = null;
      for (const bucket of new Set([`${first}/${second}`, `${first}/*`, `*/*`])) {
        for (const compiled of buckets.get(bucket) ?? []) {
          if (!compiled.entry.methods.includes(verb as Method) || !matches(compiled, segments, slash)) continue;
          if (!best || better(compiled, best)) best = compiled;
        }
      }
      return best?.entry ?? null;
    },
  };
}
