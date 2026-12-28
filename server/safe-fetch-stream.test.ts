// A body sent part by part (`stream`): the same fixed blocks as any other request, and limits of its own.
import { createServer, type IncomingHttpHeaders, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it, vi } from "vitest";

import { createSafeFetch, FIXED_BLOCK_CODE, type StreamedBody } from "./safe-fetch.ts";

const MB = 1024 * 1024;
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); })));
});

interface Site { port: number; hits: number; bytes: number; ended: boolean; cut: boolean; headers: IncomingHttpHeaders }
/** A listener noting what reached it. Without `answer`, it answers once the whole body is in. */
async function serve(answer?: RequestListener, host = "127.0.0.1"): Promise<Site> {
  const site: Site = { port: 0, hits: 0, bytes: 0, ended: false, cut: false, headers: {} };
  const server = createServer((req, res) => {
    site.hits++;
    site.headers = req.headers;
    req.on("close", () => { site.cut = !req.complete; });
    req.on("error", () => {});
    if (answer) return answer(req, res);
    req.on("data", (part: Buffer) => { site.bytes += part.length; });
    req.on("end", () => { site.ended = true; res.end("ok"); });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  site.port = (server.address() as AddressInfo).port;
  return site;
}

// 127.0.0.1 stands in for a public host; every other address is blocked.
const isBlocked = (address: string) => address !== "127.0.0.1";
const NAMES: Record<string, string> = { "site.test": "127.0.0.1", "private.test": "127.0.0.2" };
const named = async (host: string) => (NAMES[host] ? [{ address: NAMES[host], family: 4 }] : []);
const send = (url: string, stream: StreamedBody, init: Parameters<ReturnType<typeof createSafeFetch>>[1] = {}, resolve = named) =>
  createSafeFetch({ resolve, isBlocked })(url, { method: "POST", stream, ...init });

/** A body of these parts, noting how far it was read and whether it was let go of. */
function body(parts: readonly (number | Promise<number>)[], bytes: number, limits: Partial<StreamedBody> = {}) {
  const told = { started: 0, read: 0, released: false };
  const stream: StreamedBody = {
    bytes, idleMs: 5_000, totalMs: 10_000, ...limits,
    async *read() {
      told.started++;
      try {
        for (const part of parts) { const size = await part; told.read++; yield new Uint8Array(size).fill(7); }
      } finally { told.released = true; }
    },
  };
  return { stream, told };
}
const causeOf = async (promise: Promise<unknown>) => {
  const error = await promise.then(() => null, (failure: unknown) => failure);
  expect(error).toBeInstanceOf(TypeError);
  return (error as TypeError).cause as { code?: string };
};
const never = new Promise<number>(() => {});

it("sends the parts under the size it declared, whatever the caller's headers say", async () => {
  const site = await serve(), { stream, told } = body([3, 0, 5], 8);
  const response = await send(`http://site.test:${site.port}/`, stream, { headers: { "content-length": "3", "transfer-encoding": "chunked", "content-type": "x/y" } });
  expect(await response.text()).toBe("ok");
  expect(site).toMatchObject({ bytes: 8, ended: true });
  expect(site.headers).toMatchObject({ "content-length": "8", "content-type": "x/y" });
  expect(site.headers["transfer-encoding"]).toBeUndefined();
  expect(told).toEqual({ started: 1, read: 3, released: true });
});

it("reads no further than the other side takes", async () => {
  let go: () => void = () => {};
  const site = await serve((req, res) => { go = () => { req.resume(); req.on("end", () => res.end("ok")); }; });
  const { stream, told } = body(Array.from({ length: 64 }, () => MB), 64 * MB, { idleMs: 60_000, totalMs: 60_000 });
  const sending = send(`http://site.test:${site.port}/`, stream);
  await vi.waitFor(() => expect(told.read).toBeGreaterThan(0));
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(told.read).toBeLessThan(32);
  go();
  expect(await (await sending).text()).toBe("ok");
  expect(told.read).toBe(64);
});

it("fails a body longer than declared, with no byte past it", async () => {
  const site = await serve(), { stream, told } = body([4, 5, 1], 8);
  expect(await causeOf(send(`http://site.test:${site.port}/`, stream))).toMatchObject({ code: "ERR_BODY_LENGTH" });
  await vi.waitFor(() => expect(site.cut).toBe(true));
  expect(site.bytes).toBeLessThanOrEqual(8);
  expect(site.ended).toBe(false);
  expect(told).toMatchObject({ read: 2, released: true });
});

it("fails a body shorter than declared, which never arrives as whole", async () => {
  const site = await serve(), { stream } = body([4], 8);
  expect(await causeOf(send(`http://site.test:${site.port}/`, stream))).toMatchObject({ code: "ERR_BODY_LENGTH" });
  await vi.waitFor(() => expect(site.cut).toBe(true));
  expect(site.ended).toBe(false);
});

it("fails with the error of the body", async () => {
  const site = await serve(), broken = new Error("the file is gone"), { stream } = body([], 8);
  await expect(send(`http://site.test:${site.port}/`, { ...stream, async *read() { yield new Uint8Array(1); throw broken; } })).rejects.toBe(broken);
  await vi.waitFor(() => expect(site.cut).toBe(true));
});

it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("takes no size of %s", async (bytes) => {
  const site = await serve(), { stream, told } = body([1], bytes);
  await expect(send(`http://site.test:${site.port}/`, stream)).rejects.toThrow(TypeError);
  expect([site.hits, told.started]).toEqual([0, 0]);
});

it("takes no other body beside it, and no method without one", async () => {
  const site = await serve(), { stream, told } = body([1], 1);
  await expect(send(`http://site.test:${site.port}/`, stream, { body: "x" })).rejects.toThrow(TypeError);
  for (const method of ["GET", "HEAD"]) await expect(send(`http://site.test:${site.port}/`, stream, { method })).rejects.toThrow(TypeError);
  expect([site.hits, told.started]).toEqual([0, 0]);
});

it("is refused at a blocked address, and at a name that leads to one, with nothing read or sent", async () => {
  const hidden = await serve(undefined, "127.0.0.2"), { stream, told } = body([1], 1);
  for (const host of ["private.test", "127.0.0.2"]) expect(await causeOf(send(`http://${host}:${hidden.port}/`, stream))).toMatchObject({ code: FIXED_BLOCK_CODE });
  expect(await causeOf(send("http://nowhere.test/", stream))).toMatchObject({ code: "ENOTFOUND" });
  expect([hidden.hits, told.started]).toEqual([0, 0]);
});

it("goes to the address that was checked, though the name leads elsewhere by then", async () => {
  const site = await serve(), hidden = await serve(undefined, "127.0.0.2"), answers = ["127.0.0.1", "127.0.0.2"], asked: string[] = [];
  const turning = async (host: string) => { asked.push(host); return [{ address: answers.shift()!, family: 4 }]; };
  expect(await (await send(`http://turning.test:${site.port}/`, body([1], 1).stream, {}, turning)).text()).toBe("ok");
  expect(asked).toEqual(["turning.test"]);
  expect(await causeOf(send(`http://turning.test:${hidden.port}/`, body([1], 1).stream, {}, turning))).toMatchObject({ code: FIXED_BLOCK_CODE });
  expect(hidden.hits).toBe(0);
});

it("asks the caller's admit before anything is read", async () => {
  const site = await serve(), { stream, told } = body([1], 1);
  await expect(send(`http://site.test:${site.port}/`, stream, { admit: () => { throw new Error("not listed"); } })).rejects.toThrow("not listed");
  expect([site.hits, told.started]).toEqual([0, 0]);
});

it.each([301, 302, 303, 307, 308])("follows no redirect, a %i included", async (status) => {
  const next = await serve(), site = await serve((req, res) => { req.resume(); req.on("end", () => res.writeHead(status, { location: `http://site.test:${next.port}/` }).end()); });
  expect(await causeOf(send(`http://site.test:${site.port}/`, body([1], 1).stream))).toMatchObject({ code: "ERR_REDIRECT" });
  expect(await causeOf(send(`http://site.test:${site.port}/`, body([1], 1).stream, { maxRedirects: 5, redirect: "follow" }))).toMatchObject({ code: "ERR_REDIRECT" });
  expect((await send(`http://site.test:${site.port}/`, body([1], 1).stream, { redirect: "manual" })).status).toBe(status);
  expect(next.hits).toBe(0);
});

it("gives up on a body that stops coming, on a side that stops taking it, and on an answer that never comes", async () => {
  const site = await serve(), stuck = body([1, never], 2, { idleMs: 100 });
  expect(await causeOf(send(`http://site.test:${site.port}/`, stuck.stream))).toMatchObject({ code: "ERR_IDLE_TIMEOUT" });
  await vi.waitFor(() => expect(site.cut).toBe(true));
  const deaf = await serve(() => {}), big = body(Array.from({ length: 64 }, () => MB), 64 * MB, { idleMs: 200 });
  expect(await causeOf(send(`http://site.test:${deaf.port}/`, big.stream))).toMatchObject({ code: "ERR_IDLE_TIMEOUT" });
  expect(big.told).toMatchObject({ released: true });
  const mute = await serve((req) => { req.resume(); });
  expect(await causeOf(send(`http://site.test:${mute.port}/`, body([1], 1, { idleMs: 100 }).stream))).toMatchObject({ code: "ERR_IDLE_TIMEOUT" });
});

it("gives up at the whole time allowed, though every part comes in time", async () => {
  const site = await serve(), { stream, told } = body([], 1_000, { idleMs: 5_000, totalMs: 300 });
  const slow: StreamedBody = { ...stream, async *read() { try { for (;;) { await new Promise((resolve) => setTimeout(resolve, 20)); yield new Uint8Array(1); } } finally { told.released = true; } } };
  expect(await causeOf(send(`http://site.test:${site.port}/`, slow))).toMatchObject({ code: "ERR_TOTAL_TIMEOUT" });
  await vi.waitFor(() => expect(told.released).toBe(true));
});

it("counts the whole time to the end of the answer", async () => {
  const site = await serve((req, res) => { req.resume(); res.writeHead(200); res.write("a"); });
  const response = await send(`http://site.test:${site.port}/`, body([1], 1, { totalMs: 300 }).stream);
  await expect(response.text()).rejects.toThrow();
});

it("counts the name's lookup in the whole time", async () => {
  const { stream, told } = body([1], 1, { totalMs: 100 });
  expect(await causeOf(send("http://site.test/", stream, {}, () => new Promise(() => {})))).toMatchObject({ code: "ERR_TOTAL_TIMEOUT" });
  expect(told.started).toBe(0);
});

it("stops when the caller's signal aborts, with its reason", async () => {
  const site = await serve(), stop = new AbortController(), { stream } = body([1, never], 2);
  const sending = send(`http://site.test:${site.port}/`, stream, { signal: stop.signal });
  await vi.waitFor(() => expect(site.bytes).toBe(1));
  stop.abort();
  await expect(sending).rejects.toMatchObject({ name: "AbortError" });
  await vi.waitFor(() => expect(site.cut).toBe(true));
});

it("gives an answer that comes before the body is through, and reads no more of the body", async () => {
  const site = await serve((_req, res) => { res.writeHead(413).end("too large"); });
  const { stream, told } = body(Array.from({ length: 64 }, () => MB), 64 * MB);
  const response = await send(`http://site.test:${site.port}/`, stream);
  expect([response.status, await response.text()]).toEqual([413, "too large"]);
  await vi.waitFor(() => expect(told.released).toBe(true));
  expect(told.read).toBeLessThan(64);
});
