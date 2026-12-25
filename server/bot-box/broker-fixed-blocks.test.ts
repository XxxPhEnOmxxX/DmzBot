// The credential broker in server mode: the upstream a grant names is resolved, every address checked against the fixed
// blocks, and the connection made to the checked address, so a recorded address on loopback, a private network or the
// metadata service is never reached through the broker. Runs everywhere: a named pipe stands in for the unix socket on
// Windows.
import { createServer, request, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { setReleaseSource, type InternalAddress } from "../internal-addresses.ts";
import { openCredentialBroker, type CredentialBroker } from "./broker.ts";
import { boxRefusal } from "./egress-gate.ts";
import { isFixedBlock } from "../safe-fetch.ts";

const KEY = "sk-test-0123456789abcdef";

function call(socketPath: string, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, path, method: "GET" }, (res) => {
      let text = "";
      res.on("data", (chunk) => { text += chunk; });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text }));
    });
    req.on("error", reject);
    req.end();
  });
}

const socketPathIn = (dir: string) => (process.platform === "win32" ? `\\\\.\\pipe\\dmz-broker-${process.pid}-${Math.random().toString(36).slice(2)}` : join(dir, "b.sock"));

describe("the credential broker under the fixed blocks (server mode)", () => {
  let upstream: Server | undefined, broker: CredentialBroker | undefined, dir: string | undefined;
  const seen: Array<{ url: string; host: string | undefined; key: string | string[] | undefined }> = [];
  afterEach(async () => {
    await broker?.close();
    if (upstream) await new Promise<void>((resolve) => upstream!.close(() => resolve()));
    if (dir) rmSync(dir, { recursive: true, force: true });
    upstream = broker = dir = undefined;
    seen.length = 0;
  });

  async function start(options: Omit<Parameters<typeof openCredentialBroker>[0], "socketPath">): Promise<number> {
    upstream = createServer((req, res) => {
      seen.push({ url: req.url ?? "", host: req.headers.host, key: req.headers["x-api-key"] });
      res.end("upstream");
    });
    await new Promise<void>((resolve) => upstream!.listen(0, "127.0.0.1", resolve));
    dir = mkdtempSync(join(tmpdir(), "dmz-broker-"));
    broker = await openCredentialBroker({ socketPath: socketPathIn(dir), ...options });
    return (upstream.address() as { port: number }).port;
  }

  const grant = (upstreamUrl: string) => broker!.mintForProcess({ botId: "bot-a", grants: { provider: { upstream: upstreamUrl, headers: { "x-api-key": KEY } } } }).token;

  it.each([
    ["IPv4 loopback", (port: number) => `http://127.0.0.1:${port}/v1`],
    ["IPv6 loopback", (port: number) => `http://[::1]:${port}/v1`],
    ["localhost", (port: number) => `http://localhost:${port}/v1`],
    ["a private address", () => "http://10.0.0.5/v1"],
    ["the metadata service", () => "http://169.254.169.254/latest"],
    ["an IPv4-mapped private address", () => "http://[::ffff:192.168.1.1]/v1"],
  ])("refuses a grant whose recorded upstream is %s, and sends nothing", async (_label, upstreamOf) => {
    const port = await start({ fixedBlocks: true });
    const answer = await call(broker!.socketPath, `/b/${grant(upstreamOf(port))}/provider/messages`);
    expect(answer).toEqual({ status: 403, body: JSON.stringify({ error: "blocked_upstream" }) });
    expect(seen).toEqual([]);
    expect(broker!.stats()).toMatchObject({ forwarded: 0, refused: 1 });
  });

  it("refuses a name that resolves to one public and one blocked address", async () => {
    await start({ fixedBlocks: true, resolve: async () => [{ address: "93.184.215.14", family: 4 }, { address: "10.0.0.9", family: 4 }] });
    expect((await call(broker!.socketPath, `/b/${grant("https://api.provider.test/v1")}/provider/messages`)).status).toBe(403);
  });

  it("answers 502 for a name that resolves nowhere", async () => {
    await start({ fixedBlocks: true, resolve: async () => [] });
    expect(await call(broker!.socketPath, `/b/${grant("https://nowhere.provider.test/v1")}/provider/messages`)).toEqual({ status: 502, body: JSON.stringify({ error: "upstream_unreachable" }) });
  });

  it("connects to the address it checked: a name that resolves somewhere else afterwards (DNS rebinding) never gets there", async () => {
    const answers = [[{ address: "127.0.0.1", family: 4 }], [{ address: "127.0.0.2", family: 4 }]];
    const asked: string[] = [];
    // The loopback listener stands in for the provider's public host: only this test's classifier calls 127.0.0.1 public.
    const port = await start({
      fixedBlocks: true,
      blocked: (address) => address !== "127.0.0.1",
      resolve: async (host) => { asked.push(host); return answers.shift() ?? []; },
    });
    const token = grant(`http://api.provider.test:${port}/v1`);
    // A name no resolver knows: the request arrives only because the broker connected to the address it checked.
    expect(await call(broker!.socketPath, `/b/${token}/provider/messages`)).toEqual({ status: 200, body: "upstream" });
    expect(seen).toEqual([{ url: "/v1/messages", host: `api.provider.test:${port}`, key: KEY }]);
    expect(asked).toEqual(["api.provider.test"]);
    // The next lookup now says the name is on a blocked address: that request is refused, not sent.
    expect((await call(broker!.socketPath, `/b/${token}/provider/messages`)).status).toBe(403);
    expect(seen).toHaveLength(1);
  });

  it("without fixedBlocks (the box's self-check) a grant on loopback is forwarded", async () => {
    const port = await start({});
    expect(await call(broker!.socketPath, `/b/${grant(`http://127.0.0.1:${port}/v1`)}/provider/messages`)).toEqual({ status: 200, body: "upstream" });
  });
});

describe("a declared internal address", () => {
  /** What an administrator released on the providers list: by default whatever the test declares. */
  let released: (port: number) => readonly InternalAddress[];
  let listed: InternalAddress[] | null;
  const entry = (port: number, host = "model.test", addresses = ["127.0.0.1"]): InternalAddress => ({ use: "provider", scheme: "http", host, port, addresses });
  beforeEach(() => {
    listed = null;
    released = (port) => [entry(port)];
  });
  let upstream: Server | undefined, broker: CredentialBroker | undefined, dir: string | undefined;
  const seen: string[] = [];
  afterEach(async () => {
    await broker?.close();
    if (upstream) await new Promise<void>((resolve) => upstream!.close(() => resolve()));
    if (dir) rmSync(dir, { recursive: true, force: true });
    upstream = broker = dir = undefined;
    seen.length = 0;
    setReleaseSource(null);
  });

  async function start(options: Omit<Parameters<typeof openCredentialBroker>[0], "socketPath" | "fixedBlocks">): Promise<number> {
    upstream = createServer((req, res) => { seen.push(req.url ?? ""); res.end("upstream"); });
    await new Promise<void>((resolve) => upstream!.listen(0, "127.0.0.1", resolve));
    dir = mkdtempSync(join(tmpdir(), "dmz-broker-"));
    broker = await openCredentialBroker({ socketPath: socketPathIn(dir), fixedBlocks: true, ...options });
    const port = (upstream.address() as { port: number }).port;
    setReleaseSource({ entries: () => listed ?? released(port), ownPort: () => false });
    return port;
  }

  const ask = async (upstreamHost: string, upstreamPort: number, internal?: { host: string; port: number }) => {
    const token = broker!.mintForProcess({ grants: { declared: { upstream: `http://${upstreamHost}:${upstreamPort}/v1`, headers: {}, header: "x-api-key", current: async () => KEY, ...(internal ? { internal } : {}) } } }).token;
    return call(broker!.socketPath, `/b/${token}/declared/models`);
  };

  const loopback = async () => [{ address: "127.0.0.1", family: 4 }];

  const NOT_RELEASED = /not released.*Settings → Security → Released internal addresses, under AI providers/;

  it("needs the address released on the providers list, and says where", async () => {
    released = () => [];
    const port = await start({ resolve: loopback });
    const answer = await ask("model.test", port, { host: "model.test", port });
    expect(answer.status).toBe(403);
    expect(JSON.parse(answer.body)).toMatchObject({ type: "error", error: { type: "blocked_upstream", message: expect.stringMatching(NOT_RELEASED) } });
    expect(seen).toHaveLength(0);
  });

  it.each([
    ["on another list", (port: number) => [{ ...entry(port), use: "mcp" as const }]],
    ["for another port", (port: number) => [entry(port + 1)]],
    ["for another scheme", (port: number) => [{ ...entry(port), scheme: "https" as const }]],
    ["when the name resolved elsewhere", (port: number) => [entry(port, "model.test", ["10.0.0.9"])]],
  ])("is not opened by a release %s", async (_label, entries) => {
    released = entries;
    const port = await start({ resolve: loopback });
    expect((await ask("model.test", port, { host: "model.test", port })).status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it("is cut at the next request once the release is withdrawn", async () => {
    const port = await start({ resolve: loopback });
    expect((await ask("model.test", port, { host: "model.test", port })).status).toBe(200);
    listed = [];
    expect((await ask("model.test", port, { host: "model.test", port })).status).toBe(403);
    expect(seen).toHaveLength(1);
  });

  it("is reached at the declared host and port, and nowhere without the declaration", async () => {
    const port = await start({ resolve: loopback });
    expect((await ask("model.test", port, { host: "model.test", port })).status).toBe(200);
    expect(seen).toEqual(["/v1/models"]);
    expect((await ask("model.test", port)).status).toBe(403);
  });

  it("connects to the address it checked: a name that answers differently afterwards never gets there", async () => {
    let asked = 0;
    const port = await start({ resolve: async () => (asked++ === 0 ? [{ address: "127.0.0.1", family: 4 }] : [{ address: "203.0.113.1", family: 4 }]) });
    // model.test has no real name: the connection can only go to the address the check saw.
    expect((await ask("model.test", port, { host: "model.test", port })).status).toBe(200);
    expect(asked).toBe(1);
  });

  it.each([
    ["another port", (port: number) => ({ host: "model.test", port: port + 1 })],
    ["another host", (port: number) => ({ host: "other.test", port })],
  ])("refuses %s than the declared one, and sends nothing", async (_label, internalOf) => {
    const port = await start({ resolve: loopback });
    expect((await ask("model.test", port, internalOf(port))).status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it.each(["169.254.169.254", "fd00:ec2::254", "100.100.100.200", "169.254.1.1", "fe80::1", "0.0.0.0", "::ffff:169.254.169.254", "fdaa::3"])("never opens %s", async (address) => {
    await start({ resolve: async () => [{ address, family: address.includes(":") ? 6 : 4 }] });
    const answer = await ask("model.test", 80, { host: "model.test", port: 80 });
    expect([answer.status, answer.body]).toEqual([403, '{"error":"blocked_upstream"}']);
  });

  it("never opens the server's or the broker's port on this machine", async () => {
    // Filled after the upstream has its port: the broker reads the list at each request.
    const ports: number[] = [];
    ports.push(await start({ resolve: loopback, serverPorts: ports }), 18080);
    for (const closed of ports) expect((await ask("model.test", closed, { host: "model.test", port: closed })).status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it.each([2375, 2376, 2019])("never opens port %s, Docker's and Caddy's admin APIs", async (port) => {
    await start({ resolve: async () => [{ address: "10.0.0.9", family: 4 }] });
    const answer = await ask("model.test", port, { host: "model.test", port });
    expect([answer.status, answer.body]).toEqual([403, '{"error":"blocked_upstream"}']);
  });

  it("is still refused to the box's own shell by the egress gate", () => {
    expect(isFixedBlock("127.0.0.1")).toBe(true);
    expect(boxRefusal({ host: "model.test", port: 8000 }, [{ address: "127.0.0.1", family: 4 }])).not.toBeNull();
  });
});
