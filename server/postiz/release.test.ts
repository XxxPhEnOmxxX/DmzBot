// The `apps` list of released internal addresses opens server mode's fixed blocks for the `postiz` entry the Apps card
// manages and for nothing else (ADR 0012, 5.5 to 5.7). The fake Postiz listens on loopback, which the blocks close.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { brokeredServer } from "../bot-box/broker-probe.ts";
import { brokerRemoteMcp, forgetBrokeredMcp, MCP_CALL_CHECK } from "../bot-box/broker-mcp.ts";
import { openCredentialBroker, type CredentialBroker } from "../bot-box/broker.ts";
import type { AppConfig } from "../config.ts";
import type { McpServerSpec } from "../contracts.ts";
import { setReleaseSource, type InternalAddress } from "../internal-addresses.ts";
import { AppConnections } from "../mcp-app-connections.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { probeMcpServer } from "../mcp-probe.ts";
import { connectorFetch, createSafeFetch, safeFetch } from "../safe-fetch.ts";
import { FAKE_POSTIZ_KEY, startFakePostiz, type FakePostiz } from "../testing/fake-postiz.ts";
import { mcpConnector, setPostizReleaseConfig } from "./release.ts";
import { createPostiz } from "./service.ts";

let fake: FakePostiz;
let dir: string;
let cfg: Pick<AppConfig, "postiz" | "mcpServers">;
let entries: InternalAddress[];
const servers: Server[] = [];
const env = { ...process.env };

const portOf = (url: string) => Number(new URL(url).port);
const released = (port: number, over: Partial<InternalAddress> = {}): InternalAddress =>
  ({ use: "apps", scheme: "http", host: "127.0.0.1", port, addresses: ["127.0.0.1"], ...over });
const remote = (url: string, headers: Record<string, string> = {}) => ({ type: "http" as const, url, headers, enabled: true });
const keyUrl = () => `${fake.url}/mcp`;
const bearer = { Authorization: `Bearer ${FAKE_POSTIZ_KEY}` };
/** What the card saves for a Postiz of the company's own with a key. */
const managed = () => ({ postiz: { key: FAKE_POSTIZ_KEY, url: fake.url }, mcpServers: { postiz: remote(keyUrl()) } });

async function listen(handler: Parameters<typeof createServer>[1]): Promise<number> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as { port: number }).port;
}

beforeAll(async () => { fake = await startFakePostiz(); });
afterAll(async () => { await fake.close(); });
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-release-"));
  cfg = managed();
  entries = [released(portOf(fake.url))];
  setReleaseSource({ entries: () => entries, ownPort: () => false });
  setPostizReleaseConfig(() => cfg);
});
afterEach(async () => {
  setReleaseSource(null);
  setPostizReleaseConfig(null);
  forgetBrokeredMcp();
  process.env = { ...env };
  for (const server of servers.splice(0)) await new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); });
  rmSync(dir, { recursive: true, force: true });
});

describe("who the connector is", () => {
  it("is on the `apps` list only for the postiz entry the card manages", () => {
    expect([mcpConnector("postiz")?.use, mcpConnector("postiz")?.()]).toEqual(["apps", keyUrl()]);
    cfg = { mcpServers: {} };
    expect([mcpConnector("postiz")?.use, mcpConnector("postiz")?.()]).toEqual(["apps", null]);
  });

  it("is on the `mcp` list for every other URL server the company configured, at the address it has now", () => {
    expect(mcpConnector("meu-postiz")).toBeUndefined();
    cfg = { mcpServers: { erp: remote("http://10.0.0.5:8090/mcp"), files: { command: "npx", args: [], env: {}, enabled: true }, postiz: remote(keyUrl(), { "x-api-key": "typed-by-hand" }) } };
    const erp = mcpConnector("erp")!;
    expect([erp.use, erp()]).toEqual(["mcp", "http://10.0.0.5:8090/mcp"]);
    expect([mcpConnector("postiz")?.use, mcpConnector("postiz")?.()]).toEqual(["mcp", keyUrl()]);
    expect(mcpConnector("files")).toBeUndefined();
    cfg = { mcpServers: {} };
    expect(erp()).toBeNull();
  });

  it("stops being an `apps` one, or an `mcp` one, when the entry changes hands", () => {
    const apps = mcpConnector("postiz")!;
    cfg = { mcpServers: { postiz: remote(keyUrl(), { "x-api-key": "typed-by-hand" }) } };
    expect(apps()).toBeNull();
    const byHand = mcpConnector("postiz")!;
    cfg = managed();
    expect(byHand()).toBeNull();
  });
});

describe("a company server's address released for `mcp`", () => {
  const blocked = { cause: { code: "DMZ_FIXED_BLOCK" } };
  const get = (url: string, name = "erp") => connectorFetch(mcpConnector(name))(url);

  it("is reached only by that server's requests, and only while it is on the `mcp` list", async () => {
    const port = await listen((_req, res) => res.end("ok"));
    const url = `http://127.0.0.1:${port}/mcp`;
    cfg = { mcpServers: { erp: remote(url) } };
    entries = [released(port, { use: "apps" })];
    await expect(get(url)).rejects.toMatchObject(blocked);
    entries = [released(port, { use: "poll" })];
    await expect(get(url)).rejects.toMatchObject(blocked);
    entries = [released(port, { use: "mcp" })];
    expect(await (await get(url)).text()).toBe("ok");
    await expect(safeFetch(url)).rejects.toMatchObject(blocked);
    await expect(get(url, "outro")).rejects.toMatchObject(blocked);
    // The managed Postiz never takes the `mcp` list.
    cfg = { postiz: { url: `http://127.0.0.1:${port}` }, mcpServers: { postiz: remote(url) } };
    await expect(get(url, "postiz")).rejects.toMatchObject(blocked);
  });

  it("opens no other address, not even by a redirect to another released one", async () => {
    let hits = 0;
    const other = await listen((_req, res) => { hits += 1; res.end("other"); });
    const port = await listen((_req, res) => res.writeHead(307, { location: `http://127.0.0.1:${other}/` }).end());
    cfg = { mcpServers: { erp: remote(`http://127.0.0.1:${port}/mcp`) } };
    entries = [released(port, { use: "mcp" }), released(other, { use: "mcp" })];
    await expect(get(`http://127.0.0.1:${port}/mcp`)).rejects.toMatchObject(blocked);
    await expect(get(`http://127.0.0.1:${other}/mcp`)).rejects.toMatchObject(blocked);
    expect(hits).toBe(0);
  });
});

describe("safeFetch", () => {
  const get = (url: string, name = "postiz") => connectorFetch(mcpConnector(name))(url, { headers: bearer });
  const blocked = { cause: { code: "DMZ_FIXED_BLOCK" } };

  it("reaches the released Postiz only when the request is marked with its connector", async () => {
    expect((await get(keyUrl())).status).toBeLessThan(500);
    await expect(safeFetch(keyUrl())).rejects.toMatchObject(blocked);
    // Another server, or a person's own, pointing at the very same address.
    await expect(get(keyUrl(), "meu-postiz")).rejects.toMatchObject(blocked);
  });

  it("needs an `apps` entry, and the next call after it goes is refused", async () => {
    entries = [released(portOf(fake.url), { use: "browser" })];
    await expect(get(keyUrl())).rejects.toMatchObject(blocked);
    entries = [released(portOf(fake.url))];
    const mark = connectorFetch(mcpConnector("postiz"));
    expect((await mark(keyUrl())).status).toBeLessThan(500);
    entries = [];
    await expect(mark(keyUrl())).rejects.toMatchObject(blocked);
    entries = [released(portOf(fake.url))];
    cfg = { mcpServers: {} };
    await expect(mark(keyUrl())).rejects.toMatchObject(blocked);
  });

  it("checks every redirect again, and opens only the connector's own scheme, host and port", async () => {
    let hits = 0;
    const other = await listen((_req, res) => { hits += 1; res.end("other"); });
    let location = `http://127.0.0.1:${other}/`;
    const first = await listen((req, res) => { if (req.url === "/mcp") res.writeHead(307, { location }).end(); else res.end("same"); });
    cfg = { postiz: { url: `http://127.0.0.1:${first}` }, mcpServers: { postiz: remote(`http://127.0.0.1:${first}/mcp`) } };
    // Both ports are released: the other one still isn't Postiz's.
    entries = [released(first), released(other), released(first, { host: "localhost", addresses: ["127.0.0.1", "::1"] })];
    await expect(get(`http://127.0.0.1:${first}/mcp`)).rejects.toMatchObject(blocked);
    location = `http://localhost:${first}/next`;
    await expect(get(`http://127.0.0.1:${first}/mcp`)).rejects.toMatchObject(blocked);
    expect(hits).toBe(0);
    location = "/next";
    expect(await (await get(`http://127.0.0.1:${first}/mcp`)).text()).toBe("same");
  });

  it("refuses a name that now resolves to an address that was not saved", async () => {
    const port = await listen((_req, res) => res.end("ok"));
    cfg = { postiz: { url: `https://postiz.internal:${port}` }, mcpServers: { postiz: remote(`https://postiz.internal:${port}/mcp`) } };
    entries = [released(port, { scheme: "https", host: "postiz.internal" })];
    let address = "127.0.0.2";
    const fetchIt = createSafeFetch({ resolve: async () => [{ address, family: 4 }] });
    const call = () => fetchIt(`https://postiz.internal:${port}/mcp`, { connector: mcpConnector("postiz") });
    await expect(call()).rejects.toMatchObject(blocked);
    // The saved address passes the blocks: what fails then is TLS against a plain http listener.
    address = "127.0.0.1";
    await expect(call()).rejects.not.toMatchObject(blocked);
  });
});

describe("the Apps card", () => {
  const card = () => {
    const oauth = new McpOAuthManager({ file: join(dir, "mcp-oauth.json") });
    return createPostiz({
      cfg: () => cfg, mcpOAuth: oauth,
      persistMcpServers: (next) => { cfg = { ...cfg, mcpServers: next as AppConfig["mcpServers"] }; },
      mcpConfigBusy: { get: () => false, set: () => {} }, mcpPolicyRefusal: () => undefined,
      team: { team: null, scopes: { scope: () => "team", recorded: () => true, set: () => {} }, forgetServer: () => {} },
      loopback: true,
    });
  };

  it("checks a key at a released address before anything is saved, and again later", async () => {
    cfg = { mcpServers: {} };
    expect(await card().checkKey(fake.url, FAKE_POSTIZ_KEY)).toEqual({ ok: true, tools: 4 });
    cfg = managed();
    expect(await card().recheck()).toMatchObject({ state: "connected", tools: 4 });
    entries = [];
    expect(await card().checkKey(fake.url, FAKE_POSTIZ_KEY)).toMatchObject({ ok: false, code: "unreachable" });
  });
});

describe("the MCP screen, the app catalog and the sign-in", () => {
  it("probes the managed entry, and no other entry at that address", async () => {
    const target = remote(keyUrl(), bearer);
    expect(await probeMcpServer(target, undefined, undefined, { connector: mcpConnector("postiz") })).toMatchObject({ ok: true });
    expect(await probeMcpServer(target, undefined, undefined, { connector: mcpConnector("meu-postiz") })).toMatchObject({ ok: false, reason: "unreachable" });
  });

  it("opens the app connection by the server's name", async () => {
    const connections = new AppConnections({});
    const signal = AbortSignal.timeout(5_000);
    await expect(connections.tools("meu-postiz", remote(keyUrl(), bearer), signal, false)).rejects.toThrow();
    expect(await connections.tools("postiz", remote(keyUrl(), bearer), signal, false)).toHaveLength(4);
    connections.closeAll();
  });

  it("signs in against the released server, discovery, registration and token included", async () => {
    process.env.DMZ_POSTIZ_CLOUD_URL = fake.url;
    const url = `${fake.url}/mcp-oauth-dynamic`;
    cfg = { mcpServers: { postiz: remote(url) } };
    const oauth = new McpOAuthManager({ file: join(dir, "mcp-oauth.json") });
    try {
      await expect(oauth.start("meu-postiz", url)).rejects.toThrow();
      const started = await oauth.start("postiz", url);
      const redirect = (await fetch(started.authorizationUrl!, { redirect: "manual" })).headers.get("location")!;
      expect(await oauth.completeCallback("postiz", started.flowId, redirect)).toMatchObject({ phase: "succeeded" });
    } finally {
      oauth.dispose();
    }
  });
});

describe("the credential broker", () => {
  let broker: CredentialBroker;
  beforeEach(async () => {
    broker = await openCredentialBroker({ socketPath: join(dir, "b.sock"), fixedBlocks: true });
  });
  afterEach(async () => { await broker.close(); });

  const ask = (path: string) => new Promise<number>((resolve, reject) => {
    const req = request({ socketPath: broker.socketPath, path, method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" } }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); });
    req.on("error", reject);
    req.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }));
  });
  const box = () => ({ port: 4_000, mintForThread: broker.mintForThread, touchThread: broker.touchThread, revoke: broker.revoke, revokeThread: broker.revokeThread, lookup: broker.lookup });
  const turn = { botId: "bot-a", threadId: "thread-a" };
  const paths = (custom: Record<string, McpServerSpec>) => Object.fromEntries(
    Object.entries(brokerRemoteMcp(custom, turn, box() as never)).map(([name, spec]) => [name, new URL((spec as { url: string }).url).pathname]));

  it("forwards a turn's postiz grant, and no other grant to the same address", async () => {
    const at = paths({ postiz: remote(keyUrl(), bearer), "meu-postiz": remote(keyUrl(), bearer) });
    expect(await ask(at.postiz!)).toBe(200);
    expect(await ask(at["meu-postiz"]!)).toBe(403);
    entries = [];
    expect(await ask(at.postiz!)).toBe(403);
  });

  it("forwards a person's own login or key for the managed Postiz, under its per-call check", async () => {
    const own = Object.assign(remote(keyUrl(), bearer), { [MCP_CALL_CHECK]: () => true });
    expect(await ask(paths({ postiz: own }).postiz!)).toBe(200);
  });

  it("opens the Test grant by the server's name", async () => {
    for (const [name, status] of [["postiz", 200], ["meu-postiz", 403]] as const) {
      const brokered = brokeredServer({ broker: { ...box(), port: 4_000 } as never, socketPath: broker.socketPath }, name, remote(keyUrl(), bearer));
      expect(await ask(new URL(brokered.url).pathname)).toBe(status);
      await brokered.done();
    }
  });

  it("forwards a company server's grant under each person's own key, only at the configured address", async () => {
    const port = await listen((_req, res) => res.end("{}"));
    const other = await listen((_req, res) => res.end("{}"));
    cfg = { mcpServers: { erp: remote(`http://127.0.0.1:${port}/mcp`) } };
    entries = [released(port, { use: "mcp" }), released(other, { use: "mcp" })];
    const own = (url: string) => Object.assign(remote(url, bearer), { [MCP_CALL_CHECK]: () => true });
    expect(await ask(paths({ erp: own(`http://127.0.0.1:${port}/mcp`) }).erp!)).toBe(200);
    // A person who points the same name somewhere else takes no mark with it, released as that address is for another.
    expect(await ask(paths({ erp: own(`http://127.0.0.1:${other}/mcp`) }).erp!)).toBe(403);
    expect(await ask(paths({ meu: own(`http://127.0.0.1:${port}/mcp`) }).meu!)).toBe(403);
  });
});
