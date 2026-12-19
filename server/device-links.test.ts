// The device link end to end in one process: DeviceLinks behind a real HTTP server's upgrades, and the computer's own
// link client with its own check on each connection.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { connect as tcpConnect, createServer as createTcpServer, type AddressInfo, type Socket } from "node:net";
import type { Duplex } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";

import { runDeviceLink } from "./testing/device-link-client.ts";
import { LINK_ENDED, linkPath } from "../shared/device-link-protocol.mjs";
import { DeviceLinks, type LinkedComputer } from "./device-links.ts";

const PERSON = "owner-person";
const cleanups: Array<() => unknown> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

/** The server's side of the link: it accepts the computers registered here, each on its own path. */
async function cloud() {
  const live = new Set(["owner", "other"]);
  const links = new DeviceLinks({ pingMs: 100 });
  const computers = new Map<string, LinkedComputer>();
  const used: string[] = [];
  const server = createServer();
  const sockets = new Set<Duplex>();
  server.on("upgrade", (req, socket, head) => {
    const computer = computers.get(req.url ?? "");
    if (!computer) return void socket.destroy();
    sockets.add(socket);
    links.accept({ req, socket: socket as Socket, head }, computer);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  cleanups.push(() => new Promise<void>((resolve) => { links.close(); for (const socket of sockets) socket.destroy(); server.closeAllConnections(); server.close(() => resolve()); }));
  const register = async (session = "owner", internet = true, id: string = randomUUID(), chrome = false) => {
    computers.set(linkPath(id), { key: `${session}:${id}`, person: PERSON, computerId: id, session, internet, chrome, live: () => live.has(session), seenAs: "127.0.0.1", used: () => used.push(id) });
    return id;
  };
  return { base, links, live, used, register };
}

/** A web server standing in for the public internet, reached only through the computer's own connect. */
async function website() {
  const seen: Array<{ remotePort: number; host: string | undefined }> = [];
  const server = createServer((req, res) => { seen.push({ remotePort: req.socket.remotePort!, host: req.headers.host }); res.end(`hello from ${req.headers.host}`); });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
  return { port: (server.address() as AddressInfo).port, seen };
}

/** The computer's link: names resolve only here, to a public address the test routes to `website`. */
function link(base: string, id: string, websitePort: number) {
  const stop = new AbortController();
  const outgoing: number[] = [];
  let opens = 0;
  const ended = runDeviceLink({
    url: `${base.replace("http", "ws")}${linkPath(id)}`, signal: stop.signal, onOpen: () => opens++,
    egress: {
      interfaces: () => ({}),
      resolve: async (host: string) => (host.endsWith(".example") ? [{ address: "93.184.215.14", family: 4 }] : host === "router.example.net" ? [{ address: "192.168.1.1", family: 4 }] : []),
      connect: (connectOptions: { port: number }) => {
        // The public internet, for this test: only the checked public address on port 443 reaches the website.
        const socket = tcpConnect(connectOptions.port === 443 ? websitePort : 1, "127.0.0.1");
        socket.once("connect", () => outgoing.push(socket.localPort!));
        return socket;
      },
    },
  });
  cleanups.push(() => { stop.abort(); return ended; });
  return { stop, ended, outgoing, opens: () => opens };
}

const until = async (check: () => boolean | Promise<boolean>, what: string, ms = 5000) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 10)); }
  throw new Error(`timed out waiting for ${what}`);
};

/** One HTTP request through a route, as a bot's Chrome would make it through the egress gate. */
async function fetchThrough(route: NonNullable<ReturnType<DeviceLinks["route"]>>, host: string, port = 443) {
  const opened = await route.open({ host, port });
  if (!("join" in opened)) return opened;
  const relay = createTcpServer();
  await new Promise<void>((resolve) => relay.listen(0, "127.0.0.1", resolve));
  const accepted = new Promise<Socket>((resolve) => relay.once("connection", resolve));
  const client = tcpConnect((relay.address() as AddressInfo).port, "127.0.0.1");
  opened.join(await accepted, [Buffer.from(`GET / HTTP/1.1\r\nhost: ${host}\r\nconnection: close\r\n\r\n`)]);
  let text = "";
  client.on("data", (chunk) => { text += chunk; });
  await new Promise((resolve) => client.once("close", resolve));
  relay.close();
  return { text };
}

describe("the device link", () => {
  it("lets the computer that lent its internet connection carry My Cloud's browsing, and answers the website from the computer's own connection", async () => {
    const home = await cloud();
    const site = await website();
    const id = await home.register();
    const mac = link(home.base, id, site.port);
    await until(() => home.links.route(PERSON) !== null, "the link to be offered as a way out");
    const answer = await fetchThrough(home.links.route(PERSON)!, "www.instagram.example");
    expect("text" in answer && answer.text).toContain("hello from www.instagram.example");
    expect(site.seen.map((entry) => entry.remotePort), "the website saw the computer's own connection").toEqual(mac.outgoing);
    expect(await home.links.route(PERSON)!.open({ host: "router.example.net", port: 443 })).toEqual({ refused: "home-network" });
    expect(await home.links.route(PERSON)!.open({ host: "www.instagram.example", port: 25 })).toEqual({ refused: "port" });
  });

  it("marks the computer used when a page opens through it, at most once a minute, and not for a refusal", async () => {
    const home = await cloud();
    const site = await website();
    const id = await home.register();
    link(home.base, id, site.port);
    await until(() => home.links.route(PERSON) !== null, "the link to be offered as a way out");
    expect(await home.links.route(PERSON)!.open({ host: "router.example.net", port: 443 })).toEqual({ refused: "home-network" });
    expect(home.used, "a refusal is not a use").toEqual([]);
    await fetchThrough(home.links.route(PERSON)!, "www.instagram.example");
    expect(home.used).toEqual([id]);
    await fetchThrough(home.links.route(PERSON)!, "www.youtube.example");
    expect(home.used, "a page's many connections are one use a minute").toEqual([id]);
  });

  it("offers no internet route for a computer that lends none", async () => {
    const home = await cloud();
    const site = await website();
    const id = await home.register("owner", false);
    const notLent = link(home.base, id, site.port);
    await until(() => notLent.opens() === 1, "the link of a computer that lends folders only");
    expect(home.links.route(PERSON), "its link exists, but no browsing goes through it").toBeNull();
  });

  it("ends the link when it is dropped, and when a newer link replaces it; the route goes with it", async () => {
    const home = await cloud();
    const site = await website();
    const id = await home.register();
    const first = link(home.base, id, site.port);
    await until(() => home.links.route(PERSON) !== null, "the first link");
    const second = link(home.base, id, site.port);
    expect((await first.ended).code, "the newer link replaces the older").toBe(1000);
    await until(() => second.opens() === 1 && home.links.route(PERSON) !== null, "the second link");
    home.links.drop(`owner:${id}`);
    expect((await second.ended).code).toBe(LINK_ENDED);
    expect(home.links.route(PERSON)).toBeNull();
  });

  it("carries no more browsing the moment the computer's session is signed out, and ends its link", async () => {
    const home = await cloud();
    const site = await website();
    const id = await home.register();
    const mac = link(home.base, id, site.port);
    await until(() => home.links.route(PERSON) !== null, "the link");
    home.live.delete("owner");
    expect(home.links.route(PERSON), "the next page goes My Cloud's own way").toBeNull();
    expect((await mac.ended).code).toBe(LINK_ENDED);
  });

  it("a Chrome stream goes only to a computer that lends Chrome, through its own door", async () => {
    const home = await cloud();
    const echo = createTcpServer((socket) => socket.pipe(socket));
    await new Promise<void>((resolve) => echo.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => new Promise<void>((resolve) => { echo.close(() => resolve()); }));
    const id = await home.register("owner", false, randomUUID(), true);
    const stop = new AbortController();
    const ended = runDeviceLink({
      url: `${home.base.replace("http", "ws")}${linkPath(id)}`, signal: stop.signal,
      lends: () => ({ internet: false, chrome: true }),
      chrome: { open: async () => ({ socket: tcpConnect((echo.address() as AddressInfo).port, "127.0.0.1") }) },
    });
    cleanups.push(() => { stop.abort(); return ended; });
    await until(() => home.links.chromeRoute(PERSON) !== null, "the link to be offered as a way to Chrome");
    expect(home.links.route(PERSON), "it does not lend its internet connection").toBeNull();
    const opened = await home.links.chromeRoute(PERSON)!.open();
    expect("join" in opened).toBe(true);
    const relay = createTcpServer();
    await new Promise<void>((resolve) => relay.listen(0, "127.0.0.1", resolve));
    const accepted = new Promise<Socket>((resolve) => relay.once("connection", resolve));
    const client = tcpConnect((relay.address() as AddressInfo).port, "127.0.0.1");
    (opened as { join: (socket: Socket, head: Buffer[]) => void }).join(await accepted, []);
    client.write("ping");
    const echoed = await new Promise<string>((resolve) => client.once("data", (chunk) => resolve(String(chunk))));
    expect(echoed).toBe("ping");
    client.destroy();
    relay.close();
  });

  it("a computer registered without Chrome has no Chrome route, while its internet route still works", async () => {
    const home = await cloud();
    const site = await website();
    const id = await home.register();
    link(home.base, id, site.port);
    await until(() => home.links.route(PERSON) !== null, "the link");
    expect(home.links.chromeRoute(PERSON)).toBeNull();
  });

  it("drops a link that stops answering, so My Cloud's browsing never waits on a computer that went to sleep", async () => {
    const home = await cloud();
    const id = await home.register();
    // A computer that opens the link and then answers nothing, not even WebSocket pings.
    const url = new URL(`${home.base}${linkPath(id)}`);
    const socket = tcpConnect(Number(url.port), "127.0.0.1");
    socket.on("error", () => {});
    await new Promise((resolve) => socket.once("connect", resolve));
    socket.write(`GET ${url.pathname} HTTP/1.1\r\nhost: ${url.host}\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-version: 13\r\nsec-websocket-key: ${Buffer.from(randomUUID().slice(0, 16)).toString("base64")}\r\n\r\n`);
    await until(() => home.links.route(PERSON) !== null, "the silent link to be accepted");
    socket.pause();
    await until(() => home.links.route(PERSON) === null, "the silent link to be dropped", 2_000);
    socket.destroy();
  });

  it("prefers the computer matching session or computerId when multiple lent computers are online, and lists activeLinks", async () => {
    const home = await cloud();
    const siteA = await website();
    const siteB = await website();
    const idA = await home.register("owner", true, randomUUID(), true);
    link(home.base, idA, siteA.port);
    await until(() => home.links.activeLinks(PERSON).length === 1, "first link");
    await new Promise((resolve) => setTimeout(resolve, 15));
    const idB = await home.register("other", true, randomUUID(), true);
    link(home.base, idB, siteB.port);
    await until(() => home.links.activeLinks(PERSON).length === 2, "second link");

    const active = home.links.activeLinks(PERSON);
    expect(active.map((entry) => [entry.computerId, entry.session])).toEqual([
      [idB, "other"],
      [idA, "owner"],
    ]);

    // Default routes to newest (idB -> siteB); preferring session "owner" or computerId idA routes to siteA.
    const defaultAnswer = await fetchThrough(home.links.route(PERSON)!, "default.example");
    const sessionAnswer = await fetchThrough(home.links.route(PERSON, { session: "owner" })!, "session.example");
    const idAnswer = await fetchThrough(home.links.route(PERSON, { computerId: idA })!, "id.example");
    expect("text" in defaultAnswer && defaultAnswer.text).toContain("hello from default.example");
    expect("text" in sessionAnswer && sessionAnswer.text).toContain("hello from session.example");
    expect("text" in idAnswer && idAnswer.text).toContain("hello from id.example");

    expect(siteB.seen.map((row) => row.host)).toEqual(["default.example"]);
    expect(siteA.seen.map((row) => row.host)).toEqual(["session.example", "id.example"]);
  });
});
