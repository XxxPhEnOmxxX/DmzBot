// The released internal addresses at the gates (ADR 0012, 5.5): the `browser` list opens the bot's browser gate and
// nothing else, and passes the server's destination list, while a bot's own list still narrows it.
import { mkdtempSync, rmSync } from "node:fs";
import { connect, createServer, isIP, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { AgentNetwork, AgentNetworkSource } from "../../agent-network/policy.ts";
import { openBoxEgressGate } from "../../bot-box/egress-gate.ts";
import { setReleaseSource, type InternalAddress } from "../../internal-addresses.ts";
import type { ListenerOwnership } from "./ownership.ts";
import { BrowserEgress, OwnListeners } from "./registry.ts";

const SITE = "intranet.empresa.local";
const noScans = { streamPorts: () => [], devToolsPorts: () => [] };
const ownership = { botOwned: async () => false } as unknown as ListenerOwnership;

const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  setReleaseSource(null);
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function site(): Promise<number> {
  const server = createServer((socket) => socket.end());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanup.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return (server.address() as AddressInfo).port;
}

const entry = (port: number, over: Partial<InternalAddress> = {}): InternalAddress =>
  ({ use: "browser", scheme: "http", host: SITE, port, addresses: ["127.0.0.1"], ...over });

function release(entries: () => InternalAddress[]): void {
  setReleaseSource({ entries, ownPort: () => false });
}

function source(policy: AgentNetwork, botAllow?: string[]): AgentNetworkSource {
  return { policy: () => policy, botAllow: () => botAllow, record: () => {} };
}

const resolved = (addresses: string[]) => async () => addresses.map((address) => ({ address, family: isIP(address) }));

async function browser(options: { policy?: AgentNetwork; botAllow?: string[]; addresses?: string[] } = {}): Promise<{ gate: number; value: BrowserEgress }> {
  const value = new BrowserEgress();
  value.configure({
    host: "server", serverMode: true, config: () => ({}), listeners: new OwnListeners("server", { env: {}, ...noScans }), ownership,
    resolve: resolved(options.addresses ?? ["127.0.0.1"]),
    who: () => ({ bot: "bot-a", person: "p_ana" }),
    agentNetwork: () => source(options.policy ?? { mode: "free", destinations: [] }, options.botAllow),
  });
  cleanup.push(() => value.close());
  return { gate: await value.open("session-a"), value };
}

/** A SOCKS CONNECT to `host:port` through a gate: the reply code (0 open, 2 refused by rule). */
const socksCode = (gate: number, port: number, host = SITE) => new Promise<number>((resolve) => {
  const name = Buffer.from(host);
  const socket = connect(gate, "127.0.0.1", () => socket.write(Buffer.concat([Buffer.from([5, 1, 0, 5, 1, 0, 3, name.length]), name, Buffer.from([port >> 8, port & 0xff])])));
  let received = Buffer.alloc(0);
  socket.on("error", () => {});
  socket.on("data", (chunk: Buffer) => { received = Buffer.concat([received, chunk]); if (received.length >= 12) { socket.destroy(); resolve(received[3]!); } });
  socket.on("close", () => resolve(received[3] ?? -1));
});

const ALLOWLIST: AgentNetwork = { mode: "allowlist", destinations: ["api.exemplo.com"] };

describe("a released site in the bot's browser (server mode)", () => {
  it("opens at its exact host and port, read at each connection", async () => {
    const port = await site();
    let entries = [entry(port)];
    release(() => entries);
    const { gate, value } = await browser();
    expect(await socksCode(gate, port)).toBe(0);
    expect(await socksCode(gate, port + 1)).toBe(2);
    expect(await socksCode(gate, port, "other.empresa.local")).toBe(2);
    entries = [];
    expect(await socksCode(gate, port)).toBe(2);
    expect(value.takeNotice("session-a")).toContain("(blocked: a service on this computer that no bot started)");
  });

  it("stays shut when the name also resolves to an address that wasn't saved", async () => {
    const port = await site();
    release(() => [entry(port)]);
    const { gate } = await browser({ addresses: ["127.0.0.1", "10.0.0.9"] });
    expect(await socksCode(gate, port)).toBe(2);
  });

  it("is not opened by the apps list", async () => {
    const port = await site();
    release(() => [entry(port, { use: "apps" })]);
    const { gate } = await browser();
    expect(await socksCode(gate, port)).toBe(2);
  });

  it("needs no line in the server's destination list", async () => {
    const port = await site();
    release(() => [entry(port)]);
    const { gate, value } = await browser({ policy: ALLOWLIST });
    expect(await socksCode(gate, port)).toBe(0);
    expect(value.takeNotice("session-a")).toBeNull();
  });

  it("is still narrowed by the bot's own list", async () => {
    const port = await site();
    release(() => [entry(port)]);
    const without = await browser({ policy: ALLOWLIST, botAllow: ["api.exemplo.com"] });
    expect(await socksCode(without.gate, port)).toBe(2);
    expect(without.value.takeNotice("session-a")).toContain("outside this bot's own list of sites");
    const withSite = await browser({ policy: ALLOWLIST, botAllow: [SITE] });
    expect(await socksCode(withSite.gate, port)).toBe(0);
  });
});

// The box runs only on Linux; its gate listens on a unix socket, which Windows refuses at a file path.
describe.skipIf(process.platform === "win32")("a site released for the browser, from the bot's shell", () => {
  it("stays refused by the fixed blocks", async () => {
    const port = await site();
    release(() => [entry(port)]);
    const dir = mkdtempSync(join(tmpdir(), "dmz-released-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const gate = await openBoxEgressGate({
      socketPath: join(dir, "e.sock"), fixedBlocks: true, resolve: resolved(["127.0.0.1"]),
      identify: () => ({ botId: "bot-a", threadId: null }),
      agentNetwork: () => ({ source: source({ mode: "free", destinations: [] }), personOf: () => null }),
    });
    cleanup.push(() => gate.close());
    const answer = await new Promise<string>((resolve, reject) => {
      const authorization = `Basic ${Buffer.from("dmz:token").toString("base64")}`;
      const socket = connect(gate.socketPath, () => socket.write(`CONNECT ${SITE}:${port} HTTP/1.1\r\nHost: ${SITE}:${port}\r\nProxy-Authorization: ${authorization}\r\n\r\n`));
      let buffer = "";
      socket.on("data", (chunk) => {
        buffer += chunk.toString("latin1");
        if (buffer.includes("\r\n\r\n")) { socket.destroy(); resolve(buffer); }
      });
      socket.once("error", reject);
    });
    expect(answer).toContain("403");
    expect(answer).toContain("X-Dmz-Blocked: fixed-block");
  });
});
