// A port is only probed, never reserved (server/testing/ports.ts), so another DmzBot can take it before the launched
// server binds it. That one answers /api/health too, and the fixture's owner is unknown to it: the launcher must go on to
// a server of its own, not run against the stranger (the 401 "did not seed exactly one starter bot" of 2026-12-14-26).
import { createServer } from "node:http";
import { expect, it, vi } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";

const taken = vi.hoisted(() => ({ port: 0 }));
vi.mock("./testing/ports.ts", async (original) => {
  const real = await original<typeof import("./testing/ports.ts")>();
  return {
    ...real,
    // The first port handed out is the one the stranger took after the probe.
    freePortBlock: async (...args: Parameters<typeof real.freePortBlock>) => {
      const port = taken.port || await real.freePortBlock(...args);
      taken.port = 0;
      return port;
    },
  };
});

it("launches on another port when a stranger's DmzBot already answers on the one it was given", async () => {
  const stranger = createServer((req, res) => {
    res.writeHead(req.url === "/api/health" ? 200 : 401, { "content-type": "application/json" });
    res.end(JSON.stringify(req.url === "/api/health" ? { app: "dmzbot" } : { error: "unauthorized" }));
  });
  await new Promise<void>((resolve) => stranger.listen(0, "127.0.0.1", resolve));
  const { port } = stranger.address() as { port: number };
  taken.port = port;
  try {
    const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
    try {
      expect(new URL(fixture.info.url).port).not.toBe(String(port));
      expect((await fixture.api!("GET", "/api/bots?messages=0")).status).toBe(200);
    } finally {
      await fixture.close();
    }
  } finally {
    stranger.closeAllConnections();
    await new Promise<void>((resolve) => stranger.close(() => resolve()));
  }
}, 120_000);
