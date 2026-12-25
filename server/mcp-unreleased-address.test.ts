// An MCP server on this machine or a private network that nobody released (ADR 0012, 5.5; ADR 0025): the person who tests
// or signs in to it is told to have the address released, never that the server has no sign-in or that their keys are wrong.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { probeAsBots } from "./host/mcp-config.ts";
import { setReleaseSource, type InternalAddress } from "./internal-addresses.ts";
import { McpOAuthManager } from "./mcp-oauth.ts";
import { probeMcpServer } from "./mcp-probe.ts";
import { setPostizReleaseConfig } from "./postiz/release.ts";

const URL_ = "http://127.0.0.1:9/mcp";
const WHERE = /Settings → Security → Released internal addresses, under MCP servers/;
const dir = mkdtempSync(join(tmpdir(), "dmz-unreleased-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("an MCP server on an address that was not released", () => {
  it("is refused by the test of the server, saying where to release it", async () => {
    expect(await probeMcpServer({ type: "http", url: URL_, headers: {} } as never)).toEqual({ ok: false, reason: "unreachable", error: expect.stringMatching(WHERE) });
  });

  it("is refused at sign-in, saying where to release it", async () => {
    const manager = new McpOAuthManager({ file: join(dir, "mcp-oauth.json"), clients: () => undefined });
    await expect(manager.start("docs", URL_)).rejects.toMatchObject({ code: "blocked-address", errorKey: "serverError.addresses.mcpNotReleased", message: expect.stringMatching(WHERE) });
  });

  it("is said the same way where turns are boxed, though the broker only answers that it refused", async () => {
    const broker = createServer((_req, res) => { res.writeHead(403, { "content-type": "application/json" }).end('{"error":"blocked_upstream"}'); });
    const socketPath = join(dir, "broker.sock");
    await new Promise<void>((ready) => broker.listen(socketPath, ready));
    const path = { socketPath, broker: { port: 1, mintForThread: () => ({ token: "t" }), revokeThread: () => {} } };
    try {
      const result = await probeAsBots(path as never, "docs", { type: "http", url: URL_, headers: { authorization: "Bearer k" } } as never, new AbortController().signal, {});
      expect(result).toMatchObject({ ok: false, error: expect.stringMatching(WHERE) });
    } finally {
      await new Promise((done) => broker.close(done));
    }
  });
});

// Known limit: the mark opens only the origin the MCP server is configured at.
describe("a released MCP server whose sign-in lives at another internal address", () => {
  const listen = async (server: Server) => {
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    return (server.address() as AddressInfo).port;
  };

  it("is refused there, even with both released, and says so", async () => {
    let elsewhere = 0, reached = 0;
    const authorization = createServer((_req, res) => { reached += 1; res.writeHead(404).end(); });
    const mcp = createServer((req, res) => {
      if (req.url?.startsWith("/.well-known/oauth-protected-resource")) return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ authorization_servers: [`http://127.0.0.1:${elsewhere}`] }));
      res.writeHead(401).end();
    });
    elsewhere = await listen(authorization);
    const port = await listen(mcp);
    const url = `http://127.0.0.1:${port}/mcp`;
    const entry = (at: number): InternalAddress => ({ use: "mcp", scheme: "http", host: "127.0.0.1", port: at, addresses: ["127.0.0.1"] });
    setReleaseSource({ entries: () => [entry(port), entry(elsewhere)], ownPort: () => false });
    setPostizReleaseConfig(() => ({ mcpServers: { docs: { type: "http", url } } }) as never);
    try {
      const manager = new McpOAuthManager({ file: join(dir, "mcp-oauth-elsewhere.json"), clients: () => undefined });
      await expect(manager.start("docs", url)).rejects.toMatchObject({ code: "blocked-address", errorKey: "serverError.addresses.mcpSignInElsewhere", message: expect.stringMatching(/another internal address.*Add your own key or token instead/) });
      expect(reached).toBe(0);
    } finally {
      setReleaseSource(null);
      setPostizReleaseConfig(null);
      await Promise.all([mcp, authorization].map((server) => new Promise((done) => server.close(done))));
    }
  });
});
