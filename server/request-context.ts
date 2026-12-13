// Server mode: a GET changes nothing (spec 2026-12-12, M4). The request leaves its method here, and the two places that
// write ask: identity.db and `server/atomic.ts`. Outside server mode nothing enters a request, so nothing is asked.
import { AsyncLocalStorage } from "node:async_hooks";

const requests = new AsyncLocalStorage<{ reads: boolean; route: string }>();

/** What a GET may write, each with why. */
const ALLOWED: ReadonlyArray<{ write: RegExp; why: string }> = [
  { write: /^identity\.db UPDATE sessions SET last_used_at\b/, why: "using a session slides its term" },
  { write: /^identity\.db UPDATE script_tokens SET last_used_at\b/, why: "the list of tokens says when each was last used" },
];

const logged = new Set<string>();

/** A path without what names a person, a file or a thing: only its plain words stay. */
const routeOf = (path: string) => path.split("/").map((part) => (/^[a-z-]{0,30}$/i.test(part) ? part : ":id")).join("/");

/** Says which request the work from here on belongs to. */
export function enterRequest(method: string, path: string): void {
  requests.enterWith({ reads: method === "GET" || method === "HEAD", route: routeOf(path) });
}

/** Called before a write. `what` names the statement or the kind of file, never what goes into it. It throws where
 * `DMZ_GET_WRITES=throw`, as the tests set; elsewhere the write goes on and is logged once. */
export function noteWrite(what: string): void {
  const request = requests.getStore();
  if (!request?.reads || ALLOWED.some((allowed) => allowed.write.test(what))) return;
  const line = `GET wrote: ${request.route} -> ${what}`;
  if (process.env.DMZ_GET_WRITES === "throw") {
    console.error(line);
    throw new Error(line);
  }
  if (logged.has(line)) return;
  logged.add(line);
  console.warn(line);
}
