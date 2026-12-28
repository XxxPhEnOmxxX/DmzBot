// Security: what the server prints lands where others read it (a container's log, the service manager's), so a secret's
// value never goes out with it. One place for all of it: `console` and whoever writes to the stream itself end here.
import type { Writable } from "node:stream";

import { redactTechnicalText } from "./redact.ts";

const LEFT_OUT = "[log] a line was left out: it could not be cleaned of secrets\n";

/** Set while a line is cleaned. What holds the secrets may print too (a file it cannot open): that waits here for the
 * line to go out, or cleaning it would ask the same holder again, without end. */
let waiting: (() => void)[] | null = null;

/** Everything written to `stream` from here on loses its secrets, and is otherwise as it was. A secret split between two
 * writes is not seen; `console` writes each call whole. */
export function cleanOutput(stream: Pick<Writable, "write">): void {
  const write = stream.write.bind(stream) as (chunk: unknown, ...rest: unknown[]) => boolean;
  const clean = (chunk: unknown, encoding: unknown): unknown => {
    try {
      if (typeof chunk === "string") return typeof encoding !== "string" || /^utf-?8$/i.test(encoding) ? redactTechnicalText(chunk) : chunk;
      if (!(chunk instanceof Uint8Array)) return chunk;
      const text = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString("utf8"), cleaned = redactTechnicalText(text);
      return cleaned === text ? chunk : Buffer.from(cleaned);
    } catch {
      return typeof chunk === "string" ? LEFT_OUT : Buffer.from(LEFT_OUT);
    }
  };
  stream.write = ((chunk: unknown, ...rest: unknown[]) => {
    const send = () => write(clean(chunk, rest[0]), ...rest);
    if (waiting) { waiting.push(send); return true; }
    const told: (() => void)[] = waiting = [];
    try {
      const sent = send();
      // Only what the line itself caused: what these cause in turn is not said.
      for (const one of told.splice(0)) one();
      return sent;
    } finally { waiting = null; }
  }) as Writable["write"];
}
