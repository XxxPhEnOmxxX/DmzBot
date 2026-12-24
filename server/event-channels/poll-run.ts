import type { RoutineScriptJson } from "../../shared/routines.ts";
import { released } from "../internal-addresses.ts";
import { FIXED_BLOCK_CODE, type Release, type SafeFetch, safeFetch } from "../safe-fetch.ts";
import type { PollContent } from "./poll-call.ts";
import { PollFailed } from "./poll-failed.ts";
import { type NextPage, pagesOf } from "./poll-pages.ts";
import { askedWait } from "./poll-wait.ts";
import type { AnswerPage } from "./registry/contract.ts";
import { channelLists } from "./registry/index.ts";
import { findEntry, isRecord } from "./registry/schema.ts";

export const POLL_TIMEOUT_MS = 30_000;
/** Of all the pages of a round together, as the time is. */
export const MAX_POLL_BYTES = 1024 * 1024;

export interface PollCall { kind: string; [option: string]: unknown }

/** `content`: what the call belongs to, which says as whom it goes; a draft's, when a person tries it before saving.
 * `readOnly`: nobody said yes to this call yet, so its script may only look. `items`: where the list is in each page.
 * `state`: what a script left last. */
export interface PollGiven { channel: string; content: PollContent; readOnly?: boolean; items: string; cursor: string | number | null; state: RoutineScriptJson | null; secret(name: string, origin: string): string | null }
/** A body for each page. Without `state`, what was kept stays. */
export interface PollAnswer { pages: unknown[]; state?: RoutineScriptJson }
/** Throws PollFailed, or anything else when its system was not reached. Past `signal` nothing it does counts. */
export type PollCaller = (call: PollCall, given: PollGiven, signal: AbortSignal) => Promise<PollAnswer>;

export interface PollRunner {
  /** What the system answered, read as JSON. Throws PollFailed. */
  run(call: PollCall, given: PollGiven): Promise<PollAnswer>;
}

export interface PollRunnerOptions {
  /** How each other kind of call is made, by its name in the registry. */
  calls?: Readonly<Record<string, PollCaller>>;
  /** Security: the server's guarded one unless a test hands its own: no address inside is reached, on any redirect. */
  fetch?: SafeFetch;
  /** Only for tests, whose systems have no certificate: where a secret may go over plain http. The product has no such place. */
  plainSecretTo?(url: URL): boolean;
  timeoutMs?: number;
  now?(): number;
}

/** Security: the addresses released for polling, asked at every hop with what the name resolved to. */
const releasedForPolling: Release = (url, addresses) => {
  const scheme = url.protocol === "https:" ? "https" : "http";
  return released("poll", { scheme, host: url.hostname, port: Number(url.port) || (scheme === "https" ? 443 : 80) }, addresses.map(({ address }) => address));
};

export const CURSOR = "@cursor";
const PAGE = "@page";
type Marks = Readonly<Record<string, string | number | null | undefined>>;

/** What a call sends, with the last value read and the page asked for in their places; without one, whatever named it is left out. */
export function filled(value: unknown, marks: Marks): unknown {
  if (typeof value === "string" && Object.hasOwn(marks, value)) return marks[value] ?? undefined;
  if (Array.isArray(value)) return value.map((one) => filled(one, marks)).filter((one) => one !== undefined);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, filled(one, marks)]).filter(([, one]) => one !== undefined));
}

const inQuery = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value));

const names = (value: unknown, mark: string): boolean => value === mark || (typeof value === "object" && value !== null && Object.values(value).some((one) => names(one, mark)));

/** The kind of refusal, and nothing else of the answer. Some systems say with a 403 that they are asked too often. */
function refusalOf({ status, headers }: Response, now: number): PollFailed {
  const asked = askedWait(headers.get("retry-after"), now);
  if (status === 429 || status === 503 || (status === 403 && asked !== null)) return new PollFailed("busy", asked ?? 0);
  return new PollFailed(status === 401 || status === 403 ? "denied" : "status");
}

async function textOf(response: Response, room: { left: number }): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
    room.left -= chunk.byteLength;
    // Leaving the loop closes the connection.
    if (room.left < 0) throw new PollFailed("too-large");
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/** What kind of failure a round ended with, from whatever it threw. */
export function failureOf(error: unknown, signal: AbortSignal): PollFailed {
  if (error instanceof PollFailed) return error;
  return new PollFailed(signal.aborted ? "timeout" : ((error as Error).cause as { code?: string } | undefined)?.code === FIXED_BLOCK_CODE ? "blocked-address" : "unreachable");
}

export function createPollRunner({ calls: others = {}, fetch = safeFetch, plainSecretTo = () => false, timeoutMs = POLL_TIMEOUT_MS, now = Date.now }: PollRunnerOptions = {}): PollRunner {
  async function http(call: PollCall, { items, cursor, secret }: PollGiven, signal: AbortSignal): Promise<PollAnswer> {
    const first = new URL(call.url as string), post = call.method === "POST", room = { left: MAX_POLL_BYTES };
    const headers: Record<string, string> = { accept: "application/json" };
    if (post) headers["content-type"] = "application/json";
    if (call.secret !== undefined) {
      if (first.protocol !== "https:" && !plainSecretTo(first)) throw new PollFailed("secret-in-clear");
      const value = secret(call.secret as string, first.origin);
      if (value === null) throw new PollFailed("no-secret");
      headers[((call.secretHeader as string | undefined) ?? "authorization").toLowerCase()] = value;
    }
    async function ask({ url: given, page }: NextPage): Promise<AnswerPage> {
      if (page !== undefined && !names(call.args, PAGE)) throw new PollFailed("page-not-sent");
      const url = new URL(given ?? first), args = filled(call.args ?? {}, { [CURSOR]: cursor, [PAGE]: page }) as Record<string, unknown>;
      // The address of a next page already says what the first call asked for.
      if (!post && given === undefined) for (const [name, value] of Object.entries(args)) url.searchParams.set(name, inQuery(value));
      const response = await fetch(url, { method: post ? "POST" : "GET", headers, signal, release: releasedForPolling, ...(post ? { body: JSON.stringify(args) } : {}) });
      if (!response.ok) { await response.body?.cancel(); throw refusalOf(response, now()); }
      const text = await textOf(response, room);
      try { return { body: JSON.parse(text) as unknown, header: (name) => response.headers.get(name) ?? undefined }; } catch { throw new PollFailed("not-json"); }
    }
    if (call.pages === undefined) return { pages: [(await ask({})).body] };
    const { kind, ...options } = call.pages as PollCall, entry = findEntry(channelLists, "pages", kind);
    if (!entry) throw new PollFailed("call-not-available");
    const bodies: unknown[] = [];
    for await (const body of pagesOf({ entry, options }, { url: first.href, items }, ask)) bodies.push(body);
    return { pages: bodies };
  }
  /** By kind of call. One that is not here is refused, and shows as such. */
  const calls = new Map<string, PollCaller>([...Object.entries(others), ["http", http]]);

  return {
    async run(call, given) {
      const made = calls.get(call.kind);
      if (!made) throw new PollFailed("call-not-available");
      const late = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      // Looking a name up cannot be stopped, so the round does not wait for it.
      const over = new Promise<never>((_done, fail) => { timer = setTimeout(() => { late.abort(); fail(new PollFailed("timeout")); }, timeoutMs); });
      try {
        return await Promise.race([made(call, given, late.signal), over]);
      } catch (error) {
        throw failureOf(error, late.signal);
      } finally { clearTimeout(timer); }
    },
  };
}
