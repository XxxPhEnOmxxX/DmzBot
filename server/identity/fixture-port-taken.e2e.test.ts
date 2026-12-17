// A port is only probed, never reserved (server/testing/ports.ts), so another DmzBot can take it before the fixture's
// server binds it. That one answers /api/health too: startIdentityServer must not run a suite against the stranger.
import { createServer, type Server } from "node:http";
import { afterEach, expect, it, vi } from "vitest";

import { startIdentityServer } from "../testing/identity-server.ts";

const ports = vi.hoisted(() => ({ taken: 0, last: 0 }));
vi.mock("../testing/ports.ts", async (original) => {
  const real = await original<typeof import("../testing/ports.ts")>();
  return {
    ...real,
    // `taken`: the next port handed out is the one a stranger took after the probe.
    freePortBlock: async (...args: Parameters<typeof real.freePortBlock>) => {
      ports.last = ports.taken || await real.freePortBlock(...args);
      ports.taken = 0;
      return ports.last;
    },
  };
});

const strangers: Server[] = [];
function stranger(port: number): Promise<number> {
  const server = createServer((req, res) => {
    res.writeHead(req.url === "/api/health" ? 200 : 401, { "content-type": "application/json" });
    res.end(JSON.stringify(req.url === "/api/health" ? { app: "dmzbot" } : { error: "unauthorized" }));
  });
  strangers.push(server);
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve((server.address() as { port: number }).port)));
}
afterEach(async () => {
  for (const server of strangers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it("starts on another port when a stranger's DmzBot already answers on the one it was given", async () => {
  const port = await stranger(0);
  ports.taken = port;
  const server = await startIdentityServer();
  try {
    expect(ports.last).not.toBe(port);
    expect(await server.call("GET", "/api/bots", server.ownerCookie())).toBe(200);
  } finally {
    await server.stop();
  }
}, 120_000);

it("fails a restart by name when its port, which it keeps, was taken meanwhile", async () => {
  const server = await startIdentityServer();
  try {
    const { last } = ports;
    await expect(server.restart(() => void stranger(last))).rejects.toThrow(`port ${last} was taken`);
  } finally {
    await server.stop();
  }
}, 120_000);
