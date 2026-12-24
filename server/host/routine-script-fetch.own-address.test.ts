// This computer's own public address, when an interface holds it, is this computer: a fixed block (ADR 0012, 5.1).
// The interface is simulated, and so is the way to it: every connection these tests open is turned to loopback, where
// the test's own server stands for a service of this computer.
import type * as http from "node:http";
import { createServer, type Server } from "node:http";
import type * as os from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";

import { discoverMcpAuth } from "../mcp-oauth-discovery.ts";
import { SCRIPT_API } from "../routine-script-api.ts";
import { FIXED_BLOCK_CODE, safeFetch } from "../safe-fetch.ts";
import { publicFetch } from "./routine-script-fetch.ts";

const OWN_V4 = "93.184.216.34";
const OWN_V6 = "2600:1f00::34";
const ELSEWHERE = "93.184.216.99";

// Nothing here speaks https: a connection attempt is recorded and stopped before any socket opens.
const tls = vi.hoisted(() => ({ attempts: [] as string[] }));
/** The address each http connection was pinned to, before this test turned it to loopback. */
const pinned = vi.hoisted(() => [] as string[]);
vi.mock("node:https", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:https")>();
  const request = ((url: URL) => {
    tls.attempts.push(url.href);
    throw new Error("no https connection in this test");
  }) as unknown as typeof real.request;
  return { ...real, request, default: { ...real, request } };
});

vi.mock("node:os", async (importOriginal) => {
  const real = await importOriginal<typeof os>();
  const networkInterfaces = () => ({
    eth0: [
      { address: "93.184.216.34", family: "IPv4", internal: false, netmask: "255.255.255.0", cidr: "93.184.216.34/24", mac: "00:00:00:00:00:00" },
      { address: "2600:1f00::34", family: "IPv6", internal: false, netmask: "ffff:ffff:ffff:ffff::", cidr: "2600:1f00::34/64", mac: "00:00:00:00:00:00", scopeid: 0 },
    ],
  });
  return { ...real, networkInterfaces, default: { ...real, networkInterfaces } };
});

vi.mock("node:http", async (importOriginal) => {
  const real = await importOriginal<typeof http>();
  const request = ((url: URL, options: http.RequestOptions, callback: (response: http.IncomingMessage) => void) => {
    const local = new URL(url);
    local.hostname = "127.0.0.1";
    options.lookup?.(url.hostname, {}, (_error, address) => pinned.push(String(address)));
    const lookup = ((_host: string, asked: { all?: boolean }, done: (...args: unknown[]) => void) =>
      asked.all ? done(null, [{ address: "127.0.0.1", family: 4 }]) : done(null, "127.0.0.1", 4)) as never;
    return real.request(local, { ...options, headers: { ...(options.headers as Record<string, string>), host: url.host }, lookup }, callback);
  }) as typeof real.request;
  return { ...real, request, default: { ...real, request } };
});

const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve));
});

async function service(location?: (port: number) => string) {
  const seen: string[] = [];
  let port = 0;
  const server = createServer((req, res) => {
    seen.push(req.url ?? "");
    if (req.url === "/start" && location) res.writeHead(302, { location: location(port) }).end();
    else res.end("a service of this computer");
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as { port: number }).port;
  return { port, seen };
}

const get = (url: string) => ({ url, method: "GET", headers: {}, signal: new AbortController().signal });
const names: Record<string, string> = { "own.example.test": OWN_V4, "own6.example.test": OWN_V6, "elsewhere.example.test": ELSEWHERE };
const lookup = async (host: string) => [{ address: names[host]!, family: names[host]!.includes(":") ? 6 : 4 }];

describe("a routine script's fetch and this computer's own public address", () => {
  it("refuses a name or a literal that is this computer's public address, before connecting", async () => {
    const { port, seen } = await service();
    for (const host of ["own.example.test", "own6.example.test", OWN_V4, `[${OWN_V6}]`]) {
      await expect(publicFetch(get(`http://${host}:${port}/`), { lookup }), host).rejects.toThrow(/fetch reaches public addresses only/);
    }
    expect(seen).toEqual([]);
  });

  it("promises no way around it: the box's shell is under the same fixed blocks", async () => {
    const refused = publicFetch(get("http://own.example.test/"), { lookup });
    await expect(refused).rejects.toThrow(/Neither fetch nor tools\.shell reaches it\./);
    expect(SCRIPT_API).not.toMatch(/use tools\.shell/);
  });

  it("connects to the address it checked, even when the name then answers with this computer", async () => {
    const { port } = await service();
    const answers = [ELSEWHERE, OWN_V4, OWN_V4];
    let asked = 0;
    pinned.length = 0;
    await publicFetch(get(`http://rebind.example.test:${port}/`), { lookup: async () => [{ address: answers[asked++]!, family: 4 }] });
    expect([asked, pinned]).toEqual([1, [ELSEWHERE]]);
  });

  it("refuses a redirect from another computer to this one", async () => {
    const { port, seen } = await service((at) => `http://own.example.test:${at}/private`);
    await expect(publicFetch(get(`http://elsewhere.example.test:${port}/start`), { lookup })).rejects.toThrow(/own\.example\.test is on this computer/);
    expect(seen).toEqual(["/start"]);
  });
});

// The one address of this computer a script reaches: the exact origin people use for this server (DMZ_PUBLIC_URL).
describe("a routine script's fetch and this server's own public address", () => {
  const anywhere = async () => [{ address: OWN_V4, family: 4 }];
  const at = (port: number) => `http://own.example.test:${port}`;

  it("passes at that exact origin, pinned to the checked address, though it is this computer's", async () => {
    const { port, seen } = await service();
    pinned.length = 0;
    await expect(publicFetch(get(`${at(port)}/api/health`), { lookup, publicUrl: `${at(port)}/` })).resolves.toMatchObject({ status: 200 });
    expect([seen, pinned]).toEqual([["/api/health"], [OWN_V4]]);
  });

  it.each(["127.0.0.1", "127.0.1.1", "::1", "10.0.0.5", OWN_V6])("passes when that name resolves to %s", async (address) => {
    const { port } = await service();
    const answer = async () => [{ address, family: address.includes(":") ? 6 : 4 }];
    await expect(publicFetch(get(`${at(port)}/`), { lookup: answer, publicUrl: at(port) })).resolves.toMatchObject({ status: 200 });
  });

  it.each(["169.254.169.254", "fd00:ec2::254", "169.254.3.4", "fe80::1", "0.0.0.0", "fdaa::3"])("never passes when that name resolves to %s", async (address) => {
    const answer = async () => [{ address, family: address.includes(":") ? 6 : 4 }];
    await expect(publicFetch(get("http://own.example.test/"), { lookup: answer, publicUrl: "http://own.example.test" })).rejects.toThrow(/fetch reaches public addresses only/);
  });

  it("opens nothing else of this computer: another port, name or scheme, or no public address at all", async () => {
    const { port, seen } = await service();
    const publicUrl = at(port + 1);
    for (const url of [`${at(port)}/`, `http://own6.example.test:${port + 1}/`, `http://${OWN_V4}:${port + 1}/`, `https://own.example.test:${port + 1}/`]) {
      await expect(publicFetch(get(url), { lookup: anywhere, publicUrl }), url).rejects.toThrow(/fetch reaches public addresses only/);
    }
    for (const none of [undefined, "", "not an address"]) {
      await expect(publicFetch(get(`${at(port)}/`), { lookup, publicUrl: none }), String(none)).rejects.toThrow(/fetch reaches public addresses only/);
    }
    expect(seen).toEqual([]);
  });

  it("judges every redirect from it again", async () => {
    const other = await service();
    const { port, seen } = await service(() => `http://own.example.test:${other.port}/private`);
    await expect(publicFetch(get(`${at(port)}/start`), { lookup, publicUrl: at(port) })).rejects.toThrow(/own\.example\.test is on this computer/);
    expect([seen, other.seen]).toEqual([["/start"], []]);
  });

  it("sends no credential of its own", async () => {
    const headers: string[][] = [];
    const server = createServer((req, res) => { headers.push(Object.keys(req.headers).sort()); res.end(); });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    await publicFetch(get(`${at(port)}/`), { lookup, publicUrl: at(port) });
    expect(headers).toEqual([["connection", "host"]]);
  });
});

// MCP OAuth discovery judges a URL's address with the looser rule too, but its requests go through safeFetch.
describe("MCP OAuth discovery and this computer's own public address", () => {
  it("sends nothing to it: safeFetch refuses every request by the fixed blocks", async () => {
    const codes: unknown[] = [];
    const watched = (async (input: string, init?: RequestInit) => safeFetch(input, init).catch((error: Error) => {
      codes.push((error.cause as { code?: unknown } | undefined)?.code);
      throw error;
    })) as typeof fetch;
    expect(await discoverMcpAuth(`https://${OWN_V4}/mcp`, null, { fetch: watched })).toBeNull();
    expect(codes.length).toBeGreaterThan(0);
    expect(new Set(codes)).toEqual(new Set([FIXED_BLOCK_CODE]));
    expect(tls.attempts).toEqual([]);
  });
});
