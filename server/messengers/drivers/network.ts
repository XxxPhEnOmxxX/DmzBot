// What the connections that ask a service over HTTPS share: what a failure of the network means, and an answer read
// whole, up to a size. Nothing here says an address: a failure is told by its codes alone.
import { randomUUID } from "node:crypto";

import { FIXED_BLOCK_CODE } from "../../safe-fetch.ts";
import type { MediaSink, OutMedia } from "../driver.ts";

/** Far above the longest answer a service has. */
const ANSWER_BYTES = 16 * 1024 * 1024;

/** `not-sent`: it never left. `in-doubt`: it may have arrived. */
export type Lost = "not-sent" | "in-doubt";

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
export const lost = (error: unknown): Lost => (neverLeft(error) ? "not-sent" : "in-doubt");

export async function textOf(response: Response): Promise<string> {
  const parts: Uint8Array[] = [];
  let bytes = 0;
  for await (const part of response.body ?? []) {
    if ((bytes += part.length) > ANSWER_BYTES) throw new Error("The answer is too long.");
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

/** Gives a file to `to` part by part. Rejects over the network alone: what `to` did not want is the answer. */
export async function pour(response: Response, to: MediaSink): Promise<{ error: unknown } | null> {
  for await (const part of response.body ?? []) {
    try { await to.write(part); } catch (error) { return { error }; }
  }
  return null;
}

/** A form with the fields and then the file, which is read only as it goes. */
export function formOf(body: object, { field, ...file }: OutMedia & { field: string }) {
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

/** Resolves after `ms`, or as soon as `stop` is aborted. */
export const pause = (ms: number, stop: AbortSignal) => new Promise<void>((resolve) => {
  if (stop.aborted || ms <= 0) return resolve();
  const done = () => { clearTimeout(timer); stop.removeEventListener("abort", done); resolve(); }, timer = setTimeout(done, ms);
  stop.addEventListener("abort", done);
});
