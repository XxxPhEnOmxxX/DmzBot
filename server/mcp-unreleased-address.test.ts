// An MCP server on this machine or a private network that nobody released (ADR 0012, 5.5; ADR 0025): the person who tests
// or signs in to it is told to have the address released, never that the server has no sign-in or that their keys are wrong.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { probeAsBots } from "./host/mcp-config.ts";
import { setReleaseSource, type InternalAddress } from "./internal-addresses.ts";
import { McpOAuthManager } from "./mcp-oauth.ts";
import { probeMcpServer } from "./mcp-probe.ts";
import { mcpConnector, setPostizReleaseConfig } from "./postiz/release.ts";
import { connectorFetch, forSignIn, isFixedBlockError } from "./safe-fetch.ts";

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

// Q804: the sign-in's own requests also reach any address released under MCP servers; calls to the server do not.
describe("a released MCP server whose sign-in lives at another internal address", () => {
  const listen = async (server: Server) => {
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    return (server.address() as AddressInfo).port;
  };
  const entry = (at: number): InternalAddress => ({ use: "mcp", scheme: "http", host: "127.0.0.1", port: at, addresses: ["127.0.0.1"] });

  /** The MCP server and, at another origin, the authorization server it names. `release`: which of the two are listed. */
  async function twoServers(release: (mcp: number, authorization: number) => number[], run: (at: { url: string; other: string; reached: () => string[] }) => Promise<void>) {
    const reached: string[] = [];
    let elsewhere = 0;
    const json = (res: ServerResponse, body: unknown) => void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    const authorization = createServer((req, res) => {
      reached.push(req.url ?? "");
      const issuer = `http://127.0.0.1:${elsewhere}`;
      if (req.url?.startsWith("/.well-known/")) return json(res, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, registration_endpoint: `${issuer}/register`, code_challenge_methods_supported: ["S256"] });
      if (req.url === "/register") return json(res, { client_id: "dmz-test-client" });
      res.writeHead(404).end();
    });
    const mcp = createServer((req, res) => {
      if (req.url?.startsWith("/.well-known/oauth-protected-resource")) return json(res, { authorization_servers: [`http://127.0.0.1:${elsewhere}`] });
      res.writeHead(401).end();
    });
    elsewhere = await listen(authorization);
    const port = await listen(mcp);
    const url = `http://127.0.0.1:${port}/mcp`;
    setReleaseSource({ entries: () => release(port, elsewhere).map(entry), ownPort: () => false });
    setPostizReleaseConfig(() => ({ mcpServers: { docs: { type: "http", url } } }) as never);
    try {
      await run({ url, other: `http://127.0.0.1:${elsewhere}/mcp`, reached: () => reached });
    } finally {
      setReleaseSource(null);
      setPostizReleaseConfig(null);
      await Promise.all([mcp, authorization].map((server) => new Promise((done) => server.close(done))));
    }
  }
  const manager = (file: string) => new McpOAuthManager({ file: join(dir, file), clients: () => undefined });

  it("signs in when both addresses are released", async () => {
    await twoServers((mcp, authorization) => [mcp, authorization], async ({ url, reached }) => {
      const signIn = manager("oauth-both.json");
      await expect(signIn.start("docs", url)).resolves.toMatchObject({ phase: "waiting", authorizationUrl: expect.stringContaining("/authorize?") });
      await signIn.signOut("docs", url);
      expect(reached()).toContain("/register");
    });
  });

  it("is refused without the second release, saying what to release", async () => {
    await twoServers((mcp) => [mcp], async ({ url, reached }) => {
      await expect(manager("oauth-one.json").start("docs", url)).rejects.toMatchObject({ code: "blocked-address", errorKey: "serverError.addresses.mcpSignInElsewhere", message: expect.stringMatching(/another internal address.*Released internal addresses, under MCP servers/) });
      expect(reached()).toEqual([]);
    });
  });

  it("opens the second address to the sign-in only, never to calls to the server", async () => {
    await twoServers((mcp, authorization) => [mcp, authorization], async ({ other, reached }) => {
      await expect(connectorFetch(mcpConnector("docs"))(other)).rejects.toSatisfy(isFixedBlockError);
      expect(reached()).toEqual([]);
    });
  });

  it("is found by the test of the server too, which then asks for the sign-in", async () => {
    await twoServers((mcp, authorization) => [mcp, authorization], async ({ url, reached }) => {
      await expect(probeMcpServer({ type: "http", url, headers: {} } as never, undefined, undefined, { connector: mcpConnector("docs") })).resolves.toMatchObject({ ok: false, auth: "required" });
      expect(reached().some((path) => path.startsWith("/.well-known/"))).toBe(true);
    });
  });

  it("checks every hop of the sign-in: a redirect off the list, or a name that now leads elsewhere, is refused", async () => {
    let strangers = 0;
    const stranger = createServer((_req, res) => { strangers += 1; res.writeHead(200).end(); });
    const off = await listen(stranger);
    const hop = createServer((_req, res) => void res.writeHead(302, { location: `http://127.0.0.1:${off}/` }).end());
    const at = await listen(hop);
    try {
      await twoServers((mcp) => [mcp, at], async () => {
        const signIn = connectorFetch(forSignIn(mcpConnector("docs")));
        await expect(signIn(`http://127.0.0.1:${at}/`)).rejects.toSatisfy(isFixedBlockError);
        setReleaseSource({ entries: () => [{ ...entry(at), addresses: ["127.0.0.2"] }], ownPort: () => false });
        await expect(signIn(`http://127.0.0.1:${at}/`)).rejects.toSatisfy(isFixedBlockError);
      });
      expect(strangers).toBe(0);
    } finally {
      await Promise.all([hop, stranger].map((server) => new Promise((done) => server.close(done))));
    }
  });
});
