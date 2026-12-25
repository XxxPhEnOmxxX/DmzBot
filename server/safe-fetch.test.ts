import { createServer, type IncomingHttpHeaders, type RequestListener, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { BlockList, type AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { createSafeFetch, FIXED_BLOCK_CODE, isFixedBlock, safeFetch, serverFetch } from "./safe-fetch.ts";

const NONE = new BlockList();

describe("isFixedBlock", () => {
  it.each([
    ["IPv4 loopback", "127.0.0.1"], ["IPv4 loopback range", "127.5.5.5"], ["IPv6 loopback", "::1"],
    ["10/8", "10.1.2.3"], ["172.16/12", "172.16.0.1"], ["192.168/16", "192.168.1.1"], ["carrier-grade NAT", "100.64.0.1"],
    ["IPv6 unique local", "fc00::1"], ["Fly's private network", "fdaa::1"],
    ["IPv4 link-local", "169.254.1.1"], ["IPv6 link-local", "fe80::1"], ["IPv6 link-local with a zone", "fe80::1%eth0"],
    ["AWS, Azure, GCP and Oracle metadata", "169.254.169.254"], ["AWS IPv6 metadata", "fd00:ec2::254"], ["Alibaba metadata", "100.100.100.200"],
    ["this network", "0.0.0.0"], ["unspecified IPv6", "::"], ["benchmarking and Fake-IP", "198.18.0.1"], ["multicast", "224.0.0.1"], ["IPv6 multicast", "ff02::1"],
    ["IPv4-mapped loopback", "::ffff:127.0.0.1"], ["IPv4-mapped private", "::ffff:10.0.0.1"], ["IPv4-mapped metadata", "::ffff:169.254.169.254"],
    ["NAT64 of a private address", "64:ff9b::a00:1"], ["6to4 of a private address", "2002:a00:1::"],
    ["not an address", "example.com"],
  ])("blocks %s (%s)", (_label, address) => {
    expect(isFixedBlock(address, NONE)).toBe(true);
  });

  it.each([["IPv4", "1.1.1.1"], ["IPv6", "2606:4700:4700::1111"], ["IPv4-mapped public", "::ffff:1.1.1.1"], ["NAT64 of a public address", "64:ff9b::101:101"]])(
    "lets a public %s address through (%s)",
    (_label, address) => {
      expect(isFixedBlock(address, NONE)).toBe(false);
    },
  );

  it("blocks this machine's own public address, which reaches the server's own services", () => {
    const own = new BlockList();
    own.addAddress("1.1.1.1", "ipv4");
    expect(isFixedBlock("1.1.1.1", own)).toBe(true);
    expect(isFixedBlock("1.0.0.1", own)).toBe(false);
  });

  it("reads this machine's own addresses when none are passed", () => {
    expect(isFixedBlock("127.0.0.1")).toBe(true);
    expect(isFixedBlock("1.1.1.1")).toBe(false);
  });
});

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); })));
});

interface Seen { method: string; url: string; headers: IncomingHttpHeaders; body: string }

/** A listener on `host` noting every request it gets. */
async function serve(handler: RequestListener, host = "127.0.0.1"): Promise<{ port: number; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => { seen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body }); handler(req, res); });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  return { port: (server.address() as AddressInfo).port, seen };
}

// The loopback listener on 127.0.0.1 stands in for a public host: only this classifier calls it public. Every other
// address, 127.0.0.2 (the "private" listener) among them, is blocked.
const isBlocked = (address: string) => address !== "127.0.0.1";
const NAMES: Record<string, string[]> = { "site.test": ["127.0.0.1"], "other.test": ["127.0.0.1"], "private.test": ["127.0.0.2"], "mixed.test": ["127.0.0.1", "127.0.0.2"] };
const resolveNames = async (host: string) => (NAMES[host] ?? []).map((address) => ({ address, family: 4 }));
const fetchWith = (over: Partial<Parameters<typeof createSafeFetch>[0]> = {}) => createSafeFetch({ resolve: resolveNames, isBlocked, ...over });

async function blockedCause(promise: Promise<unknown>): Promise<unknown> {
  const error = await promise.then(() => null, (failure: unknown) => failure);
  expect(error).toBeInstanceOf(TypeError);
  return (error as TypeError).cause;
}

describe("safeFetch: the server's one fetch for content from outside", () => {
  it.each([
    ["IPv4 loopback", "http://127.0.0.1:9/"], ["IPv6 loopback", "http://[::1]:9/"], ["localhost", "http://localhost:9/"],
    ["a private address", "http://10.0.0.5/"], ["the metadata service", "http://169.254.169.254/latest/meta-data/"],
    ["IPv6 metadata", "http://[fd00:ec2::254]/"], ["an IPv4-mapped private address", "http://[::ffff:192.168.1.1]/"],
    ["a reserved address", "http://0.0.0.0/"], ["an IPv4 address written in hex", "http://0x7f000001/"],
  ])("refuses %s before any connection, with the default classifier", async (_label, url) => {
    expect(await blockedCause(safeFetch(url))).toMatchObject({ code: FIXED_BLOCK_CODE });
  });

  it("refuses a name that resolves to a blocked address, and one that resolves to a public and a blocked one", async () => {
    const privateSide = await serve((_req, res) => res.end("private"), "127.0.0.2");
    const fetchSafe = fetchWith();
    expect(await blockedCause(fetchSafe(`http://private.test:${privateSide.port}/`))).toMatchObject({ code: FIXED_BLOCK_CODE });
    expect(await blockedCause(fetchSafe(`http://mixed.test:${privateSide.port}/`))).toMatchObject({ code: FIXED_BLOCK_CODE });
    expect(privateSide.seen).toEqual([]);
  });

  it("asks a caller's admit on every hop, which can only refuse: a block stands whatever it says", async () => {
    const privateSide = await serve((_req, res) => res.end("private"), "127.0.0.2");
    const asked: string[] = [];
    const admit = (url: URL, addresses: readonly { address: string }[]) => { asked.push(`${url.hostname} ${addresses.map((one) => one.address)}`); };
    expect(await blockedCause(fetchWith()(`http://private.test:${privateSide.port}/`, { admit }))).toMatchObject({ code: FIXED_BLOCK_CODE });
    expect(asked).toEqual([]);
    const site = await serve((req, res) => req.url === "/a" ? res.writeHead(302, { location: `http://private.test:${privateSide.port}/b` }).end() : res.end("public"));
    expect(await blockedCause(fetchWith()(`http://site.test:${site.port}/a`, { admit }))).toMatchObject({ code: FIXED_BLOCK_CODE });
    await expect(fetchWith()(`http://site.test:${site.port}/c`, { admit: () => { throw new Error("not listed"); } })).rejects.toThrow("not listed");
    expect(site.seen.map((one) => one.url)).toEqual(["/a"]);
    await expect(fetchWith()("http://nowhere.test/", { admit })).rejects.toThrow("fetch failed");
    expect(asked).toEqual(["site.test 127.0.0.1", "nowhere.test "]);
  });

  it("answers a name that resolves nowhere as fetch does, a TypeError whose cause is ENOTFOUND", async () => {
    expect(await blockedCause(fetchWith()("http://nowhere.test/"))).toMatchObject({ code: "ENOTFOUND" });
  });

  it("connects to the address it checked: a name that resolves to a private address afterwards (DNS rebinding) never gets there", async () => {
    const site = await serve((_req, res) => res.end("public"));
    const privateSide = await serve((_req, res) => res.end("private"), "127.0.0.2");
    // Both listeners on one port number would be the attack; separate ports are fine since the pinned address decides.
    const answers = [["127.0.0.1"], ["127.0.0.2"], ["127.0.0.2"]];
    const asked: string[] = [];
    const fetchSafe = fetchWith({ resolve: async (host) => { asked.push(host); return (answers.shift() ?? []).map((address) => ({ address, family: 4 })); } });
    const response = await fetchSafe(`http://rebind.test:${site.port}/data`);
    expect(await response.text()).toBe("public");
    expect(asked).toEqual(["rebind.test"]);
    expect(site.seen.map((one) => one.headers.host)).toEqual([`rebind.test:${site.port}`]);
    // The next lookup says private: refused, and the private listener still has nothing.
    expect(await blockedCause(fetchSafe(`http://rebind.test:${privateSide.port}/data`))).toMatchObject({ code: FIXED_BLOCK_CODE });
    expect(privateSide.seen).toEqual([]);
  });

  it("checks every redirect: one to a private address, or to a name that resolves to one, is refused and never reached", async () => {
    const privateSide = await serve((_req, res) => res.end("private"), "127.0.0.2");
    const site = await serve((req, res) => {
      res.writeHead(302, { location: req.url === "/by-address" ? `http://127.0.0.2:${privateSide.port}/` : `http://private.test:${privateSide.port}/` }).end();
    });
    const fetchSafe = fetchWith();
    expect(await blockedCause(fetchSafe(`http://site.test:${site.port}/by-address`))).toMatchObject({ code: FIXED_BLOCK_CODE });
    expect(await blockedCause(fetchSafe(`http://site.test:${site.port}/by-name`, { method: "POST", body: "{}" }))).toMatchObject({ code: FIXED_BLOCK_CODE });
    expect(site.seen).toHaveLength(2);
    expect(privateSide.seen).toEqual([]);
  });

  it("follows a checked redirect as fetch does: 307 and 308 keep the method and body, 301, 302 and 303 turn a POST into a GET", async () => {
    const site = await serve((req, res) => {
      const hop = /^\/(\d{3})$/.exec(req.url ?? "");
      if (hop) { res.writeHead(Number(hop[1]), { location: "/end" }).end(); return; }
      res.writeHead(200, { "content-type": "text/plain" }).end("end");
    });
    const fetchSafe = fetchWith();
    for (const [status, method, body] of [["307", "POST", "payload"], ["308", "POST", "payload"], ["301", "GET", ""], ["302", "GET", ""], ["303", "GET", ""]] as const) {
      site.seen.length = 0;
      const response = await fetchSafe(`http://site.test:${site.port}/${status}`, { method: "POST", body: "payload", headers: { "content-type": "text/plain" } });
      expect(await response.text(), status).toBe("end");
      expect(response.url, status).toBe(`http://site.test:${site.port}/end`);
      expect(response.redirected, status).toBe(true);
      expect(site.seen.at(-1), status).toMatchObject({ method, url: "/end", body });
      if (method === "GET") expect(site.seen.at(-1)!.headers["content-type"], status).toBeUndefined();
    }
  });

  it("takes the credentials off a redirect to another origin, and keeps them on the same origin", async () => {
    const other = await serve((_req, res) => res.end("other"));
    const site = await serve((req, res) => {
      if (req.url === "/away") { res.writeHead(302, { location: `http://other.test:${other.port}/landing` }).end(); return; }
      if (req.url === "/here") { res.writeHead(302, { location: "/landing" }).end(); return; }
      res.end("site");
    });
    const headers = { authorization: "Bearer test-token", cookie: "session=test", "x-api-key": "test-key", accept: "application/json" };
    const fetchSafe = fetchWith();
    await (await fetchSafe(`http://site.test:${site.port}/away`, { headers })).text();
    expect(other.seen[0]!.headers).toMatchObject({ accept: "application/json" });
    for (const name of ["authorization", "cookie", "x-api-key"]) expect(other.seen[0]!.headers[name], name).toBeUndefined();
    await (await fetchSafe(`http://site.test:${site.port}/here`, { headers })).text();
    expect(site.seen.at(-1)!.headers).toMatchObject({ authorization: "Bearer test-token", "x-api-key": "test-key" });
  });

  it("stops after maxRedirects, answers a redirect itself with redirect: manual, and fails one with redirect: error", async () => {
    const site = await serve((req, res) => res.writeHead(302, { location: `/n${Number((req.url ?? "/n0").slice(2)) + 1}` }).end());
    const fetchSafe = fetchWith();
    await expect(fetchSafe(`http://site.test:${site.port}/n0`, { maxRedirects: 2 })).rejects.toThrow(TypeError);
    expect(site.seen).toHaveLength(3);
    const manual = await fetchSafe(`http://site.test:${site.port}/n0`, { redirect: "manual" });
    expect(manual.status).toBe(302);
    expect(manual.headers.get("location")).toBe("/n1");
    await expect(fetchSafe(`http://site.test:${site.port}/n0`, { redirect: "error" })).rejects.toThrow(TypeError);
    expect(site.seen).toHaveLength(5);
  });

  it("streams the body as it arrives, as an MCP event stream needs", async () => {
    let finish: () => void = () => {};
    const site = await serve((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("event: message\ndata: first\n\n");
      finish = () => res.end("event: message\ndata: last\n\n");
    });
    const response = await fetchWith()(`http://site.test:${site.port}/sse`);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const reader = response.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("event: message\ndata: first\n\n");
    finish();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("event: message\ndata: last\n\n");
  });

  it("sends a form body with its content type, and stops when its signal aborts", async () => {
    const site = await serve((req, res) => { if (req.url !== "/hang") res.end("ok"); });
    const fetchSafe = fetchWith();
    await (await fetchSafe(`http://site.test:${site.port}/form`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token" }) })).text();
    expect(site.seen[0]).toMatchObject({ body: "grant_type=refresh_token", headers: { "content-type": "application/x-www-form-urlencoded;charset=UTF-8" } });
    const controller = new AbortController();
    const hanging = fetchSafe(`http://site.test:${site.port}/hang`, { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    await expect(hanging).rejects.toMatchObject({ name: "AbortError" });
  });

  it("fetches http and https only", async () => {
    await expect(fetchWith()("file:///etc/passwd")).rejects.toThrow(TypeError);
    await expect(fetchWith()("ftp://site.test/")).rejects.toThrow(TypeError);
  });
});

describe("serverFetch", () => {
  it("is safeFetch", () => {
    expect(serverFetch()).toBe(safeFetch);
  });
});

// The fetches the spec puts behind the fixed blocks (remote MCP, its sign-in, Higgsfield) go through serverFetch, and a
// bare global fetch there would skip them in server mode. Some, like a registration endpoint read from a remote
// server's metadata, are reached only after a public discovery, which no behavior test here can stage.
describe("the server's fetches for remote MCP, its sign-in, Higgsfield, uploads, mail autoconfig and clips", () => {
  /** The global fetch named in code: comments, strings, `typeof fetch` and a `fetch:` option key aside. */
  const bareFetches = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""')
    .match(/(?<![\w.$]|typeof\s)fetch\b(?!\s*\??:)/g)?.length ?? 0;

  it.each([
    // plainHttpProxyFetch's fallback: the remote MCP proxy runs inside a bot's box, where the egress gate holds.
    ["./mcp-http.ts", 1],
    ["./host/mcp-url-checks.ts", 0],
    ["./higgsfield-mcp.ts", 0],
    ["./mcp-oauth.ts", 0],
    ["./mcp-oauth-discovery.ts", 0],
    // 2026-12-14-24: a connected app's upload link, a mailbox's autoconfig file and a video provider's clip link. The
    // one in video-generation.ts is the provider's own API, where its key goes.
    ["./connector-files.ts", 0],
    ["./email/discover.ts", 0],
    ["./video-generation.ts", 1],
  ])("%s names the global fetch only where it is allowed (%i)", (file, allowed) => {
    expect(bareFetches(file)).toBe(allowed);
  });
});

describe("the server's fetch for content from outside (2026-12-14-26)", () => {
  it("never reaches this machine or a reserved address, with nothing in the environment to switch it on", async () => {
    for (const url of ["http://127.0.0.1:1/", "http://169.254.169.254/latest/meta-data/"]) {
      await expect(serverFetch()(url), url).rejects.toMatchObject({ cause: { code: FIXED_BLOCK_CODE } });
    }
  });
});
