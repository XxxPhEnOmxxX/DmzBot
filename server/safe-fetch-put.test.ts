import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, expect, it } from "vitest";

import { FIXED_BLOCK_CODE, serverFetch } from "./safe-fetch.ts";

let site: Server;
let port = 0;
let hits = 0;
beforeAll(async () => {
  site = createServer((req, res) => { hits++; req.resume(); res.end(); });
  await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  port = (site.address() as { port: number }).port;
});
afterAll(() => new Promise<void>((resolve) => site.close(() => resolve())));

// The upload of a bot's file to a connected app is a PUT made with serverFetch(): in server mode a link on this machine is
// refused before anything leaves, and in local mode the same link is reached.
it("refuses a PUT to loopback in server mode, and sends nothing", async () => {
  const put = serverFetch({ DMZ_MODE: "server" });
  const error = await put(`http://127.0.0.1:${port}/upload/1`, { method: "PUT", body: new Uint8Array([1, 2, 3]), redirect: "error" }).then(() => null, (e) => e);
  expect(error).toBeInstanceOf(TypeError);
  expect(error.cause.code).toBe(FIXED_BLOCK_CODE);
  expect(hits).toBe(0);
});

it("reaches the same link in local mode", async () => {
  const response = await serverFetch({})(`http://127.0.0.1:${port}/upload/1`, { method: "PUT", body: new Uint8Array([1]) });
  expect(response.ok).toBe(true);
  expect(hits).toBe(1);
});
