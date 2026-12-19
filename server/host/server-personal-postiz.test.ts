// Postiz on a server, each person their own: the company sets the address, and a person signs in (Postiz Cloud) or gives
// their own API key, each sent to the endpoint that takes it (2026-12-17-21, PR 2). A fake Postiz on loopback.
import { mkdtempSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { postizKeyUrl, postizSignInUrl } from "../postiz/connection.ts";
import type { AppConfig } from "../config.ts";
import type { McpServerSpec } from "../contracts.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createTeamConnectionRoutes, MY_CONNECTIONS_PATH } from "../routes/team-connections.ts";
import { FAKE_POSTIZ_KEY, startFakePostiz, type FakePostiz } from "../testing/fake-postiz.ts";
import { createTeamConnectionsHost } from "./team-connections-host.ts";
import { usePlainFetchInTests } from "../safe-fetch.ts";

// The fake services this test starts listen on loopback, which the server never reaches.
usePlainFetchInTests();

const ADA = personKeyOf("id-ada");
const PUBLIC = "https://dmz.example.test";
const ada: RequestAuth = { kind: "session", via: "cookie", scopes: ["client"], session: {
  id: "s-ada", tokenHash: "0".repeat(64), label: "ada", scopes: ["client"], createdAt: 1, lastSeenAt: 1, expiresAt: 9_000_000_000_000,
  email: "ada@acme.test", userId: "id-ada", identityPerson: true,
} };

let postiz: FakePostiz;
beforeEach(async () => { postiz = await startFakePostiz(); vi.stubEnv("DMZ_POSTIZ_CLOUD_URL", postiz.url); });
afterEach(async () => { vi.unstubAllEnvs(); await postiz.close(); });

/** `address`: the company's own Postiz server, when it isn't Postiz Cloud. The entry is as the card leaves it. */
function setup(address?: string) {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-own-postiz-"));
  const cfg = { ...(address ? { postiz: { url: address } } : {}), mcpServers: { postiz: { type: "http", url: postizSignInUrl(), headers: {}, enabled: true } } } as unknown as AppConfig;
  const host = createTeamConnectionsHost({
    team: { id: "in_0123", name: "this server" },
    server: { available: () => true, manages: () => false, active: () => true, mayConnect: () => true, canChat: () => true, botOwner: () => ADA, bots: () => [] },
    dataDir, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
    audienceOf: (threadId) => (threadId === "ada-chat" ? `member:${ADA}` : "team"), requester: () => ADA, mint: () => "tok",
    mcpOAuth: new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json") }),
    botMcp: () => ({ postiz: { type: "http", url: (cfg.mcpServers!.postiz as { url: string }).url, headers: {} } as McpServerSpec }), isOwnerLive: () => true,
    composio: { configured: () => false, mcpIntegration: async () => null, connectedServices: async () => ({}) } as never,
  });
  host.scopes.set("mcp", "postiz", "person");
  const route = createTeamConnectionRoutes({ host, cfg: () => cfg, composio: { configured: () => false } as never, publicOrigin: PUBLIC });
  const call = async (method: string, path: string, body: Record<string, unknown> = {}) => {
    const answers: Array<{ status: number; body: any }> = [];
    await route({
      req: { headers: {} } as IncomingMessage, res: { setHeader: () => {} } as unknown as ServerResponse, url: new URL(`http://localhost${path}`), path, method, auth: ada,
      json: (_res, status, answer) => { answers.push({ status, body: answer }); }, readBody: async () => body,
    });
    return answers[0]!;
  };
  const listed = async () => (await call("GET", MY_CONNECTIONS_PATH)).body.mcp[0];
  const mounted = async () => (await host.turnMcp({ id: "adas", name: "Ada's" }, "ada-chat", "gen")).postiz as { url: string; headers: Record<string, string> } | undefined;
  return { host, cfg, call, listed, mounted };
}
const MINE = `${MY_CONNECTIONS_PATH}/mcp/postiz`;

describe("a person's own Postiz", () => {
  it("takes their key at the key endpoint, though the entry is the sign-in one", async () => {
    const { call, listed, mounted } = setup();
    expect(await listed()).toMatchObject({ offers: "sign-in", key: true });
    expect((await call("PUT", `${MINE}/key`, { value: FAKE_POSTIZ_KEY, url: postizKeyUrl(postiz.url) })).status).toBe(200);
    expect(await listed()).toMatchObject({ connected: true, how: "key" });
    expect(await mounted()).toMatchObject({ url: postizKeyUrl(postiz.url), headers: { Authorization: `Bearer ${FAKE_POSTIZ_KEY}` } });
  });

  it("signs in on Postiz Cloud, at the sign-in endpoint, even while the entry is a key one", async () => {
    const { host, cfg, call, listed, mounted } = setup();
    (cfg.mcpServers!.postiz as { url: string }).url = postizKeyUrl(postiz.url);
    const started = (await call("POST", `${MINE}/sign-in`)).body.auth;
    const back = new URL((await fetch(started.authorizationUrl, { redirect: "manual" })).headers.get("location")!);
    expect((await host.mcpCallback(back.host, back.search, { person: () => ADA })).status).toBe(200);
    expect(await listed()).toMatchObject({ connected: true, how: "sign-in" });
    expect(await mounted()).toMatchObject({ url: postizSignInUrl(), headers: { Authorization: `Bearer ${postiz.issued[0]}` } });
    expect((await call("DELETE", MINE)).status).toBe(200);
    expect(await mounted()).toBeUndefined();
  });

  it("is key only on the company's own Postiz, and the key goes there", async () => {
    const { cfg, call, listed, mounted } = setup("https://social.acme.example");
    expect(await listed()).toMatchObject({ offers: "key", host: "social.acme.example" });
    expect((await call("POST", `${MINE}/sign-in`)).status).toBe(400);
    expect((await call("PUT", `${MINE}/key`, { value: "ada-postiz-key-0001" })).status).toBe(200);
    expect(await mounted()).toMatchObject({ url: "https://social.acme.example/mcp" });
    // The company moves it: the key saved for the old address is sent nowhere.
    cfg.postiz = { url: "https://other.acme.example" } as AppConfig["postiz"];
    expect(await mounted()).toBeUndefined();
    expect(postiz.counts.register).toBe(0);
  });
});
