// The calls to the official API of WhatsApp. Security invariant: the token goes in a header, to one host and never after a
// redirect; what the network or the service says does not leave here as it came, but as a method and a code.
import type { SafeFetch } from "../../safe-fetch.ts";
import type { MediaSink } from "../driver.ts";
import { lost, pour, textOf, type Lost } from "./network.ts";

const BASE = "https://graph.facebook.com/v27.0";
/** Where the service keeps the files people send. */
const FILES = "https://lookaside.fbsbx.com";
const CALL_MS = 30_000, FILE_MS = 2 * 60_000;
/** Ids and names of the API alone: nothing that leads elsewhere. */
const PATH = /^[\w-]+(?:\/[\w-]+)*$/;
/** Far more than any account has. */
const PAGES = 100;

export type Answer<T> =
  | { ok: true; result: T }
  /** `code`: the service's own. */
  | { ok: false; code: number; status: number }
  | { ok: false; code: Lost };

export class WhatsAppCallError extends Error {
  override name = "WhatsAppCallError";
  readonly method: string;
  readonly code: number | Lost | "bad-path";
  /** Only when asking again would change nothing: the core then stops asking. */
  declare readonly status?: number;
  constructor(method: string, code: WhatsAppCallError["code"], { final = false } = {}) {
    super(`The service did not do ${method}: ${code}`);
    this.method = method;
    this.code = code;
    if (final) Object.assign(this, { status: typeof code === "number" && code >= 400 && code < 600 ? code : 400 });
  }
}

export interface WhatsAppOfficialApi {
  /** `what`: the query of a GET, or the body of a POST. Never rejects over what happened to the call. */
  call<T>(method: "GET" | "POST", path: string, what?: object, options?: { timeoutMs?: number }): Promise<Answer<T>>;
  /** The whole of a list that comes in pages. */
  list<T>(path: string, query: Readonly<Record<string, string>>): Promise<Answer<T[]>>;
  /** Rejects with a `WhatsAppCallError`, or with the error of `to`. */
  download(address: unknown, to: MediaSink): Promise<void>;
}

function answerOf<T>(status: number, text: string): Answer<T> {
  let said: { error?: { code?: unknown } } | null = null;
  try { said = JSON.parse(text); } catch { /* A gateway's page, not the service's answer. */ }
  const code = said?.error?.code;
  if (typeof code === "number") return { ok: false, code, status };
  return status === 200 && said && typeof said === "object" && !said.error ? { ok: true, result: said as T } : { ok: false, code: "in-doubt" };
}

const isOfFiles = (address: unknown): address is string => typeof address === "string" && URL.canParse(address) && new URL(address).origin === FILES;

/** `signal` aborted: what is under way ends, and nothing more leaves. */
export function createWhatsAppOfficialApi({ token, fetch, signal }: { token: string; fetch: SafeFetch; signal: AbortSignal }): WhatsAppOfficialApi {
  const within = (ms: number) => AbortSignal.any([signal, AbortSignal.timeout(ms)]), authorization = `Bearer ${token}`;
  const call: WhatsAppOfficialApi["call"] = async (method, path, what, { timeoutMs = CALL_MS } = {}) => {
    if (!PATH.test(path)) throw new WhatsAppCallError(method, "bad-path");
    if (signal.aborted) return { ok: false, code: "not-sent" };
    const query = method === "GET" && what ? `?${new URLSearchParams(what as Record<string, string>)}` : "", body = method === "POST" && what ? JSON.stringify(what) : undefined;
    try {
      const response = await fetch(`${BASE}/${path}${query}`, {
        method, signal: within(timeoutMs), maxRedirects: 0,
        headers: { authorization, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body }),
      });
      return answerOf(response.status, await textOf(response));
    } catch (error) {
      return { ok: false, code: lost(error) };
    }
  };
  return {
    call,
    async list<T>(path: string, query: Readonly<Record<string, string>>): Promise<Answer<T[]>> {
      const all: T[] = [];
      for (let page = 0, after: string | undefined; page < PAGES; page += 1) {
        const answer = await call<{ data?: T[]; paging?: { next?: unknown; cursors?: { after?: unknown } } }>("GET", path, { ...query, ...(after === undefined ? {} : { after }) });
        if (!answer.ok) return answer;
        const { data, paging } = answer.result, next = paging?.cursors?.after;
        if (!Array.isArray(data)) break;
        all.push(...data);
        // Security: `next` is an address with the token in it, so only that there is one matters.
        if (!paging?.next) return { ok: true, result: all };
        if (typeof next !== "string" || next === after) break;
        after = next;
      }
      return { ok: false, code: "in-doubt" };
    },

    async download(address, to) {
      const failed = (code: WhatsAppCallError["code"], final = false) => new WhatsAppCallError("download", code, { final });
      if (signal.aborted) throw failed("not-sent");
      // Security: the token goes along, and whoever says the address is outside.
      if (!isOfFiles(address)) throw failed("bad-path", true);
      let refused: { error: unknown } | null;
      try {
        const response = await fetch(address, { signal: within(FILE_MS), maxRedirects: 0, headers: { authorization } });
        if (response.status !== 200) {
          await response.body?.cancel();
          throw failed(response.status);
        }
        refused = await pour(response, to);
      } catch (error) {
        throw error instanceof WhatsAppCallError ? error : failed(lost(error));
      }
      if (refused) throw refused.error;
    },
  };
}
