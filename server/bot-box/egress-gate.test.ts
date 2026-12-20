import { createServer, request } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { connect, createServer as createNetServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AgentNetwork, AgentNetworkSource } from "../agent-network/policy.ts";
import { BOX_EGRESS_RULES, boxRefusal, openBoxEgressGate, type BoxEgressGate } from "./egress-gate.ts";

const PUBLIC = { address: "203.0.113.7", family: 4 };

function connectVia(socketPath: string, target: string): Promise<{ status: string; blocked: string | null }> {
  return new Promise((resolve, reject) => {
    const socket = connect(socketPath, () => socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("latin1");
      if (!buffer.includes("\r\n\r\n")) return;
      socket.destroy();
      resolve({ status: /^HTTP\/1\.1 (\d{3})/.exec(buffer)?.[1] ?? "malformed", blocked: /X-Dmz-Blocked: (\S+)/.exec(buffer)?.[1] ?? null });
    });
    socket.once("error", reject);
  });
}

function getVia(socketPath: string, url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, path: url, method: "GET", headers: { host: new URL(url).host } }, (res) => {
      let body = "";
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

function sendGet(socketPath: string, url: string): Socket {
  const socket = connect(socketPath, () => socket.write(`GET ${url} HTTP/1.1\r\nHost: ${new URL(url).host}\r\n\r\n`));
  socket.on("error", () => {});
  return socket;
}

// The box runs only on a Linux Cloud home (detect.ts says "not-linux" anywhere else): its egress gate listens on a
// unix socket, which Windows refuses at a file path (EACCES).
const linuxBox = describe.skipIf(process.platform === "win32");

linuxBox("the box's egress gate", () => {
  const cleanup: Array<() => Promise<void> | void> = [];
  afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });

  async function gate(options: Partial<Parameters<typeof openBoxEgressGate>[0]> = {}): Promise<BoxEgressGate> {
    const dir = mkdtempSync(join(tmpdir(), "dmz-egress-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const opened = await openBoxEgressGate({ socketPath: join(dir, "e.sock"), ...options });
    cleanup.push(() => opened.close());
    return opened;
  }

  it("refuses this machine, the local network, link-local, the metadata service and reserved addresses by their resolved addresses", async () => {
    const refused: string[] = [];
    const opened = await gate({ resolve: async (host) => [{ address: host, family: 4 }], onRefusal: (_target, reason) => refused.push(reason) });
    expect(await connectVia(opened.socketPath, "127.0.0.1:8799")).toEqual({ status: "403", blocked: "this-computer" });
    expect(await connectVia(opened.socketPath, "10.0.0.5:443")).toEqual({ status: "403", blocked: "local-network" });
    expect(await connectVia(opened.socketPath, "192.168.1.1:80")).toEqual({ status: "403", blocked: "local-network" });
    expect(await connectVia(opened.socketPath, "169.254.169.254:80")).toEqual({ status: "403", blocked: "metadata" });
    expect(await connectVia(opened.socketPath, "0.0.0.0:80")).toEqual({ status: "403", blocked: "reserved" });
    expect(refused).toEqual(["this-computer", "local-network", "local-network", "metadata", "reserved"]);
    expect(opened.refused).toBe(5);
  });

  it("a public name that resolves to a private address is refused too (rebinding), and a name that resolves nowhere is 502", async () => {
    const opened = await gate({ resolve: async (host) => host === "evil.example" ? [PUBLIC, { address: "127.0.0.1", family: 4 }] : [] });
    expect((await connectVia(opened.socketPath, "evil.example:443")).status).toBe("403");
    expect((await connectVia(opened.socketPath, "nowhere.example:443")).status).toBe("502");
  });

  it("lets a public destination through, and only to the address it checked", async () => {
    // A loopback listener stands in for the public host: the resolver says it is public, and the gate connects to the checked address.
    const upstream = createServer((req, res) => res.end(`served ${req.url}`));
    await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    cleanup.push(() => new Promise<void>((resolve) => upstream.close(() => resolve())));
    const port = (upstream.address() as { port: number }).port;
    const opened = await gate({ resolve: async () => [{ address: "127.0.0.1", family: 4 }], decide: async () => null });
    expect((await connectVia(opened.socketPath, `example.com:${port}`)).status).toBe("200");
    expect(await getVia(opened.socketPath, `http://example.com:${port}/page`)).toEqual({ status: 200, body: "served /page" });
    expect(opened.refused).toBe(0);
  });

  it("a CONNECT whose first address cannot be reached goes on to the next checked address", async () => {
    const upstream = createServer((_req, res) => res.end("ok"));
    await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    cleanup.push(() => new Promise<void>((resolve) => upstream.close(() => resolve())));
    const port = (upstream.address() as { port: number }).port;
    // Nothing listens on the IPv6 loopback at this port, so the first attempt fails and the IPv4 one answers.
    const opened = await gate({ resolve: async () => [{ address: "::1", family: 6 }, { address: "127.0.0.1", family: 4 }], decide: async () => null });
    expect((await connectVia(opened.socketPath, `example.com:${port}`)).status).toBe("200");
  });

  it("a CONNECT to a destination that never answers gets a 502 at the time limit instead of waiting on", async () => {
    // 192.0.2.1 is a documentation address: packets to it are dropped, or refused at once where there is no route.
    const opened = await gate({ resolve: async () => [{ address: "192.0.2.1", family: 4 }], decide: async () => null, connectTimeoutMs: 300 });
    const started = Date.now();
    expect((await connectVia(opened.socketPath, "example.com:443")).status).toBe("502");
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  /** A loopback listener standing in for a public host that never answers, noting each connection, each request and when it ended. */
  async function stalledUpstream() {
    const requests: Array<{ url: string; closed: boolean }> = [];
    let connections = 0;
    const upstream = createServer((req) => {
      const seen = { url: req.url ?? "", closed: false };
      requests.push(seen);
      req.socket.on("close", () => { seen.closed = true; });
    });
    upstream.on("connection", () => { connections += 1; });
    await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    cleanup.push(() => new Promise<void>((resolve) => { upstream.closeAllConnections(); upstream.close(() => resolve()); }));
    return { requests, connections: () => connections, url: `http://example.com:${(upstream.address() as { port: number }).port}/slow` };
  }

  it("sends nothing upstream for a plain HTTP client that left while its name resolved", async () => {
    const { connections, url } = await stalledUpstream();
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let asked!: () => void;
    const resolving = new Promise<void>((resolve) => { asked = resolve; });
    const opened = await gate({ resolve: async () => { asked(); await released; return [{ address: "127.0.0.1", family: 4 }]; }, decide: async () => null });
    const client = sendGet(opened.socketPath, url);
    await resolving;
    client.destroy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(connections()).toBe(0);
  });

  it("ends the upstream request of a plain HTTP client that left, and every one still open when the gate closes", async () => {
    const { requests, url } = await stalledUpstream();
    const opened = await gate({ resolve: async () => [{ address: "127.0.0.1", family: 4 }], decide: async () => null });
    const leaving = sendGet(opened.socketPath, url);
    await expect.poll(() => requests.length).toBe(1);
    leaving.destroy();
    await expect.poll(() => requests[0]!.closed).toBe(true);
    sendGet(opened.socketPath, url);
    await expect.poll(() => requests.length).toBe(2);
    await opened.close();
    await expect.poll(() => requests[1]!.closed).toBe(true);
  });

  it("with the real policy a public address passes the decision and a loopback one does not", async () => {
    expect(await boxRefusal({ host: "example.com", port: 443 }, [PUBLIC])).toBeNull();
    expect(await boxRefusal({ host: "localhost", port: 8799 }, [{ address: "127.0.0.1", family: 4 }])).toBe("this-computer");
    expect(await boxRefusal({ host: "x", port: 443 }, [{ address: "fd12::1", family: 6 }])).toBe("local-network");
    expect(BOX_EGRESS_RULES.host).toBe("server");
    expect(await BOX_EGRESS_RULES.botPort(3000)).toBe(false);
    expect(BOX_EGRESS_RULES.allowed("10.0.0.1", 443)).toBe(false);
  });

  it("routes and checks a CONNECT host as the address a resolver would reach, as the plain-HTTP path does", async () => {
    const routed: string[] = [], resolved: string[] = [];
    const opened = await gate({ upstream: (target) => { routed.push(target.host); return null; }, resolve: async (host) => { resolved.push(host); return []; } });
    for (const target of ["10.10.010.5:443", "0x0a.10.10.5:443", "10.10.10.05:443", "10.10.10.5.:443", "SnipeIT.Corp:443", "[::1]:443"]) {
      expect((await connectVia(opened.socketPath, target)).status, target).toBe("502");
    }
    expect(routed).toEqual(["10.10.8.5", "10.10.10.5", "10.10.10.5", "10.10.10.5", "snipeit.corp", "::1"]);
    expect(resolved).toEqual(routed);
    for (const target of ["a/b.corp:443", "user@snipeit.corp:443", "10.10.10.256:443"]) expect((await connectVia(opened.socketPath, target)).status, target).toBe("400");
    expect(routed).toHaveLength(6);
  });

  it("refuses a CONNECT it cannot parse and a non-absolute request", async () => {
    const opened = await gate();
    expect((await connectVia(opened.socketPath, "no-port")).status).toBe("400");
    const answer = await new Promise<number>((resolve, reject) => {
      const req = request({ socketPath: opened.socketPath, path: "/relative", method: "GET" }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
      req.on("error", reject);
      req.end();
    });
    expect(answer).toBe(400);
  });
});

/** Where a gate listens in a test that runs everywhere: a unix socket, or a named pipe on Windows. */
function anySocketPath(dir: string, name: string): string {
  return process.platform === "win32" ? `\\\\.\\pipe\\dmz-${name}-${process.pid}-${Math.random().toString(36).slice(2)}` : join(dir, `${name}.sock`);
}

describe("the box's egress gate in server mode (fixed blocks)", () => {
  const cleanup: Array<() => Promise<void> | void> = [];
  afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });

  async function gate(options: Partial<Parameters<typeof openBoxEgressGate>[0]> = {}): Promise<BoxEgressGate> {
    const dir = mkdtempSync(join(tmpdir(), "dmz-egress-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const opened = await openBoxEgressGate({ socketPath: anySocketPath(dir, "e"), ...options });
    cleanup.push(() => opened.close());
    return opened;
  }

  it("refuses every address outside the public internet even when the caller's decision lets everything through", async () => {
    const refused: string[] = [];
    const opened = await gate({ fixedBlocks: true, decide: async () => null, resolve: async (host) => [{ address: host, family: host.includes(":") ? 6 : 4 }], onRefusal: (_target, reason) => refused.push(reason) });
    for (const target of ["127.0.0.1:3000", "[::1]:3000", "10.0.0.5:443", "192.168.1.1:80", "169.254.169.254:80", "[fd00:ec2::254]:80", "0.0.0.0:80", "[::ffff:10.0.0.1]:80"]) {
      expect((await connectVia(opened.socketPath, target)).status, target).toBe("403");
    }
    expect((await getVia(opened.socketPath, "http://10.0.0.5/page")).status).toBe(403);
    expect(refused).toHaveLength(9);
  });

  it("refuses a name that resolves to one public and one blocked address", async () => {
    const opened = await gate({ fixedBlocks: true, decide: async () => null, resolve: async () => [PUBLIC, { address: "10.0.0.9", family: 4 }] });
    expect((await connectVia(opened.socketPath, "mixed.example:443")).status).toBe("403");
  });

  it("never asks the network connectors: a site an admin listed goes out under the fixed blocks like any other", async () => {
    let asked = 0;
    const connector = { name: "office", open: async () => { asked += 1; return { gone: true } as const; } };
    const opened = await gate({ fixedBlocks: true, upstream: () => { asked += 1; return connector as never; }, resolve: async () => [{ address: "10.0.0.5", family: 4 }] });
    expect((await connectVia(opened.socketPath, "intranet.example:443")).status).toBe("403");
    expect((await getVia(opened.socketPath, "http://intranet.example/wiki")).status).toBe(403);
    expect(asked).toBe(0);
  });

  it("still reaches a public destination, at the address it checked", async () => {
    const upstream = createServer((req, res) => res.end(`served ${req.url}`));
    await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    cleanup.push(() => new Promise<void>((resolve) => upstream.close(() => resolve())));
    const port = (upstream.address() as { port: number }).port;
    // The loopback listener stands in for a public host: only this test's classifier calls its address public.
    const opened = await gate({ fixedBlocks: true, blocked: (address) => address !== "127.0.0.1", decide: async () => null, resolve: async () => [{ address: "127.0.0.1", family: 4 }] });
    expect(await getVia(opened.socketPath, `http://example.com:${port}/page`)).toEqual({ status: 200, body: "served /page" });
    expect((await connectVia(opened.socketPath, `example.com:${port}`)).status).toBe("200");
  });
});

describe("the box's egress gate under the agents' network policy (server mode)", () => {
  const cleanup: Array<() => Promise<void> | void> = [];
  afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); vi.restoreAllMocks(); });

  const TOKEN = `dmz_t0_${"a1".repeat(24)}`, SHARED = `dmz_t0_${"b2".repeat(24)}`;
  const basic = (token: string) => `Basic ${Buffer.from(`dmz:${token}`).toString("base64")}`;
  const identities: Record<string, { botId: string | null; threadId: string | null }> = { [TOKEN]: { botId: "bot-a", threadId: "thread-1" }, [SHARED]: { botId: "bot-a", threadId: null } };

  /** A raw TCP upstream on loopback that keeps every byte it receives; the gate's own classifier calls it public. */
  async function upstreams() {
    const received: string[] = [];
    const raw = createNetServer((socket) => { socket.on("data", (chunk) => received.push(chunk.toString("latin1"))); socket.on("error", () => {}); });
    await new Promise<void>((resolve) => raw.listen(0, "127.0.0.1", resolve));
    cleanup.push(() => new Promise<void>((resolve) => raw.close(() => resolve())));
    const http = createServer((req, res) => res.end(JSON.stringify({ url: req.url, proxyAuthorization: req.headers["proxy-authorization"] ?? null })));
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    cleanup.push(() => new Promise<void>((resolve) => http.close(() => resolve())));
    return { received, rawPort: (raw.address() as AddressInfo).port, httpPort: (http.address() as AddressInfo).port };
  }

  function network(policy: () => AgentNetwork, botAllow: Record<string, string[]> = {}) {
    const recorded: unknown[] = [], denied: unknown[] = [], personAsked: string[] = [];
    const source: AgentNetworkSource = { policy, botAllow: (bot) => botAllow[bot], record: (entry) => recorded.push(entry), denied: (entry) => denied.push(entry) };
    return { recorded, denied, personAsked, value: { source, personOf: (threadId: string) => { personAsked.push(threadId); return threadId === "thread-1" ? "p_ana" : null; } } };
  }

  async function gate(options: Partial<Parameters<typeof openBoxEgressGate>[0]>): Promise<{ opened: BoxEgressGate; refusals: string[]; resolved: string[] }> {
    const dir = mkdtempSync(join(tmpdir(), "dmz-egress-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const refusals: string[] = [], resolved: string[] = [];
    const opened = await openBoxEgressGate({
      socketPath: anySocketPath(dir, "n"), fixedBlocks: true, blocked: (address) => address !== "127.0.0.1", decide: async () => null,
      resolve: async (host) => { resolved.push(host); return [{ address: "127.0.0.1", family: 4 }]; },
      identify: (token) => identities[token] ?? null, onRefusal: (target, reason) => refusals.push(`${target.host}:${target.port} ${reason}`), ...options,
    });
    cleanup.push(() => opened.close());
    return { opened, refusals, resolved };
  }

  /** A CONNECT with `auth` as its Proxy-Authorization, then `payload` through the tunnel once it is open. */
  function connectAs(socketPath: string, target: string, auth?: string, payload?: string): Promise<{ status: string; blocked: string | null }> {
    return new Promise((resolve, reject) => {
      const socket = connect(socketPath, () => socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${auth ? `Proxy-Authorization: ${auth}\r\n` : ""}\r\n`));
      let buffer = "";
      socket.on("data", (chunk) => {
        buffer += chunk.toString("latin1");
        if (!buffer.includes("\r\n\r\n")) return;
        const status = /^HTTP\/1\.1 (\d{3})/.exec(buffer)?.[1] ?? "malformed";
        const done = () => { socket.destroy(); resolve({ status, blocked: /X-Dmz-Blocked: (\S+)/.exec(buffer)?.[1] ?? null }); };
        if (status === "200" && payload) { socket.write(payload); setTimeout(done, 100); } else done();
      });
      socket.once("error", reject);
    });
  }

  function getAs(socketPath: string, url: string, auth?: string): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const req = request({ socketPath, path: url, method: "GET", headers: { host: new URL(url).host, ...(auth ? { "proxy-authorization": auth } : {}) } }, (res) => {
        let body = "";
        res.on("data", (chunk) => { body += chunk; });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      });
      req.on("error", reject);
      req.end();
    });
  }

  it("refuses a connection that does not say which bot process it is, before looking the name up", async () => {
    const { httpPort } = await upstreams();
    const net = network(() => ({ mode: "free", destinations: [] }));
    const { opened, refusals, resolved } = await gate({ agentNetwork: () => net.value });
    for (const auth of [undefined, basic(`dmz_t0_${"0".repeat(48)}`), "Basic !!!", `Bearer ${TOKEN}`]) {
      expect(await connectAs(opened.socketPath, `api.exemplo.com:${httpPort}`, auth), String(auth)).toEqual({ status: "403", blocked: "no-identity" });
      expect((await getAs(opened.socketPath, `http://api.exemplo.com:${httpPort}/`, auth)).status).toBe(403);
    }
    expect(resolved).toEqual([]);
    expect(refusals.every((line) => line.endsWith("no-identity"))).toBe(true);
    expect(net.recorded).toEqual([]);
  });

  it("refuses every connection while it has no policy to read", async () => {
    const { httpPort } = await upstreams();
    const { opened } = await gate({ agentNetwork: () => null });
    expect(await connectAs(opened.socketPath, `api.exemplo.com:${httpPort}`, basic(TOKEN))).toEqual({ status: "403", blocked: "no-policy" });
  });

  it("Livre: a known process reaches a public destination, recorded with its bot and who asked, once it is reached", async () => {
    const { httpPort } = await upstreams();
    const net = network(() => ({ mode: "free", destinations: [] }));
    const { opened } = await gate({ agentNetwork: () => net.value });
    expect((await connectAs(opened.socketPath, `api.exemplo.com:${httpPort}`, basic(TOKEN))).status).toBe("200");
    expect((await getAs(opened.socketPath, `http://other.exemplo.com:${httpPort}/page?q=1`, basic(SHARED))).status).toBe(200);
    expect(net.recorded).toEqual([
      { host: "api.exemplo.com", port: httpPort, bot: "bot-a", person: "p_ana" },
      { host: "other.exemplo.com", port: httpPort, bot: "bot-a", person: null },
    ]);
    expect(net.personAsked).toEqual(["thread-1"]);
  });

  it("Só destinos permitidos and the bot's list: outside them the connection is refused with the reason, and nothing is recorded", async () => {
    const { httpPort } = await upstreams();
    let policy: AgentNetwork = { mode: "allowlist", destinations: ["api.exemplo.com", "*.exemplo.com"] };
    const net = network(() => policy, { "bot-a": ["api.exemplo.com"] });
    const { opened } = await gate({ agentNetwork: () => net.value });
    expect((await connectAs(opened.socketPath, `api.exemplo.com:${httpPort}`, basic(TOKEN))).status).toBe("200");
    expect(await connectAs(opened.socketPath, `elsewhere.test:${httpPort}`, basic(TOKEN))).toEqual({ status: "403", blocked: "outside-policy" });
    expect(await connectAs(opened.socketPath, `b.exemplo.com:${httpPort}`, basic(TOKEN))).toEqual({ status: "403", blocked: "outside-bot-list" });
    expect((await getAs(opened.socketPath, `http://b.exemplo.com:${httpPort}/`, basic(TOKEN))).status).toBe(403);
    expect(net.recorded).toEqual([]);
    expect(net.denied).toHaveLength(3);
    // Read at each new connection: the change holds from the next one.
    policy = { mode: "allowlist", destinations: ["elsewhere.test"] };
    expect(await connectAs(opened.socketPath, `api.exemplo.com:${httpPort}`, basic(TOKEN))).toEqual({ status: "403", blocked: "outside-policy" });
  });

  it("a source that fails to record or to report a denial changes no answer, and nothing escapes the gate", async () => {
    const escaped: unknown[] = [];
    const onEscape = (error: unknown) => { escaped.push(error); };
    process.on("uncaughtException", onEscape);
    process.on("unhandledRejection", onEscape);
    cleanup.push(() => { process.off("uncaughtException", onEscape); process.off("unhandledRejection", onEscape); });
    const { httpPort } = await upstreams();
    let policy: AgentNetwork = { mode: "free", destinations: [] };
    const fail = () => { throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }); };
    const source: AgentNetworkSource = { policy: () => policy, botAllow: () => undefined, record: fail, denied: fail };
    const { opened } = await gate({ agentNetwork: () => ({ source, personOf: () => "p_ana" }) });
    expect((await connectAs(opened.socketPath, `api.exemplo.com:${httpPort}`, basic(TOKEN))).status).toBe("200");
    expect((await getAs(opened.socketPath, `http://api.exemplo.com:${httpPort}/`, basic(TOKEN))).status).toBe(200);
    policy = { mode: "allowlist", destinations: ["elsewhere.test"] };
    expect(await connectAs(opened.socketPath, `api.exemplo.com:${httpPort}`, basic(TOKEN))).toEqual({ status: "403", blocked: "outside-policy" });
    expect((await getAs(opened.socketPath, `http://api.exemplo.com:${httpPort}/`, basic(TOKEN))).status).toBe(403);
    await new Promise((resolve) => setImmediate(resolve));
    expect(escaped).toEqual([]);
  });

  it("no policy opens a fixed block", async () => {
    const net = network(() => ({ mode: "allowlist", destinations: ["intranet.exemplo.com"] }));
    const { opened } = await gate({ agentNetwork: () => net.value, blocked: () => true });
    expect(await connectAs(opened.socketPath, "intranet.exemplo.com:443", basic(TOKEN))).toEqual({ status: "403", blocked: "fixed-block" });
    expect(net.recorded).toEqual([]);
  });

  it("never hands the process's token to the destination, on a CONNECT nor on plain HTTP", async () => {
    const { received, rawPort, httpPort } = await upstreams();
    const net = network(() => ({ mode: "free", destinations: [] }));
    const { opened } = await gate({ agentNetwork: () => net.value });
    expect((await connectAs(opened.socketPath, `api.exemplo.com:${rawPort}`, basic(TOKEN), "hello through the tunnel")).status).toBe("200");
    expect(received.join("")).toBe("hello through the tunnel");
    const answer = await getAs(opened.socketPath, `http://api.exemplo.com:${httpPort}/page`, basic(TOKEN));
    expect(JSON.parse(answer.body)).toEqual({ url: "/page", proxyAuthorization: null });
  });

  it("keeps the token out of every log line, refusal and record", async () => {
    const lines: string[] = [];
    for (const method of ["log", "error", "warn", "info"] as const) vi.spyOn(console, method).mockImplementation((...args: unknown[]) => { lines.push(args.map(String).join(" ")); });
    const { httpPort } = await upstreams();
    const net = network(() => ({ mode: "allowlist", destinations: ["api.exemplo.com"] }));
    const { opened, refusals } = await gate({ agentNetwork: () => net.value });
    await connectAs(opened.socketPath, `api.exemplo.com:${httpPort}`, basic(TOKEN));
    await connectAs(opened.socketPath, `elsewhere.test:${httpPort}`, basic(TOKEN));
    await getAs(opened.socketPath, `http://elsewhere.test:${httpPort}/`, basic(TOKEN));
    const seen = JSON.stringify([lines, refusals, net.recorded, net.denied]);
    expect(seen).not.toContain(TOKEN);
    expect(seen).not.toContain(Buffer.from(`dmz:${TOKEN}`).toString("base64"));
  });

  it("without the policy (the self-check's gate), asks for no identity and never consults it", async () => {
    const { httpPort } = await upstreams();
    let asked = 0;
    const { opened } = await gate({ identify: () => { asked += 1; return null; } });
    expect((await connectAs(opened.socketPath, `api.exemplo.com:${httpPort}`)).status).toBe("200");
    expect((await getAs(opened.socketPath, `http://api.exemplo.com:${httpPort}/`)).status).toBe(200);
    expect(asked).toBe(0);
  });
});
