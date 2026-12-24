// A POST to this harness that may wait on a person's card: fetch gives up on the answer's headers after 300 seconds,
// whatever its signal allows, so these go over node:http.
import { request as httpRequest } from "node:http";
import { Readable } from "node:stream";

/** Waits for the answer as long as `signal` allows. */
export function postAndWait(url: URL, headers: Record<string, string>, body: string, signal: AbortSignal): Promise<Response> {
  return new Promise((resolve, reject) => {
    const fail = (error: unknown) => reject(signal.aborted ? signal.reason : new TypeError("fetch failed", { cause: error }));
    const outgoing = httpRequest(url, { method: "POST", headers: { ...headers, "content-length": String(Buffer.byteLength(body)) }, signal }, (incoming) => {
      const answered = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) for (const one of [value ?? []].flat()) answered.append(name, one);
      resolve(new Response(Readable.toWeb(incoming) as ReadableStream<Uint8Array>, { status: incoming.statusCode, headers: answered }));
    });
    outgoing.on("error", fail);
    outgoing.end(body);
  });
}
