import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { FIXTURE_PUBLIC_URL, fixtureFetch } from "./fixture-fetch.ts";

let server: Server;
let url: string;
const seen: Array<{ method?: string; path?: string; headers: IncomingHttpHeaders; body: Buffer }> = [];

beforeEach(async () => {
  seen.length = 0;
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      seen.push({ method: req.method, path: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      if (req.url === "/empty") return void res.writeHead(204).end();
      if (req.url === "/moved") return void res.writeHead(302, { location: "/elsewhere" }).end();
      res.writeHead(206, { "content-type": "audio/mpeg", "content-range": "bytes 0-2/10" }).end(Buffer.from([1, 2, 3]));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("test server did not bind a TCP port");
  url = `http://127.0.0.1:${address.port}`;
});
afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("fixtureFetch", () => {
  it("answers like fetch, with the status, headers and bytes, for a request through the proxy as the person", async () => {
    const response = await fixtureFetch(`${url}/api/attachments/a.mp3?x=1`, { headers: { range: "bytes=0-2" } }, { cookie: "s=ana" });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 0-2/10");
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3]);
    expect(seen[0]).toMatchObject({ method: "GET", path: "/api/attachments/a.mp3?x=1" });
    expect(seen[0]!.headers).toMatchObject({ host: new URL(FIXTURE_PUBLIC_URL).host, origin: FIXTURE_PUBLIC_URL, cookie: "s=ana", range: "bytes=0-2" });
  });

  it("sends a body as it is, with the caller's content type, and nobody's cookie for null", async () => {
    await fixtureFetch(`${url}/api/attachments`, { method: "POST", headers: { "content-type": "image/png" }, body: new Uint8Array([0x89, 0x50]) }, null);
    expect(seen[0]!.method).toBe("POST");
    expect([...seen[0]!.body]).toEqual([0x89, 0x50]);
    expect(seen[0]!.headers).toMatchObject({ "content-type": "image/png", "content-length": "2" });
    expect(seen[0]!.headers.cookie).toBeUndefined();
  });

  it("lets the test's own headers win, and never follows a redirect", async () => {
    const moved = await fixtureFetch(`${url}/moved`, { headers: { origin: "https://elsewhere.example" } }, { cookie: "s=ana" });
    expect(moved.status).toBe(302);
    expect(moved.headers.get("location")).toBe("/elsewhere");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.headers.origin).toBe("https://elsewhere.example");
    expect((await fixtureFetch(`${url}/empty`, {}, null)).status).toBe(204);
  });
});
