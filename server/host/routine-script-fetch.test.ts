import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { type InternalAddress, setReleaseSource } from "../internal-addresses.ts";
import { publicFetch } from "./routine-script-fetch.ts";

const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve));
});

type Seen = { url: string; method: string; headers: IncomingHttpHeaders };

/** A server on this computer, which the test lets count as public through `allowed`. */
async function site(answer: (seen: Seen, port: number) => { status: number; headers?: Record<string, string>; body?: string }) {
  const seen: Seen[] = [];
  let port = 0;
  const server = createServer((req, res) => {
    const one = { url: req.url ?? "", method: req.method ?? "", headers: req.headers };
    seen.push(one);
    const reply = answer(one, port);
    res.writeHead(reply.status, reply.headers ?? {});
    res.end(reply.body ?? "");
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as { port: number }).port;
  return { port, seen };
}

const signal = () => new AbortController().signal;
const get = (url: string, headers: Record<string, string> = {}) => ({ url, method: "GET", headers, signal: signal() });
/** Names the test resolves: two public-looking names on this computer, and a cloud's metadata address. */
const names: Record<string, string> = { "ci.example.test": "127.0.0.1", "other.example.test": "127.0.0.1", "metadata.example.test": "169.254.169.254" };
const lookup = async (host: string) => [{ address: names[host] ?? "203.0.113.9", family: 4 }];
const onlyThisTestServer = { lookup, allowed: (address: string) => address === "127.0.0.1" };

describe("a routine script's fetch", () => {
  it("refuses this computer, its network and a cloud's metadata service, before connecting", async () => {
    const { port, seen } = await site(() => ({ status: 200, body: "secret" }));
    for (const url of [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`, "http://169.254.169.254/latest/meta-data/", "http://10.0.0.8/", "http://[::1]/", "http://metadata.example.test/"]) {
      await expect(publicFetch(get(url), { lookup: url.includes("localhost") ? async () => [{ address: "127.0.0.1", family: 4 }] : lookup }), url)
        .rejects.toThrow(/fetch reaches public addresses only/);
    }
    expect(seen).toEqual([]);
  });

  it("refuses a name when any of its addresses is private", async () => {
    await expect(publicFetch(get("http://split.example.test/"), { lookup: async () => [{ address: "93.184.216.34", family: 4 }, { address: "192.168.1.5", family: 4 }] }))
      .rejects.toThrow(/split\.example\.test is on this computer/);
  });

  it("fetches a public address, with its status, headers and body", async () => {
    const { port } = await site(() => ({ status: 201, headers: { "x-ci": "green" }, body: "{\"ok\":true}" }));
    expect(await publicFetch(get(`http://ci.example.test:${port}/status`), onlyThisTestServer)).toMatchObject({ status: 201, headers: { "x-ci": "green" }, body: "{\"ok\":true}" });
  });

  it("checks every redirect, so one to a private address is refused", async () => {
    const { port, seen } = await site((one) => one.url === "/start" ? { status: 302, headers: { location: "http://metadata.example.test/latest" } } : { status: 200 });
    await expect(publicFetch(get(`http://ci.example.test:${port}/start`), onlyThisTestServer)).rejects.toThrow(/metadata\.example\.test is on this computer/);
    expect(seen.map((one) => one.url)).toEqual(["/start"]);
  });

  it("follows a redirect to another site without the credentials, and turns a 303 into a GET", async () => {
    const { port, seen } = await site((one, at) => one.url === "/form" ? { status: 303, headers: { location: `http://other.example.test:${at}/done` } } : { status: 200, body: "done" });
    const answer = await publicFetch({ url: `http://ci.example.test:${port}/form`, method: "POST", headers: { authorization: "Bearer t", "content-type": "application/json" }, body: "{}", signal: signal() }, onlyThisTestServer);
    expect(answer).toMatchObject({ status: 200, body: "done" });
    expect(seen.map((one) => [one.url, one.method, one.headers.authorization, one.headers["content-type"]])).toEqual([
      ["/form", "POST", "Bearer t", "application/json"],
      ["/done", "GET", undefined, undefined],
    ]);
  });

  it("takes to another site only the headers that say what is asked for, and all of them within the same one", async () => {
    const { port, seen } = await site((one, at) => one.url === "/start" ? { status: 307, headers: { location: "/same" } }
      : one.url === "/same" ? { status: 307, headers: { location: `http://other.example.test:${at}/other` } } : { status: 200 });
    const headers = { accept: "application/json", "Accept-Language": "pt-BR", "Content-Type": "application/json", "User-Agent": "routine", "X-Synthetic": "synthetic-value" };
    await publicFetch({ url: `http://ci.example.test:${port}/start`, method: "POST", headers, body: "{}", signal: signal() }, onlyThisTestServer);
    const [, same, other] = seen;
    expect(same!.headers).toMatchObject({ accept: "application/json", "x-synthetic": "synthetic-value" });
    expect(other!.headers).toMatchObject({ accept: "application/json", "accept-language": "pt-BR", "content-type": "application/json", "user-agent": "routine" });
    expect(Object.keys(other!.headers)).not.toContain("x-synthetic");
  });

  it("stops a response over its size", async () => {
    const { port } = await site(() => ({ status: 200, body: "x".repeat(4096) }));
    await expect(publicFetch(get(`http://ci.example.test:${port}/big`), { ...onlyThisTestServer, maxBytes: 1024 })).rejects.toThrow(/The response is over/);
  });

  it("refuses other schemes", async () => {
    await expect(publicFetch(get("file:///etc/passwd"))).rejects.toThrow(/http and https addresses only/);
  });
});

describe("a script's fetch of a channel's polling", () => {
  afterEach(() => setReleaseSource(null));
  const release = (port: number, use: "poll" | "mcp" = "poll", address = "127.0.0.1") => {
    const entry: InternalAddress = { use, scheme: "http", host: "erp.example.test", port, addresses: [address] };
    setReleaseSource({ entries: () => [entry], ownPort: () => false });
  };
  const erp = async (host: string) => [{ address: host === "erp.example.test" || host === "ci.example.test" ? "127.0.0.1" : "169.254.169.254", family: 4 }];

  it("reaches an address released for polling, at that host and port and no other", async () => {
    const { port, seen } = await site(() => ({ status: 200, body: "rows" }));
    release(port);
    expect(await publicFetch(get(`http://erp.example.test:${port}/rows`), { lookup: erp, released: "poll" })).toMatchObject({ body: "rows" });
    for (const url of [`http://ci.example.test:${port}/`, `http://erp.example.test:1/`, `http://127.0.0.1:${port}/`]) {
      await expect(publicFetch(get(url), { lookup: erp, released: "poll" }), url).rejects.toThrow(/public addresses only/);
    }
    expect(seen).toHaveLength(1);
  });

  it("is checked again at every redirect", async () => {
    const { port, seen } = await site((one) => one.url === "/start" ? { status: 302, headers: { location: "http://metadata.example.test/latest" } } : { status: 200 });
    release(port);
    await expect(publicFetch(get(`http://erp.example.test:${port}/start`), { lookup: erp, released: "poll" })).rejects.toThrow(/public addresses only/);
    expect(seen.map((one) => one.url)).toEqual(["/start"]);
  });

  it("opens nothing for an address released for another use, or when the name no longer resolves to what was saved", async () => {
    const { port, seen } = await site(() => ({ status: 200 }));
    release(port, "mcp");
    await expect(publicFetch(get(`http://erp.example.test:${port}/`), { lookup: erp, released: "poll" })).rejects.toThrow(/public addresses only/);
    release(port, "poll", "10.0.0.5");
    await expect(publicFetch(get(`http://erp.example.test:${port}/`), { lookup: erp, released: "poll" })).rejects.toThrow(/public addresses only/);
    expect(seen).toEqual([]);
  });

  it("is not opened to a fetch that names no list", async () => {
    const { port, seen } = await site(() => ({ status: 200 }));
    release(port);
    await expect(publicFetch(get(`http://erp.example.test:${port}/`), { lookup: erp })).rejects.toThrow(/public addresses only/);
    expect(seen).toEqual([]);
  });
});
