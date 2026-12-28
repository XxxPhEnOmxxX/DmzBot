// The one way out of the WhatsApp connection, over real TLS and WebSocket on this machine: the names are WhatsApp's, and
// the test says what they resolve to.
import { mkdtempSync, rmSync } from "node:fs";
import { get as plainGet } from "node:http";
import { createServer, get, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect as tlsConnect, type ConnectionOptions } from "node:tls";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import WebSocket, { WebSocketServer } from "ws";

import { FIXED_BLOCK_CODE, type ResolvedAddress } from "../../safe-fetch.ts";
import { makeTestTls } from "../../testing/test-tls.ts";
import { createWhatsAppAgent, NOT_WHATSAPP_CODE } from "./whatsapp-qr-net.ts";

const HERE: ResolvedAddress = { address: "127.0.0.1", family: 4 }, OUT: ResolvedAddress = { address: "157.240.1.1", family: 4 };
const folder = mkdtempSync(join(tmpdir(), "dmz-wa-net-")), tls = makeTestTls(folder)!;
afterAll(() => { rmSync(folder, { recursive: true, force: true }); });
const ends: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { for (const end of ends.splice(0).reverse()) await end(); });
/** Every way the library takes to the network ends here. */
const code = (work: Promise<unknown>) => work.then(() => "reached", (error: NodeJS.ErrnoException) => error.code ?? error.message);

/** A server on this machine that plays WhatsApp's, and an agent whose names lead to it. */
async function fixture({ names = {}, blocked = [] }: { names?: Record<string, (ResolvedAddress[] | (() => ResolvedAddress[]))>; blocked?: string[] } = {}) {
  const seen: string[] = [], dialled: ConnectionOptions[] = [], asked: string[] = [];
  const server: Server = createServer({ key: tls.key, cert: tls.cert }, (req, res) => {
    seen.push(`${req.headers.host}${req.url}`);
    const to = new URL(req.url!, "https://x").searchParams.get("to");
    if (to) res.writeHead(302, { location: to }).end(); else res.end("ok");
  });
  const sockets = new WebSocketServer({ server });
  sockets.on("connection", (socket, req) => { seen.push(`ws ${req.headers.host}`); socket.send("hello"); });
  await new Promise<void>((done) => { server.listen(0, "127.0.0.1", done); });
  ends.push(() => { for (const one of sockets.clients) one.terminate(); server.closeAllConnections(); return new Promise((done) => { server.close(done); }); });
  const agent = createWhatsAppAgent({
    async resolve(host) { asked.push(host); const to = names[host] ?? [HERE]; return typeof to === "function" ? to() : to; },
    isBlocked: (address) => blocked.includes(address),
    // The certificate of the tests is of `localhost`, and the port is not 443: both are checked in what was asked for.
    dial: (options) => { dialled.push(options); return tlsConnect({ ...options, port: (server.address() as AddressInfo).port, ca: tls.cert, checkServerIdentity: () => undefined }); },
  });
  ends.push(() => agent.destroy());
  const read = (url: string, more: object = {}) => new Promise<{ status: number; location?: string }>((done, fail) => {
    get(url, { agent, ...more }, (res) => { res.resume(); res.on("end", () => done({ status: res.statusCode!, location: res.headers.location })); }).on("error", fail);
  });
  const socket = (url: string, more: object = {}) => new Promise<string>((done, fail) => {
    const one = new WebSocket(url, { agent, ...more });
    one.on("message", (data) => { done(String(data)); one.close(); });
    one.on("error", fail);
  });
  return { agent, seen, dialled, asked, read, socket };
}

describe("the way out to WhatsApp", () => {
  it("takes the connection and the files there, to the very address that was checked", async () => {
    const { read, socket, seen, dialled } = await fixture();
    expect(await socket("wss://web.whatsapp.com/ws/chat")).toBe("hello");
    expect((await read("https://media-gru1-1.cdn.whatsapp.net/v/file")).status).toBe(200);
    expect(seen).toEqual(["ws web.whatsapp.com", "media-gru1-1.cdn.whatsapp.net/v/file"]);
    for (const options of dialled) {
      expect(options).toMatchObject({ port: 443, rejectUnauthorized: true });
      const found = await new Promise((done) => { options.lookup!("anything", { all: true }, (_error, addresses) => done(addresses)); });
      expect(found).toEqual([HERE]);
    }
    expect(dialled.map(({ servername }) => servername)).toEqual(["web.whatsapp.com", "media-gru1-1.cdn.whatsapp.net"]);
  });

  it.each([
    "https://example.com/", "https://whatsapp.net/", "https://whatsapp.com/", "https://www.whatsapp.com/", "https://evilwhatsapp.net/", "https://web.whatsapp.com.evil.test/",
    "https://mmg.whatsapp.net.evil.test/", "https://mmg.whatsapp.net./", "https://127.0.0.1/", "https://[::1]/", "https://157.240.1.1/", "https://localhost/", "https://mmg.whatsapp.net:8443/",
  ])("does not so much as look up what is not WhatsApp's: %s", async (url) => {
    const { read, socket, asked, dialled } = await fixture();
    expect(await code(read(url))).toBe(NOT_WHATSAPP_CODE);
    expect(await code(socket(url.replace("https", "wss")))).toBe(NOT_WHATSAPP_CODE);
    expect([asked, dialled]).toEqual([[], []]);
  });

  it("goes nowhere without encryption", async () => {
    const { agent, socket, asked } = await fixture();
    const plain = new Promise((done, fail) => { plainGet("http://web.whatsapp.com:443/", { agent }, done).on("error", fail); });
    expect(await code(plain)).toBe("ERR_INVALID_PROTOCOL");
    expect(await code(socket("ws://web.whatsapp.com:443/"))).toBe("ERR_INVALID_PROTOCOL");
    expect(asked).toEqual([]);
  });

  it.each(["127.0.0.1", "10.0.0.8", "192.168.1.1", "169.254.169.254", "::1", "fd00:ec2::254", "::ffff:10.0.0.1"])("refuses a name of WhatsApp's that leads inside, by the server's own rule: %s", async (address) => {
    const dial = vi.fn(), agent = createWhatsAppAgent({ resolve: async () => [OUT, { address, family: address.includes(":") ? 6 : 4 }], dial });
    ends.push(() => agent.destroy());
    expect(await code(new Promise((done, fail) => { get("https://mmg.whatsapp.net/", { agent }, done).on("error", fail); }))).toBe(FIXED_BLOCK_CODE);
    expect(await code(new Promise((done, fail) => { new WebSocket("wss://web.whatsapp.com/", { agent }).on("open", done).on("error", fail); }))).toBe(FIXED_BLOCK_CODE);
    expect(dial).not.toHaveBeenCalled();
  });

  it("looks the name up again at each connection, and once in each", async () => {
    const turns = [[HERE], [{ address: "10.0.0.8", family: 4 }]], f = await fixture({ names: { "mmg.whatsapp.net": () => turns.shift()! }, blocked: ["10.0.0.8"] });
    expect((await f.read("https://mmg.whatsapp.net/a")).status).toBe(200);
    expect(await code(f.read("https://mmg.whatsapp.net/b")), "the name leads elsewhere now").toBe(FIXED_BLOCK_CODE);
    expect([f.asked.length, f.dialled.length, f.seen]).toEqual([2, 1, ["mmg.whatsapp.net/a"]]);
  });

  it("checks where a redirect leads as it checks the first address", async () => {
    const f = await fixture({ names: { "inside.whatsapp.net": [{ address: "10.0.0.8", family: 4 }] }, blocked: ["10.0.0.8"] });
    for (const [to, why] of [["https://example.com/", NOT_WHATSAPP_CODE], ["https://inside.whatsapp.net/", FIXED_BLOCK_CODE], ["http://mmg.whatsapp.net/", "ERR_INVALID_PROTOCOL"]] as const) {
      const { location } = await f.read(`https://mmg.whatsapp.net/?to=${encodeURIComponent(to)}`);
      expect(await code(new Promise((done, fail) => { try { (to.startsWith("http:") ? plainGet : get)(location!, { agent: f.agent as never }, done).on("error", fail); } catch (error) { fail(error as Error); } }))).toBe(why);
    }
    expect(f.dialled).toHaveLength(3);
  });

  it("is not talked out of it by what a request carries", async () => {
    const f = await fixture(), lookup = vi.fn(), createConnection = vi.fn();
    await f.read("https://mmg.whatsapp.net/", { lookup, createConnection, rejectUnauthorized: false, servername: "evil.test", headers: { host: "evil.test" } });
    expect([lookup.mock.calls.length, createConnection.mock.calls.length]).toEqual([0, 0]);
    expect(f.dialled[0]).toMatchObject({ host: "mmg.whatsapp.net", servername: "mmg.whatsapp.net", rejectUnauthorized: true });
    expect(await code(f.read("https://mmg.whatsapp.net/", { socketPath: "/run/other.sock" }))).toBe(NOT_WHATSAPP_CODE);
  });

  it("says a name that is not found as the network does, and never says the address it refused", async () => {
    const f = await fixture({ names: { "gone.whatsapp.net": [] } });
    expect(await code(f.read("https://gone.whatsapp.net/"))).toBe("ENOTFOUND");
    const said = await f.read("https://of-who-sent-it.test/secret-path").catch((error: Error) => `${error.message} ${JSON.stringify(error)}`);
    expect(said).not.toMatch(/of-who-sent-it|secret-path/);
  });

  it("opens nothing for a request given up, or an agent that is over, while the name is looked up", async () => {
    let found!: (addresses: ResolvedAddress[]) => void;
    const dial = vi.fn(), agent = createWhatsAppAgent({ resolve: () => new Promise((done) => { found = done; }), isBlocked: () => false, dial }), stop = new AbortController();
    const asked = code(new Promise((done, fail) => { get("https://mmg.whatsapp.net/", { agent, signal: stop.signal }, done).on("error", fail); }));
    await vi.waitFor(() => { expect(found).toBeTypeOf("function"); });
    stop.abort();
    agent.destroy();
    found([OUT]);
    expect(await asked).not.toBe("reached");
    expect(dial).not.toHaveBeenCalled();
  });

  it("does not wait for ever for a name", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    ends.push(() => { vi.useRealTimers(); });
    const agent = createWhatsAppAgent({ resolve: () => new Promise(() => {}) }), asked = code(new Promise((done, fail) => { get("https://mmg.whatsapp.net/", { agent }, done).on("error", fail); }));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await asked).toBe("ETIMEDOUT");
    expect(vi.getTimerCount()).toBe(0);
  });
});
