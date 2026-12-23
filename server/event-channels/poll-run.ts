import { FIXED_BLOCK_CODE, type SafeFetch, safeFetch } from "../safe-fetch.ts";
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

/** `items`: where the list is in each page. */
interface Given { items: string; cursor: string | number | null; secret(name: string, origin: string): string | null }

export interface PollRunner {
  /** What the system answered, read as JSON, a body for each page. Throws PollFailed. */
  run(call: PollCall, given: Given): Promise<unknown[]>;
}

export interface PollRunnerOptions {
  /** Security: the server's guarded one unless a test hands its own: no address inside is reached, on any redirect. */
  fetch?: SafeFetch;
  /** Only for tests, whose systems have no certificate: where a secret may go over plain http. The product has no such place. */
  plainSecretTo?(url: URL): boolean;
  timeoutMs?: number;
  now?(): number;
}

const CURSOR = "@cursor", PAGE = "@page";
type Marks = Readonly<Record<string, string | number | null | undefined>>;

/** What a call sends, with the last value read and the page asked for in their places; without one, whatever named it is left out. */
function filled(value: unknown, marks: Marks): unknown {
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

export function createPollRunner({ fetch = safeFetch, plainSecretTo = () => false, timeoutMs = POLL_TIMEOUT_MS, now = Date.now }: PollRunnerOptions = {}): PollRunner {
  async function http(call: PollCall, { items, cursor, secret }: Given, signal: AbortSignal): Promise<unknown[]> {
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
      const response = await fetch(url, { method: post ? "POST" : "GET", headers, signal, ...(post ? { body: JSON.stringify(args) } : {}) });
      if (!response.ok) { await response.body?.cancel(); throw refusalOf(response, now()); }
      const text = await textOf(response, room);
      try { return { body: JSON.parse(text) as unknown, header: (name) => response.headers.get(name) ?? undefined }; } catch { throw new PollFailed("not-json"); }
    }
    if (call.pages === undefined) return [(await ask({})).body];
    const { kind, ...options } = call.pages as PollCall, entry = findEntry(channelLists, "pages", kind);
    if (!entry) throw new PollFailed("call-not-available");
    const bodies: unknown[] = [];
    for await (const body of pagesOf({ entry, options }, { url: first.href, items }, ask)) bodies.push(body);
    return bodies;
  }
  /** By kind of call. One that is not here is refused, and shows as such. */
  const calls = new Map([["http", http]]);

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
        if (error instanceof PollFailed) throw error;
        throw new PollFailed(late.signal.aborted ? "timeout" : ((error as Error).cause as { code?: string } | undefined)?.code === FIXED_BLOCK_CODE ? "blocked-address" : "unreachable");
      } finally { clearTimeout(timer); }
    },
  };
}
