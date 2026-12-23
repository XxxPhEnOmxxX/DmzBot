import { FIXED_BLOCK_CODE, type SafeFetch, safeFetch } from "../safe-fetch.ts";
import { isRecord } from "./registry/schema.ts";

export const POLL_TIMEOUT_MS = 30_000;
export const MAX_POLL_BYTES = 1024 * 1024;

/** Why a round failed, for the log and its owner. Never a word of the answer, the address or the secret. */
export type PollFailure =
  | "call-not-available" | "no-secret" | "secret-in-clear" | "blocked-address" | "unreachable" | "timeout" | "status" | "too-large" | "not-json"
  | "no-items" | "too-many-items" | "no-key" | "same-key" | "cursor" | "internal";

export class PollFailed extends Error {
  readonly why: PollFailure;
  constructor(why: PollFailure) { super(`The poll failed: ${why}`); this.why = why; }
}

export interface PollCall { kind: string; [option: string]: unknown }

interface Given { cursor: string | number | null; secret(name: string, origin: string): string | null }

export interface PollRunner {
  /** What the system answered, read as JSON. Throws PollFailed. */
  run(call: PollCall, given: Given): Promise<unknown>;
}

export interface PollRunnerOptions {
  /** Security: the server's guarded one unless a test hands its own: no address inside is reached, on any redirect. */
  fetch?: SafeFetch;
  /** Only for tests, whose systems have no certificate: where a secret may go over plain http. The product has no such place. */
  plainSecretTo?(url: URL): boolean;
  timeoutMs?: number;
}

const CURSOR = "@cursor";

/** What a call sends, with the last value read in its place; without one, whatever named it is left out. */
function filled(value: unknown, cursor: string | number | null): unknown {
  if (value === CURSOR) return cursor ?? undefined;
  if (Array.isArray(value)) return value.map((one) => filled(one, cursor)).filter((one) => one !== undefined);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, filled(one, cursor)]).filter(([, one]) => one !== undefined));
}

const inQuery = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value));

async function textOf(response: Response): Promise<string> {
  const decoder = new TextDecoder();
  let size = 0, text = "";
  for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    // Leaving the loop closes the connection.
    if (size > MAX_POLL_BYTES) throw new PollFailed("too-large");
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

export function createPollRunner({ fetch = safeFetch, plainSecretTo = () => false, timeoutMs = POLL_TIMEOUT_MS }: PollRunnerOptions = {}): PollRunner {
  async function http(call: PollCall, { cursor, secret }: Given, signal: AbortSignal): Promise<unknown> {
    const url = new URL(call.url as string), args = filled(call.args ?? {}, cursor) as Record<string, unknown>, post = call.method === "POST";
    const headers: Record<string, string> = { accept: "application/json" };
    if (post) headers["content-type"] = "application/json";
    else for (const [name, value] of Object.entries(args)) url.searchParams.set(name, inQuery(value));
    if (call.secret !== undefined) {
      if (url.protocol !== "https:" && !plainSecretTo(url)) throw new PollFailed("secret-in-clear");
      const value = secret(call.secret as string, url.origin);
      if (value === null) throw new PollFailed("no-secret");
      headers[((call.secretHeader as string | undefined) ?? "authorization").toLowerCase()] = value;
    }
    const response = await fetch(url, { method: post ? "POST" : "GET", headers, signal, ...(post ? { body: JSON.stringify(args) } : {}) });
    if (!response.ok) { await response.body?.cancel(); throw new PollFailed("status"); }
    const text = await textOf(response);
    try { return JSON.parse(text) as unknown; } catch { throw new PollFailed("not-json"); }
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
