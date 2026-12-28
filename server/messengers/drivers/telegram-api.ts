// The calls to Telegram's Bot API. Security invariant: the token is in the address of every call, so nothing the network
// says leaves here as it came; what is answered or thrown has a method and a code, never an address or Telegram's words.
import { randomUUID } from "node:crypto";

import { FIXED_BLOCK_CODE, type SafeFetch } from "../../safe-fetch.ts";
import type { MediaSink, OutMedia } from "../driver.ts";

const HOST = "https://api.telegram.org";
const TOKEN = /^\d{1,20}:[\w-]{1,200}$/;
const CALL_MS = 30_000, FILE_MS = 2 * 60_000, IDLE_MS = 30_000;
/** Far above a hundred messages at once, which is the most one answer has. */
const ANSWER_BYTES = 16 * 1024 * 1024;

/** `not-sent`: it never left. `in-doubt`: it may have arrived. */
type Lost = "not-sent" | "in-doubt";
export type Answer<T> =
  | { ok: true; result: T }
  /** `movedTo`: the group goes on under this id. */
  | { ok: false; code: number; retryAfterMs?: number; movedTo?: number; wrong?: "chat" | "formatting" | "size" }
  | { ok: false; code: Lost };

export class TelegramCallError extends Error {
  override name = "TelegramCallError";
  readonly method: string;
  readonly code: number | Lost | "bad-path";
  /** Only when asking again would change nothing: the core then stops asking. */
  declare readonly status?: number;
  constructor(method: string, code: TelegramCallError["code"], { final = false } = {}) {
    super(`Telegram did not do ${method}: ${code}`);
    this.method = method;
    this.code = code;
    if (final && typeof code === "number") Object.assign(this, { status: code });
  }
}

export interface CallOptions { timeoutMs?: number; file?: OutMedia & { field: string } }
export interface TelegramApi {
  /** Never rejects over what happened to the call. */
  call<T>(method: string, body: object, options?: CallOptions): Promise<Answer<T>>;
  /** Rejects with a `TelegramCallError`, or with the error of `to`. */
  download(path: string, to: MediaSink): Promise<void>;
}

type Failure = { code?: unknown; syscall?: unknown; errors?: unknown; cause?: unknown } | null | undefined;
/** Whether it failed before anything was sent: the name was not found, the address is closed to this server or nobody
 * took the connection. What is not known to be so is in doubt. */
function neverLeft(error: unknown): boolean {
  for (let one = error as Failure, depth = 0; one && depth < 5; one = one.cause as Failure, depth += 1) {
    if (one.code === "ENOTFOUND" || one.code === "EAI_AGAIN" || one.code === FIXED_BLOCK_CODE || one.syscall === "connect" || one.syscall === "getaddrinfo") return true;
    if (Array.isArray(one.errors) && one.errors.length) return one.errors.every(neverLeft);
  }
  return false;
}
const lost = (error: unknown): Lost => (neverLeft(error) ? "not-sent" : "in-doubt");

async function textOf(response: Response): Promise<string> {
  const parts: Uint8Array[] = [];
  let bytes = 0;
  for await (const part of response.body ?? []) {
    if ((bytes += part.length) > ANSWER_BYTES) throw new Error("The answer is too long.");
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

function answerOf<T>(status: number, text: string): Answer<T> {
  let said: { ok?: unknown; result?: unknown; error_code?: unknown; description?: unknown; parameters?: { retry_after?: unknown; migrate_to_chat_id?: unknown } } | null = null;
  try { said = JSON.parse(text); } catch { /* A gateway's page, not Telegram's answer. */ }
  if (said?.ok === true) return { ok: true, result: said.result as T };
  const code = typeof said?.error_code === "number" ? said.error_code : status;
  if (code < 400) return { ok: false, code: "in-doubt" };
  const wait = said?.parameters?.retry_after, movedTo = said?.parameters?.migrate_to_chat_id, why = code === 400 ? String(said?.description ?? "") : "";
  const wrong = /chat not found/i.test(why) ? "chat" : /can't parse|entit/i.test(why) ? "formatting" : /too big/i.test(why) ? "size" : undefined;
  return { ok: false, code, ...(typeof wait === "number" && wait > 0 ? { retryAfterMs: Math.ceil(wait * 1000) } : {}), ...(Number.isSafeInteger(movedTo) ? { movedTo: movedTo as number } : {}), ...(wrong ? { wrong } : {}) };
}

/** A form with the fields and then the file, which is read only as it goes. */
function formOf(body: object, { field, ...file }: OutMedia & { field: string }) {
  const boundary = `dmz-${randomUUID()}`, mime = /^[\w.+-]+\/[\w.+-]+/.exec(file.mime)?.[0] ?? "application/octet-stream";
  const name = file.name.replace(/["\r\n]/g, (one) => `%${one.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase()}`);
  const fields = Object.entries(body).filter(([, value]) => value !== undefined)
    .map(([key, value]) => `--${boundary}\r\ncontent-disposition: form-data; name="${key}"\r\n\r\n${typeof value === "string" ? value : JSON.stringify(value)}\r\n`);
  const head = Buffer.from(`${fields.join("")}--${boundary}\r\ncontent-disposition: form-data; name="${field}"; filename="${name}"\r\ncontent-type: ${mime}\r\n\r\n`);
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    type: `multipart/form-data; boundary=${boundary}`, bytes: head.length + file.bytes + tail.length,
    async *read(): AsyncIterable<Uint8Array> { yield head; yield* file.read(); yield tail; },
  };
}

/** The address of a file, or null for a path that would lead elsewhere. */
function fileAddress(token: string, path: string): string | null {
  const parts = path.split("/");
  return parts.some((part) => /^\.{0,2}$/.test(part) || part.includes("\\")) ? null : `${HOST}/file/bot${token}/${parts.map(encodeURIComponent).join("/")}`;
}

/** `signal` aborted: what is under way ends, and nothing more leaves. */
export function createTelegramApi({ token, fetch, signal }: { token(): string; fetch: SafeFetch; signal: AbortSignal }): TelegramApi {
  const within = (ms: number) => AbortSignal.any([signal, AbortSignal.timeout(ms)]);
  return {
    async call<T>(method: string, body: object, { timeoutMs, file }: CallOptions = {}): Promise<Answer<T>> {
      const secret = token();
      if (signal.aborted) return { ok: false, code: "not-sent" };
      if (!TOKEN.test(secret)) return { ok: false, code: 401 };
      const ms = timeoutMs ?? (file ? FILE_MS : CALL_MS), form = file && formOf(body, file);
      try {
        const response = await fetch(`${HOST}/bot${secret}/${method}`, {
          method: "POST", signal: within(ms), maxRedirects: 0, headers: { "content-type": form ? form.type : "application/json" },
          ...(form ? { stream: { bytes: form.bytes, read: form.read, idleMs: IDLE_MS, totalMs: ms } } : { body: JSON.stringify(body) }),
        });
        return answerOf(response.status, await textOf(response));
      } catch (error) {
        return { ok: false, code: lost(error) };
      }
    },

    async download(path, to) {
      const secret = token(), address = fileAddress(secret, path), failed = (code: TelegramCallError["code"]) => new TelegramCallError("download", code);
      if (signal.aborted) throw failed("not-sent");
      if (!TOKEN.test(secret)) throw failed(401);
      if (!address) throw failed("bad-path");
      let refused: { error: unknown } | undefined;
      try {
        const response = await fetch(address, { signal: within(FILE_MS), maxRedirects: 0 });
        if (response.status !== 200) {
          await response.body?.cancel();
          throw failed(response.status);
        }
        for await (const part of response.body ?? []) {
          try { await to.write(part); } catch (error) { refused = { error }; break; }
        }
      } catch (error) {
        throw error instanceof TelegramCallError ? error : failed(lost(error));
      }
      if (refused) throw refused.error;
    },
  };
}
