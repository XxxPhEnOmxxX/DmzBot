import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { describe, expect, it } from "vitest";

import { FIXTURE_PUBLIC_URL } from "./fixture-fetch.ts";
import { openSse } from "./sse.ts";

/** A stand-in /api/events that keeps what each request carried and sends one frame. */
async function eventsServer(status = 200): Promise<{ server: Server; url: string; seen: Array<{ path?: string; headers: IncomingHttpHeaders }> }> {
  const seen: Array<{ path?: string; headers: IncomingHttpHeaders }> = [];
  const server = createServer((req, res) => {
    seen.push({ path: req.url, headers: req.headers });
    if (status !== 200) {
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(": connected\n\n");
    res.write(`data: ${JSON.stringify({ kind: "hello", cursor: "c1" })}\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("test server did not bind a TCP port");
  return { server, url: `http://127.0.0.1:${address.port}`, seen };
}

const closeServer = (server: Server) => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); });

describe("SSE recorder", () => {
  it("rejects pending waits as soon as the remote stream ends", async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(": connected\n\n");
      setTimeout(() => res.end(), 10);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("test server did not bind a TCP port");

    try {
      const recorder = await openSse(`http://127.0.0.1:${address.port}`);
      await expect(recorder.until(() => false, 5_000)).rejects.toThrow(/stream closed/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("reads a server-mode stream as a seeded person, through the reverse proxy's host, origin and scheme", async () => {
    const { server, url, seen } = await eventsServer();
    try {
      const recorder = await openSse(`${url}/api/events?since=c0`, { "last-event-id": "c0" }, { as: { cookie: "__Host-dmz_session=dmzs_person" } });
      expect(await recorder.until((frame) => frame.kind === "hello")).toEqual({ kind: "hello", cursor: "c1" });
      recorder.close();
      const publicUrl = new URL(FIXTURE_PUBLIC_URL);
      expect(seen).toHaveLength(1);
      expect(seen[0]!.path).toBe("/api/events?since=c0");
      expect(seen[0]!.headers).toMatchObject({
        host: publicUrl.host, origin: publicUrl.origin, "x-forwarded-proto": "https",
        cookie: "__Host-dmz_session=dmzs_person", accept: "text/event-stream", "last-event-id": "c0",
      });
    } finally {
      await closeServer(server);
    }
  });

  it("reads it as nobody with `as: null`, and says the status the server refused with", async () => {
    const { server, url, seen } = await eventsServer(401);
    try {
      await expect(openSse(`${url}/api/events`, {}, { as: null })).rejects.toThrow("SSE connect failed: 401");
      expect(seen[0]!.headers.cookie).toBeUndefined();
      expect(seen[0]!.headers.host).toBe(new URL(FIXTURE_PUBLIC_URL).host);
    } finally {
      await closeServer(server);
    }
  });

  it("goes straight to the address, as before, without `as`", async () => {
    const { server, url, seen } = await eventsServer();
    try {
      const recorder = await openSse(`${url}/api/events`);
      await recorder.until((frame) => frame.kind === "hello");
      recorder.close();
      expect(seen[0]!.headers.host).toBe(new URL(url).host);
      expect(seen[0]!.headers.origin).toBeUndefined();
    } finally {
      await closeServer(server);
    }
  });
});
