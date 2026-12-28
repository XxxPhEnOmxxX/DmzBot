import type { IncomingMessage, ServerResponse } from "node:http";

import { sendTunnelJson } from "./tunnel-gzip.ts";

export { gzipTunnelReplies } from "./tunnel-gzip.ts";

const jsonHooks = new WeakMap<ServerResponse, (body: unknown) => unknown>();
const files = new WeakSet<object>();
const parsedBodies = new WeakMap<IncomingMessage, unknown>();

/** Every JSON body sent on this response passes through `hook` (it may return a narrowed copy); later hooks run after earlier ones. */
export function onJsonBody(res: ServerResponse, hook: (body: unknown) => unknown): void {
  const previous = jsonHooks.get(res);
  jsonHooks.set(res, previous ? (body) => hook(previous(body)) : hook);
}

/** Marks an answer as a file its reader brings back later: it is sent as made, never narrowed to its reader, or it would
 * come back with less than it left with. Security: whoever makes the file puts in it only what the reader may have. */
export function asFile<T extends object>(document: T): T {
  files.add(document);
  return document;
}
export const isFile = (body: unknown): boolean => typeof body === "object" && body !== null && files.has(body);

export function parsedBodyOf(req: IncomingMessage): unknown {
  return parsedBodies.get(req);
}

const bodyChecks = new WeakMap<IncomingMessage, (body: unknown) => { status: number; error: string } | null>();

/** Every JSON body read from this request passes `check` first: a refusal fails the read with its status, so the route
 * answers it as it answers a body it cannot read. Earlier checks run first. */
export function onParsedBody(req: IncomingMessage, check: (body: unknown) => { status: number; error: string } | null): void {
  const previous = bodyChecks.get(req);
  bodyChecks.set(req, previous ? (body) => previous(body) ?? check(body) : check);
}

export function json(res: ServerResponse, status: number, body: unknown) {
  const hook = jsonHooks.get(res);
  const data = JSON.stringify(hook ? hook(body) : body);
  const headers = { "content-type": "application/json" };
  if (sendTunnelJson(res, status, headers, data)) return;
  res.writeHead(status, headers);
  res.end(data);
}

/** A parsed body for a route that reads fields of it: `null`, an array or a scalar is the caller's mistake. */
export function objectBody(body: unknown): any {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw Object.assign(new Error("body must be a JSON object"), { status: 400 });
  return body;
}

export function readBody(req: IncomingMessage, limit = 1_000_000): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let done = false;
    const fail = (status: number, msg: string) => {
      if (done) return;
      done = true;
      const err = Object.assign(new Error(msg), { status });
      reject(err);
    };
    req.on("data", (c) => {
      if (done) return;
      bytes += typeof c === "string" ? Buffer.byteLength(c) : c.length;
      if (bytes > limit) {
        // Keep draining but stop retaining attacker-controlled bytes; destroying the request would lose the 413.
        return fail(413, "body too large");
      }
      chunks.push(typeof c === "string" ? Buffer.from(c) : c);
    });
    req.on("end", () => {
      if (done) return;
      // Decode once: a character split across two chunks turns into U+FFFD when each is decoded alone.
      const data = Buffer.concat(chunks).toString("utf8");
      let body: any;
      try {
        body = data ? JSON.parse(data) : {};
      } catch {
        return fail(400, "invalid JSON body");
      }
      try {
        const refused = bodyChecks.get(req)?.(body);
        if (refused) return fail(refused.status, refused.error);
        done = true;
        parsedBodies.set(req, body);
        resolve(body);
      } catch (error) {
        done = true;
        reject(error);
      }
    });
    req.on("error", (e) => fail(400, e instanceof Error ? e.message : String(e)));
  });
}
