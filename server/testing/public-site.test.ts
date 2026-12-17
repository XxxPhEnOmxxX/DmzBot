import { once } from "node:events";
import { createServer } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { openGate, type EgressGate } from "../browser/egress/gate.ts";
import { parseSocks5Proxy, refusalFor, type EgressRules } from "../browser/egress/policy.ts";
import { openPublicSite, type PublicSite } from "./public-site.ts";

// A server-mode bot's browser never reaches this machine. A browser suite's page therefore answers at a public address,
// by way of the owner's upstream SOCKS5 proxy, which the gate uses only for what its own policy let through.
describe("a test page at a public address behind the gate", () => {
  const page = createServer((_req, res) => res.end("the test page"));
  let site: PublicSite;
  let gate: EgressGate;
  const rules: EgressRules = { host: "server", ownPort: () => false, botPort: async () => false, localNetwork: false, allowed: () => false, fixedBlocks: true };

  beforeAll(async () => {
    await once(page.listen(0, "127.0.0.1"), "listening");
    site = await openPublicSite((page.address() as AddressInfo).port);
    gate = await openGate({ decide: (target, addresses) => refusalFor(target, addresses, rules), upstreamProxy: () => parseSocks5Proxy(site.proxy) });
  });
  afterAll(async () => {
    await gate?.close();
    await site?.close();
    page.close();
  });

  /** A browser's SOCKS5 CONNECT through the gate, then one request; the refusal code when the gate says no. */
  async function ask(host: string, port: number): Promise<string | number> {
    const socket: Socket = connect(gate.port, "127.0.0.1");
    let received = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => { received = Buffer.concat([received, chunk]); });
    await once(socket, "connect");
    socket.write(Buffer.from([5, 1, 0, 5, 1, 0, 1, ...host.split(".").map(Number), port >> 8, port & 0xff]));
    await expect.poll(() => received.length).toBeGreaterThanOrEqual(12);
    if (received[3] !== 0) return received[3]!;
    socket.write("GET / HTTP/1.1\r\nHost: test\r\nConnection: close\r\n\r\n");
    await once(socket, "close");
    return received.toString("latin1").split("\r\n\r\n")[1]!;
  }

  it("serves the page at the public address", async () => {
    expect(site.url).toBe("http://93.184.216.34");
    expect(await ask("93.184.216.34", 80)).toContain("the test page");
  });

  it("leaves this machine refused, and takes nothing but its own address", async () => {
    expect(await ask("127.0.0.1", (page.address() as AddressInfo).port)).toBe(2);
    expect(await ask("93.184.216.35", 80)).not.toContain("the test page");
  });
});
