import type { IncomingMessage, ServerResponse } from "node:http";

import { FILE_MAX_BYTES } from "../shared/upload-limits.ts";
import { IDLE_HTTP_SERVER } from "./due-timer.ts";
import { userError } from "./user-errors.ts";

export const BODY_DEADLINE_MS = 55_000;
/** The slowest upload still let through: past this pace a large body is cut off, never held open. */
const MIN_BODY_BYTES_PER_SECOND = 128 * 1024;
const UNKNOWN_LENGTH_BYTES = 32 * 1024 * 1024;
/** The most a body is given time for until its sender is known: every route before sign-in takes a small one. */
export const BODY_BEFORE_SIGN_IN_BYTES = 1024 * 1024;
const timeFor = (bytes: number) => Math.ceil((bytes / MIN_BODY_BYTES_PER_SECOND) * 1000);
/** The main server's listeners. Node's own limit on a whole request (5 minutes by default) would cut a large upload before
 * its deadline here, so it comes after the longest one; the headers keep Node's minute. */
export const MAIN_HTTP_SERVER = { ...IDLE_HTTP_SERVER, headersTimeout: 60_000, requestTimeout: BODY_DEADLINE_MS + timeFor(FILE_MAX_BYTES) + 60_000 };
const TIMED_OUT_BODY = JSON.stringify({ ...userError("serverError.request.bodyTimeout") });
const TIMED_OUT = `HTTP/1.1 408 Request Timeout\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(TIMED_OUT_BODY)}\r\n\r\n${TIMED_OUT_BODY}`;

const held = new WeakMap<IncomingMessage, (maxBytes: number) => void>();

/** Ends a request whose body has not all arrived in time, as Node's own `requestTimeout` does: a 408 written on the
 * socket, then the connection closed. A request without a body (a stream, a long poll) is never timed. `maxBytes`: the most
 * the route takes, so a body that declares more, or no size, gets no more time than that. */
export function holdBodyDeadline(req: IncomingMessage, res: ServerResponse, baseMs = BODY_DEADLINE_MS, maxBytes = Infinity): void {
  const declared = Number(req.headers["content-length"] ?? 0);
  const chunked = req.headers["transfer-encoding"] !== undefined;
  if (req.complete || (!chunked && !(declared > 0))) return;
  const started = Date.now();
  const expire = () => {
    if (req.complete) return;
    const socket = req.socket;
    if (!res.headersSent && socket.writable) socket.end(TIMED_OUT, () => socket.destroy());
    else socket.destroy();
  };
  let timer: NodeJS.Timeout;
  const allow = (most: number) => {
    clearTimeout(timer);
    timer = setTimeout(expire, baseMs + timeFor(Math.min(chunked ? UNKNOWN_LENGTH_BYTES : declared, most)) - (Date.now() - started));
    timer.unref();
  };
  allow(maxBytes);
  held.set(req, allow);
  const over = () => { clearTimeout(timer); held.delete(req); };
  req.once("end", over);
  req.once("close", over);
}

/** Once its sender is signed in, a body still arriving gets the time its size needs, up to the largest file. */
export function signedInBodyDeadline(req: IncomingMessage): void {
  held.get(req)?.(FILE_MAX_BYTES);
}
