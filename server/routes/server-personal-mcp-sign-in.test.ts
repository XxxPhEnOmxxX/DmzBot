// A person's own sign-in to a server comes back to this server's public address, or is pasted back where the provider
// accepts only this computer's (2026-12-17-21, PR 2). A fake authorization server and a fake MCP server on loopback.
import { mkdtempSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { AppConfig } from "../config.ts";
import type { McpServerSpec } from "../contracts.ts";
import "../server-line-packs.ts";
import { createTeamConnectionsHost } from "../host/team-connections-host.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { startFakeHttpMcp, type FakeHttpMcp } from "../testing/fake-http-mcp-server.ts";
import { startFakeOAuth, type FakeOAuth, type FakeOAuthOptions } from "../testing/fake-oauth-server.ts";
import { createTeamConnectionRoutes, MY_CONNECTIONS_PATH } from "./team-connections.ts";
import { usePlainFetchInTests } from "../safe-fetch.ts";

// The fake services this test starts listen on loopback, which the server never reaches.
usePlainFetchInTests();

const ADA = personKeyOf("id-ada"), BIA = personKeyOf("id-bia");
const PUBLIC = "https://dmz.example.test";
const signedIn = (id: string): RequestAuth => ({ kind: "session", via: "cookie", scopes: ["client"], session: {
  id: `s-${id}`, tokenHash: "0".repeat(64), label: id, scopes: ["client"], createdAt: 1, lastSeenAt: 1, expiresAt: 9_000_000_000_000,
  email: `${id}@acme.test`, userId: id, identityPerson: true,
} });
const ada = () => signedIn("id-ada"), bia = () => signedIn("id-bia");

let oauth: FakeOAuth, mcp: FakeHttpMcp;
afterEach(async () => { await oauth?.close(); await mcp?.close(); });

async function setup(publicOrigin: string | null, options: FakeOAuthOptions = {}) {
  oauth = await startFakeOAuth(options);
  mcp = await startFakeHttpMcp({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-own-sign-in-"));
  const cfg = { mcpServers: { notes: { type: "http", url: mcp.url, headers: {}, enabled: true } } } as unknown as AppConfig;
  const host = createTeamConnectionsHost({
    team: { id: "in_0123", name: "this server" },
    server: { available: () => true, manages: () => false, active: () => true, mayConnect: () => true, canChat: () => true, botOwner: () => ADA, bots: () => [] },
    dataDir, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
    audienceOf: (threadId) => (threadId === "ada-chat" ? `member:${ADA}` : "team"), requester: () => ADA, mint: () => "tok",
    mcpOAuth: new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json") }),
    botMcp: () => ({ notes: { type: "http", url: mcp.url, headers: {} } as McpServerSpec }), isOwnerLive: () => true,
    composio: { configured: () => false, mcpIntegration: async () => null, connectedServices: async () => ({}) } as never,
  });
  host.scopes.set("mcp", "notes", "person");
  const route = createTeamConnectionRoutes({ host, cfg: () => cfg, composio: { configured: () => false } as never, publicOrigin });
  const call = async (auth: RequestAuth, method: string, path: string, body: Record<string, unknown> = {}) => {
    const answers: Array<{ status: number; body: any }> = [];
    await route({
      req: { headers: {} } as IncomingMessage, res: { setHeader: () => {} } as unknown as ServerResponse, url: new URL(`http://localhost${path}`), path, method, auth,
      json: (_res, status, answer) => { answers.push({ status, body: answer }); }, readBody: async () => body,
    });
    return answers[0]!;
  };
  /** The provider approves, as the person's browser would be sent back. */
  const approve = async (authorizationUrl: string) => new URL((await fetch(authorizationUrl, { redirect: "manual" })).headers.get("location")!);
  const listed = async (auth: RequestAuth) => (await call(auth, "GET", MY_CONNECTIONS_PATH)).body.mcp[0] as { connected: boolean; how: string | null; signIn?: string };
  return { host, call, approve, listed };
}
const SIGN_IN = `${MY_CONNECTIONS_PATH}/mcp/notes/sign-in`;

describe("a person's own sign-in on a server", () => {
  it("comes back to the public address, and serves only them", async () => {
    const { host, call, approve, listed } = await setup(PUBLIC);
    const started = await call(ada(), "POST", SIGN_IN);
    expect(started.status).toBe(200);
    const back = await approve(started.body.auth.authorizationUrl);
    expect(back.origin + back.pathname).toBe(`${PUBLIC}/mcp-oauth/callback`);
    expect((await host.mcpCallback(back.host, back.search, { person: () => ADA })).status).toBe(200);
    expect(await listed(ada())).toMatchObject({ connected: true, how: "sign-in" });
    expect(await listed(bia())).toMatchObject({ connected: false });
    const mounted = await host.turnMcp({ id: "adas", name: "Ada's" }, "ada-chat", "gen");
    expect(oauth.isValid((mounted.notes as { headers: Record<string, string> }).headers.Authorization)).toBe(true);
    expect(JSON.stringify(await listed(ada()))).not.toMatch(/at_|rt_/);
  });

  it.each([
    ["another person's browser", { person: () => BIA }],
    ["a browser signed in to nobody", { person: () => null }],
    ["a caller that doesn't say who is there", undefined],
  ])("is not finished from %s, and stays for its own person", async (_who, browser) => {
    const { host, call, approve, listed } = await setup(PUBLIC);
    const back = await approve((await call(ada(), "POST", SIGN_IN)).body.auth.authorizationUrl);
    const answer = await host.mcpCallback(back.host, back.search, browser);
    expect(answer.status).toBe(403);
    expect(answer.text).toContain("your own account");
    expect(answer.text).not.toMatch(/ada|bia|acme/i);
    expect(oauth.counts.token).toBe(0);
    expect(await listed(ada())).toMatchObject({ connected: false });
    expect(await listed(bia())).toMatchObject({ connected: false });
    expect((await host.mcpCallback(back.host, back.search, { person: () => ADA })).status).toBe(200);
    expect(await listed(ada())).toMatchObject({ connected: true });
  });

  it("says it in the browser's language", async () => {
    const { host, call, approve } = await setup(PUBLIC);
    const back = await approve((await call(ada(), "POST", SIGN_IN)).body.auth.authorizationUrl);
    expect((await host.mcpCallback(back.host, back.search, { person: () => null, language: "pt-BR,pt;q=0.9" })).text).toContain("sua própria conta");
  });

  it("is not started without a public address, and the list says why", async () => {
    const { call, listed } = await setup(null);
    const answer = await call(ada(), "POST", SIGN_IN);
    expect(answer.status).toBe(409);
    expect(answer.body.errorKey).toBe("serverError.connections.noPublicAddress");
    expect(await listed(ada())).toMatchObject({ signIn: "no-public-address" });
    expect(oauth.counts.register).toBe(0);
  });

  it("takes the address pasted back, from their own session only, where the provider refuses this server's", async () => {
    const { call, approve, listed } = await setup(PUBLIC, { refuseRedirect: (uri) => uri.startsWith("https:") });
    const started = (await call(ada(), "POST", SIGN_IN)).body.auth;
    expect(started).toMatchObject({ pasteBack: true, flowId: expect.any(String) });
    const back = await approve(started.authorizationUrl);
    expect(back.hostname).toBe("127.0.0.1");
    const pasted = `${SIGN_IN}/${started.flowId}`;
    // The provider's redirect isn't followed here: their own browser would be on another computer.
    expect((await call(bia(), "POST", pasted, { callbackUrl: back.href })).status).toBe(404);
    expect((await call(ada(), "POST", pasted, {})).status).toBe(400);
    const done = await call(ada(), "POST", pasted, { callbackUrl: back.href });
    expect(done.status).toBe(200);
    expect(JSON.stringify(done.body)).not.toMatch(/at_|rt_|code_/);
    expect(await listed(ada())).toMatchObject({ connected: true, how: "sign-in" });
  });
});
