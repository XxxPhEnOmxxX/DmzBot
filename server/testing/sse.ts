// SSE reader for API tests: collect /api/events frames and await predicates instead of sleeping.
import { request } from "node:http";

import { proxyHeaders, type FixtureCaller } from "./fixture-fetch.ts";

export interface SseRecorder {
  frames: any[];
  /** Resolves with the first frame matching `pred`, already-seen ones
   * included. Rejects after `timeoutMs` with what did arrive. */
  until(pred: (frame: any) => boolean, timeoutMs?: number): Promise<any>;
  close(): void;
}

/** The stream's bytes as text, opened straight at `url`, or, with `as`, through the server-mode fixture's reverse proxy
 * as that person (`null` for nobody): `fetch` cannot send that request, since undici drops the Host header. */
async function connect(url: string, headers: Record<string, string>, as: FixtureCaller | undefined, signal: AbortSignal): Promise<AsyncIterable<string>> {
  if (as === undefined) {
    const res = await fetch(url, { headers: { accept: "text/event-stream", ...headers }, signal });
    if (!res.ok || !res.body) throw new Error(`SSE connect failed: ${res.status}`);
    return res.body.pipeThrough(new TextDecoderStream());
  }
  const { hostname, port, pathname, search } = new URL(url);
  return new Promise((resolve, reject) => {
    const req = request({
      host: hostname, port: Number(port), path: pathname + search, signal,
      headers: { ...proxyHeaders(as), accept: "text/event-stream", ...headers },
    }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`SSE connect failed: ${res.statusCode}`));
        return;
      }
      res.setEncoding("utf8");
      resolve(res);
    });
    req.on("error", reject);
    req.end();
  });
}

/** Opens `url`'s event stream. In server mode pass `{ as }`: the person whose session reads it, or `null` for nobody. */
export async function openSse(url: string, headers: Record<string, string> = {}, options: { as?: FixtureCaller } = {}): Promise<SseRecorder> {
  const controller = new AbortController();
  let stream: AsyncIterable<string>;
  try {
    stream = await connect(url, headers, options.as, controller.signal);
  } catch (error) {
    controller.abort();
    throw error;
  }

  const frames: any[] = [];
  const waiters: Array<{
    pred: (frame: any) => boolean;
    resolve: (frame: any) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  let closed = false;
  const finish = (error: Error) => {
    if (closed) return;
    closed = true;
    for (const waiter of waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
  };

  void (async () => {
    let buffer = "";
    try {
      for await (const text of stream) {
        buffer += text;
        let split: number;
        // frames are separated by a blank line; keepalives are comments
        while ((split = buffer.indexOf("\n\n")) !== -1) {
          const chunk = buffer.slice(0, split);
          buffer = buffer.slice(split + 2);
          const data = chunk.split("\n").find((line) => line.startsWith("data: "));
          if (!data) continue;
          let frame: unknown;
          try {
            frame = JSON.parse(data.slice(6));
          } catch {
            continue;
          }
          frames.push(frame);
          for (let i = waiters.length - 1; i >= 0; i--) {
            if (!waiters[i].pred(frame)) continue;
            const waiter = waiters.splice(i, 1)[0];
            clearTimeout(waiter.timer);
            waiter.resolve(frame);
          }
        }
      }
      finish(new Error("SSE stream closed before a matching frame arrived"));
    } catch (error) {
      if (!closed) finish(error instanceof Error ? error : new Error("SSE stream read failed"));
    }
  })();

  return {
    frames,
    until(pred, timeoutMs = 10_000) {
      const seen = frames.find(pred);
      if (seen) return Promise.resolve(seen);
      if (closed) return Promise.reject(new Error("SSE stream closed before a matching frame arrived"));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const index = waiters.indexOf(waiter);
          if (index !== -1) waiters.splice(index, 1);
          reject(
            new Error(
              `no matching frame within ${timeoutMs}ms; saw: ${frames.map((f) => f?.kind).join(", ") || "(none)"}`,
            ),
          );
        }, timeoutMs);
        timer.unref?.();
        const waiter = { pred, resolve, reject, timer };
        waiters.push(waiter);
      });
    },
    close: () => {
      if (closed) return;
      finish(new Error("SSE stream closed before a matching frame arrived"));
      controller.abort();
    },
  };
}
