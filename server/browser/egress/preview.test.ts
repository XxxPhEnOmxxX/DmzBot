// The preview at the browser gate (ADR 0012, 5.8): `localhost` in a bot's browser is the dev server in the bot's own
// box, and nothing else on this machine or the internet comes through it.
import { connect, createServer, isIP, type AddressInfo, type Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import type { AgentNetworkSource } from "../../agent-network/policy.ts";
import { setReleaseSource } from "../../internal-addresses.ts";
import type { ListenerOwnership } from "./ownership.ts";
import { BrowserEgress, OwnListeners } from "./registry.ts";

const noScans = { streamPorts: () => [], devToolsPorts: () => [] };
const ownership = { botOwned: async () => false } as unknown as ListenerOwnership;
const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => { setReleaseSource(null); for (const fn of cleanup.splice(0).reverse()) await fn(); });

/** The dev server in the box: answers "dev" to whoever connects. */
async function devServer(): Promise<number> {
  const server = createServer((socket) => socket.end("dev"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanup.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return (server.address() as AddressInfo).port;
}

async function gate(preview: ((session: string, port: number) => Promise<Socket | null>) | undefined, botAllow?: string[]) {
  const source: AgentNetworkSource = { policy: () => ({ mode: "free", destinations: [] }), botAllow: () => botAllow, record: () => {} };
  const value = new BrowserEgress();
  value.configure({
    host: "server", serverMode: true, config: () => ({}), listeners: new OwnListeners("server", { env: {}, ...noScans }), ownership,
    resolve: async (host) => [{ address: isIP(host) ? host : "127.0.0.1", family: isIP(host) || 4 }],
    who: () => ({ bot: "bot-a", person: null }), agentNetwork: () => source,
    ...(preview ? { preview } : {}),
  });
  cleanup.push(() => value.close());
  return value.open("session-a");
}

/** A SOCKS CONNECT through the gate: the reply code and what the far side then sent. */
const through = (port: number, host: string, to: number) => new Promise<{ code: number; body: string }>((resolve) => {
  const name = Buffer.from(host);
  const socket = connect(port, "127.0.0.1", () => socket.write(Buffer.concat([Buffer.from([5, 1, 0, 5, 1, 0, 3, name.length]), name, Buffer.from([to >> 8, to & 0xff])])));
  let received = Buffer.alloc(0);
  socket.on("error", () => {});
  socket.on("close", () => resolve({ code: received[3] ?? -1, body: received.subarray(12).toString() }));
  socket.on("data", (chunk: Buffer) => { received = Buffer.concat([received, chunk]); });
});

const toBox = (port: number) => async (_session: string, asked: number) => (asked === port ? connect(port, "127.0.0.1") : null);

describe("the preview at a bot's browser gate", () => {
  it("opens localhost on a port the box has, and refuses one it has not", async () => {
    const port = await devServer();
    const opened = await gate(toBox(port));
    expect(await through(opened, "localhost", port)).toEqual({ code: 0, body: "dev" });
    expect(await through(opened, "app.localhost", port)).toEqual({ code: 0, body: "dev" });
    expect(await through(opened, "127.0.0.1", port)).toEqual({ code: 0, body: "dev" });
    expect((await through(opened, "localhost", port + 1)).code).toBe(2);
  });

  it("is only for the machine's own loopback, never another private address or a name that merely points there", async () => {
    const port = await devServer();
    const asked: string[] = [];
    const opened = await gate(async (session, p) => { asked.push(`${session}:${p}`); return connect(port, "127.0.0.1"); });
    expect((await through(opened, "10.0.0.5", port)).code).toBe(2);
    expect((await through(opened, "metadata.google.internal", port)).code).toBe(2);
    expect(asked).toEqual([]);
  });

  it("refuses as before where nothing is built: no preview, or no port in the box", async () => {
    const port = await devServer();
    expect((await through(await gate(undefined), "localhost", port)).code).toBe(2);
    expect((await through(await gate(async () => null), "localhost", port)).code).toBe(2);
  });

  it("does not reach around a list of the bot's own that refuses the destination", async () => {
    const port = await devServer();
    const opened = await gate(toBox(port), ["api.exemplo.com"]);
    // The fixed blocks refuse localhost first, so the box's own port still shows: the bot's list is for the internet.
    expect((await through(opened, "localhost", port)).code).toBe(0);
    expect((await through(opened, "other.exemplo.com", port)).code).toBe(2);
  });
});
