// Server mode: a GET changes nothing (spec 2026-12-12, M4). The request leaves its method here, and the two places that
// write ask: identity.db and `server/atomic.ts`. Outside server mode nothing enters a request, so nothing is asked.
import { AsyncLocalStorage } from "node:async_hooks";

const requests = new AsyncLocalStorage<{ reads: boolean; route: string; purpose?: WritePurpose; narrowed?: string }>();

/** What a GET may write, each with why. */
const ALLOWED: ReadonlyArray<{ write: RegExp; why: string }> = [
  { write: /^identity\.db UPDATE sessions SET last_used_at\b/, why: "using a session slides its term" },
  { write: /^identity\.db UPDATE script_tokens SET last_used_at\b/, why: "the list of tokens says when each was last used" },
];

/** A closed set of named purposes. Only the code that owns one activates it, around the one call that writes. */
export type WritePurpose = "own-dmzbot" | "engine-status";

/** What a GET may write inside a purpose, each with why. The identity.db stays refused there. */
const PURPOSES: Readonly<Record<WritePurpose, ReadonlyArray<{ write: RegExp; why: string }>>> = {
  "own-dmzbot": [
    { write: /^a file$/, why: "a person's first request makes their own DmzBot (spec 2026-12-13-04, decision 7): once, idempotent, and from nothing the request carries" },
  ],
  "engine-status": [
    { write: /^a file$/, why: "what an engine answered when it was last read, for the next start: about the engines, and from nothing the request carries" },
  ],
};

/** Runs `work` with the purpose active, and only for its duration. */
export function withWritePurpose<T>(purpose: WritePurpose, work: () => T): T {
  const request = requests.getStore();
  if (!request) return work();
  const before = request.purpose;
  request.purpose = purpose;
  try { return work(); } finally { if (before === undefined) delete request.purpose; else request.purpose = before; }
}

/** The server's own upkeep that a request may set off, each with why it is no part of that request. A closed set: what a
 * request asks for never goes here, and what it may write is named above. */
const UPKEEP = {
  "automation-check": "what every automation may still do, from the people and the bots as they are now, and from nothing the request carries",
} as const;

/** Runs the server's own upkeep outside the request that set it off, so a GET is not what writes it. Security invariant: it
 * runs with what people really hold, so it is never given anything the request or its turn asked for. */
export function asUpkeep<T>(_upkeep: keyof typeof UPKEEP, work: () => T): T {
  return requests.exit(work);
}

const logged = new Set<string>();

/** The areas of the API: the word after `/api/`. Every route's is here (request-context.test.ts). */
const AREAS = new Set(`
  admin-activity admin-activity.csv agent-addresses agent-links agent-network announcements app-triggers
  attachment-storage attachments auth automations boat bot-defaults bot-models bot-presets bots box brand browser-engine
  browser-sites bursts caches calendar-calls capability-profiles check-backs cli-candidates cli-test cloud
  computers config connectors decider decisions decisions.csv demands desktop-viewer diagnostics email event-channels
  events external-agents files general-context groups health helpers identity images inbox instances internal keys limit-resets live
  local-app-files local-apps logins mcp me media messengers needs-you network-connectors new-bot notifications opencode org
  org-library owner-page-files page-files pair paused plan-usage postiz presence profile public-links
  published-apps published-pages resource-grants routine-runs routines search seats server
  settings setup-import share side-question skill-burger-draft skill-burger-summary
  skill-burgers skills-library stop-line studio suggested-reply team team-computers team-files team-library team-map
  team-memory teams testing theme-assets themes threads time-zone today tts turns updates usage usage.csv vault
  videos web-panels webhooks window-prefs workspace
`.trim().split(/\s+/));
const ROOTS = new Set(["api", "p", "hooks"]);

/** A path as a log may write it. Security: a word stays by where it is, never by how it looks: the root, and after
 * `/api/` the area. Everything further in may identify a thing or be a secret, and is written `:id`. */
export const routeOf = (path: string) => path.split("/").map((part, at, all) =>
  (!part || (at === 1 && ROOTS.has(part)) || (at === 2 && all[1] === "api" && AREAS.has(part)) ? part : ":id")).join("/");

/** Says which request the work from here on belongs to. */
export function enterRequest(method: string, path: string): void {
  requests.enterWith({ reads: method === "GET" || method === "HEAD", route: routeOf(path) });
}

/** From here to the end of this request, `person` holds nothing administrative but the trust in their bot: a turn asked
 * for through a messenger is making it (spec 2026-12-27-84, D4). `until` is given what ends it. Security invariant: it
 * throws where there is no request, since going on would leave them with everything. */
export function narrowRequest(person: string, until: (end: () => void) => void): void {
  const request = requests.getStore();
  if (!request) throw new Error("no request to narrow");
  request.narrowed = person;
  until(() => { delete request.narrowed; });
}

/** The same outside a request, for as long as `work` takes: what it leaves running has them whole again. */
export function asNarrowed<T>(person: string, work: () => T): T {
  const context: { reads: boolean; route: string; narrowed?: string } = { reads: false, route: "messenger", narrowed: person };
  const end = () => { delete context.narrowed; };
  let result: T;
  try { result = requests.run(context, work); }
  catch (error) { end(); throw error; }
  if (!(result instanceof Promise)) { end(); return result; }
  return result.finally(end) as T;
}

/** Runs the server's own upkeep that a narrowed request set off (what a person's automations may do from now on), with
 * what people really hold. Never for what the turn itself asked for. */
export function withWholeAuthority<T>(work: () => T): T {
  const request = requests.getStore();
  return request?.narrowed === undefined ? work() : requests.run({ ...request, narrowed: undefined }, work);
}

export const narrowedHere = (person: string): boolean => requests.getStore()?.narrowed === person;

/** Called before a write. `what` names the statement or the kind of file, never what goes into it. It throws where
 * `DMZ_GET_WRITES=throw`, as the tests set; elsewhere the write goes on and is logged once. */
export function noteWrite(what: string): void {
  const request = requests.getStore();
  if (!request?.reads || ALLOWED.some((allowed) => allowed.write.test(what))) return;
  if (request.purpose && PURPOSES[request.purpose].some((allowed) => allowed.write.test(what))) return;
  const line = `GET wrote: ${request.route} -> ${what}`;
  if (process.env.DMZ_GET_WRITES === "throw") {
    console.error(line);
    throw new Error(line);
  }
  if (logged.has(line)) return;
  logged.add(line);
  console.warn(line);
}
