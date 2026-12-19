// The MCP servers screen's sign-in belongs to the session that started it: only that session reads, finishes or cancels
// it, a forged, repeated or finished return does nothing, and the OAuth token is never in an answer. The browser here
// is a remote one (a proxy header), so the sign-in comes back as a pasted address. A fake authorization server and a
// fake MCP server on loopback.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { AppConfig } from "../config.ts";
import { json, readBody } from "../harness/http.ts";
import type { TeamConnectionsHost } from "../host/team-connections-host.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { listMcpServers } from "../mcp-registry.ts";
import type { RequestAuth } from "../request-auth.ts";
import { startFakeHttpMcp, type FakeHttpMcp } from "../testing/fake-http-mcp-server.ts";
import { startFakeOAuth, type FakeOAuth } from "../testing/fake-oauth-server.ts";
import { withFreeSignInPort } from "../testing/ports.ts";
import { createMcpServerRoutes, type McpServerRouteDeps } from "./mcp-servers.ts";
import { dispatchRoutes } from "./table.ts";
import { usePlainFetchInTests } from "../safe-fetch.ts";

// The fake services this test starts listen on loopback, which the server never reaches.
usePlainFetchInTests();

const base = "/api/mcp/servers/notes/sign-in";
let oauth: FakeOAuth, mcp: FakeHttpMcp, server: Server, dataDir: string, live: Set<string>, mcpOAuth: McpOAuthManager;

beforeEach(() => { live = new Set(["s-ada", "s-bia"]); });
afterEach(async () => {
  await new Promise((done) => server?.close(done));
  mcpOAuth?.dispose();
  await oauth?.close();
  await mcp?.close();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

const sessionAuth = (id: string) => ({ kind: "session", via: "bearer", scopes: ["admin", "client"], session: { id, scopes: ["admin", "client"] }, principal: { permissions: new Set(["connectors.manage"]) } }) as unknown as RequestAuth;

async function serve() {
  oauth = await startFakeOAuth();
  mcp = await startFakeHttpMcp({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
  const url = await withFreeSignInPort(mcp.url);
  dataDir = mkdtempSync(join(tmpdir(), "dmz-mcp-sign-in-owner-"));
  const file = join(dataDir, "mcp-oauth.json");
  const cfg = { mcpServers: { notes: { type: "http", url, headers: {}, enabled: true } } } as unknown as AppConfig;
  mcpOAuth = new McpOAuthManager({ file });
  const sessions = { isLive: (id: string) => live.has(id) };
  const teamConnections = { personMcp: () => [] as string[], people: {} as TeamConnectionsHost["people"] };
  // What the server lists: each server's sign-in state, as host/mcp-chat.ts attaches it.
  const mcpServerResponse = () => ({
    servers: listMcpServers(cfg.mcpServers).map((entry) => {
      if (!("url" in entry)) return entry;
      const auth = mcpOAuth.authState(entry.name, entry.url);
      return auth === "none" ? entry : { ...entry, auth };
    }),
  });
  const route = createMcpServerRoutes({
    cfg, bot: () => null, sessions, mcpOAuth, teamConnections, fallbackPublicUrl: null, savedCustomDomain: () => null, mcpServerResponse,
    config: {} as never,
  } as unknown as McpServerRouteDeps);
  server = createServer(async (req, res) => {
    const target = new URL(req.url ?? "/", "http://localhost");
    const who = String(req.headers["x-test-session"] ?? "");
    const auth = who === "loopback" ? ({ kind: "loopback", scopes: ["admin", "client"] } as unknown as RequestAuth) : sessionAuth(who);
    try {
      if (!await dispatchRoutes([route], { req, res, url: target, path: target.pathname, method: req.method ?? "GET", auth, json, readBody })) json(res, 404, {});
    } catch (error) {
      json(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const as = (who: string) => async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${origin}${path}`, {
      method, headers: { "content-type": "application/json", "x-test-session": who, "x-forwarded-for": "192.0.2.10", ...headers },
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, text, body: text ? JSON.parse(text) as any : null, cache: response.headers.get("cache-control") };
  };
  const returned = async (authorizationUrl: string) => (await fetch(authorizationUrl, { redirect: "manual" })).headers.get("location")!;
  const token = () => JSON.parse(readFileSync(file, "utf8")).servers.notes.tokens.access as string;
  return { ada: as("s-ada"), bia: as("s-bia"), loopback: as("loopback"), returned, token, listed: as("s-ada") };
}

describe("an MCP server's sign-in, by the session that started it", () => {
  it("is read, finished and cancelled only by its own session, and only once", async () => {
    const { ada, bia, loopback, returned, token, listed } = await serve();
    const started = await ada("POST", base);
    expect(started.status).toBe(200);
    expect(started.cache).toBe("no-store");
    expect(started.body.auth).toMatchObject({ phase: "waiting", pasteBack: true });
    const path = `${base}/${started.body.auth.flowId}`;
    const callbackUrl = await returned(started.body.auth.authorizationUrl);
    const code = new URL(callbackUrl).searchParams.get("code")!;

    // another administrator's session, and the computer's own, are other owners
    expect((await bia("POST", base)).status).toBe(409);
    for (const other of [bia, loopback]) {
      const read = await other("GET", path);
      expect(read.status).toBe(404);
      expect(read.text).not.toContain(started.body.auth.authorizationUrl);
      expect((await other("POST", path, { callbackUrl })).status).toBe(404);
      expect((await other("DELETE", path)).status).toBe(404);
    }
    expect(oauth.counts.token).toBe(0);
    expect(mcpOAuth.authState("notes", mcp.url)).not.toBe("signed-in");
    expect((await ada("GET", path)).body.auth.phase).toBe("waiting");

    // forged returns: not an address, no address, a second state, another flow's id, another content type
    expect((await ada("POST", path, { callbackUrl: "not an address" })).status).toBe(400);
    expect((await ada("POST", path, {})).status).toBe(400);
    expect((await ada("POST", path, { callbackUrl: `${callbackUrl}&state=duplicate` })).status).toBe(400);
    expect((await ada("POST", `${base}/00000000-0000-4000-8000-000000000000`, { callbackUrl })).status).toBe(404);
    expect((await ada("POST", path, JSON.stringify({ callbackUrl }), { "content-type": "text/plain" })).status).toBe(415);
    expect(oauth.counts.token).toBe(0);

    const completed = await ada("POST", path, { callbackUrl });
    expect(completed.status).toBe(200);
    expect(completed.body.auth.phase).toBe("succeeded");
    expect(completed.text).not.toContain(code);
    expect(oauth.counts.token).toBe(1);

    // the same return again, or by the other session, spends nothing more
    expect((await ada("POST", path, { callbackUrl })).status).toBe(409);
    expect((await bia("POST", path, { callbackUrl })).status).toBe(404);
    expect(oauth.counts.token).toBe(1);

    // the token is in no answer
    const stored = token();
    expect(oauth.isValid(`Bearer ${stored}`)).toBe(true);
    const lists = await listed("GET", "/api/mcp/servers/notes/sign-in/" + started.body.auth.flowId);
    for (const answer of [started, completed, lists, await ada("GET", "/api/mcp/servers"), await bia("GET", "/api/mcp/servers")]) {
      expect(answer.text).not.toContain(stored);
    }
    expect((await ada("GET", "/api/mcp/servers")).body.servers[0]).toMatchObject({ name: "notes", auth: "signed-in" });
  });

  it("is cancelled by its own session alone, which frees the server for another", async () => {
    const { ada, bia } = await serve();
    const started = await ada("POST", base);
    const path = `${base}/${started.body.auth.flowId}`;
    expect((await bia("DELETE", path)).status).toBe(404);
    expect((await ada("GET", path)).body.auth.phase).toBe("waiting");
    expect((await ada("DELETE", path)).status).toBe(200);
    expect((await ada("GET", path)).body.auth.phase).toBe("cancelled");
    expect((await bia("POST", base)).status).toBe(200);
  });

  it("is ended, with nothing finishing it, when its session ends while it was starting", async () => {
    const { ada, bia, returned } = await serve();
    const starting = ada("POST", base);
    live.delete("s-ada");
    const started = await starting;
    expect(started.status).toBe(401);
    expect(started.text).not.toContain("authorizationUrl");
    expect(oauth.counts.token).toBe(0);
    // the server is free again for another session, and the dead session's flow is gone
    const next = await bia("POST", base);
    expect(next.status).toBe(200);
    expect((await bia("GET", `${base}/${next.body.auth.flowId}`)).body.auth.phase).toBe("waiting");
    expect((await returned(next.body.auth.authorizationUrl)).length).toBeGreaterThan(0);
  });
});
