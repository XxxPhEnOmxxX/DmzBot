// The company's sign-in to an MCP server, on a server, is finished only in the browser of the person who started it,
// while they may still manage connectors (2026-12-17-45). A fake authorization server and MCP server on loopback.
import { mkdtempSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { WireMessage as Message } from "../../shared/wire.ts";
import type { AppConfig } from "../config.ts";
import { createMcpChat } from "../host/mcp-chat.ts";
import { isCardOwnerLive } from "../host/mcp-sign-in-cards.ts";
import { createTeamConnectionsHost } from "../host/team-connections-host.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { personKeyOf } from "../person-key.ts";
import { useIdentityGate, type RequestAuth } from "../request-auth.ts";
import { IDENTITY_SESSION_COOKIE } from "../identity/server-mode.ts";
import { startFakeHttpMcp, type FakeHttpMcp } from "../testing/fake-http-mcp-server.ts";
import { startFakeOAuth, type FakeOAuth, type FakeOAuthOptions } from "../testing/fake-oauth-server.ts";
import "../server-line-packs.ts";
import { createMcpServerRoutes, type McpServerRouteDeps } from "./mcp-servers.ts";
import { dispatchRoutes } from "./table.ts";
import { callbackBrowser } from "./team-connections.ts";
import { usePlainFetchInTests } from "../safe-fetch.ts";

// The fake services this test starts listen on loopback, which the server never reaches.
usePlainFetchInTests();

const ADA = personKeyOf("id-ada"), BIA = personKeyOf("id-bia");
const PUBLIC = "https://dmz.example.test";
const session = (id: string) => ({
  id: `s-${id}`, tokenHash: "0".repeat(64), label: id, scopes: ["admin" as const, "client" as const], createdAt: 1, lastSeenAt: 1, expiresAt: 9_000_000_000_000,
  email: `${id}@acme.test`, userId: id, identityPerson: true,
});
const signedIn = (id: string): RequestAuth => ({ kind: "session", via: "cookie", scopes: ["admin", "client"], session: session(id), principal: { permissions: new Set(["connectors.manage"]) } } as unknown as RequestAuth);
const REQUEST = { headers: { host: "dmz.example.test", origin: PUBLIC, "sec-fetch-site": "same-origin" }, socket: {} } as unknown as IncomingMessage;
const at = (person: string | null, manages = true) => ({ person: () => person, manages: () => manages });

let oauth: FakeOAuth, mcp: FakeHttpMcp;
afterEach(async () => { useIdentityGate(undefined); await oauth?.close(); await mcp?.close(); });

async function setup(options: FakeOAuthOptions = {}) {
  oauth = await startFakeOAuth(options);
  mcp = await startFakeHttpMcp({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-company-sign-in-"));
  const cfg = { mcpServers: { notes: { type: "http", url: mcp.url, headers: {}, enabled: true } } } as unknown as AppConfig;
  const threads = new Map<string, Message[]>();
  let made = 0;
  const bot = { id: "bias", name: "Scout", color: "#000" };
  const store = {
    messagesFor: (threadId: string) => threads.get(threadId) ?? [],
    appendMessage: (threadId: string, message: Omit<Message, "id" | "at">) => {
      const row = { ...message, id: `msg-${++made}`, at: Date.now() } as Message;
      threads.set(threadId, [...(threads.get(threadId) ?? []), row]);
      return row;
    },
    patchMessage: (threadId: string, id: string, patch: Partial<Message>) => {
      const rows = threads.get(threadId) ?? [];
      const index = rows.findIndex((row) => row.id === id);
      rows[index] = { ...rows[index]!, ...patch };
      return rows[index]!;
    },
    groupByThread: () => undefined, bot: () => bot, botByThread: () => bot, bots: [bot],
  };
  const isOwnerLive = (owner: string) => owner.startsWith("card:") ? isCardOwnerLive(store, owner) : true;
  const mcpOAuth: McpOAuthManager = new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json"), isOwnerLive, onSettled: (name, phase, owner) => chat.mcpSignInCards.settled(name, phase, owner) });
  const host = createTeamConnectionsHost({
    team: { id: "in_0123", name: "this server" },
    server: { available: () => true, manages: () => true, active: () => true, mayConnect: () => true, canChat: () => true, botOwner: () => BIA, bots: () => [] },
    dataDir, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
    audienceOf: () => "team", requester: () => ADA, mint: () => "tok", mcpOAuth, botMcp: () => ({}), isOwnerLive,
    composio: { configured: () => false } as never,
  });
  const chat = createMcpChat({
    store: store as never, cfg, mcpOAuth, teamConnections: host, mcpServersHost: {} as never,
    managedPolicy: { current: () => null, mcpRefusal: () => undefined, mcpAllowed: () => true, botMcpRefusal: () => undefined } as never,
    secretCards: () => ({}) as never, mcpConfig: () => ({}) as never, threadLanguage: () => undefined,
    answerCardNode: () => true, followCard: () => {}, fullAccessForSource: () => false, cloudGuestDriven: () => false,
    liveTurnByThread: new Map(), broadcast: () => {}, publicOrigins: () => [PUBLIC], threadVisible: () => true,
  });
  const route = createMcpServerRoutes({
    cfg, bot: () => null, sessions: { isLive: () => true }, mcpOAuth, teamConnections: host,
    fallbackPublicUrl: PUBLIC, savedCustomDomain: () => null,
  } as unknown as McpServerRouteDeps);
  const screen = async (auth: RequestAuth, path: string, body: Record<string, unknown> = {}) => {
    const answers: Array<{ status: number; body: any }> = [];
    const full = `/api/mcp/servers/notes/${path}`;
    await dispatchRoutes([route], {
      req: { ...REQUEST, headers: { ...REQUEST.headers, "content-type": "application/json" } } as IncomingMessage,
      res: { setHeader: () => {} } as unknown as ServerResponse, url: new URL(full, PUBLIC), path: full, method: "POST", auth,
      json: (_res, status, answer) => { answers.push({ status, body: answer }); }, readBody: async () => body,
    });
    return answers[0]!;
  };
  chat.mcpSignInCards.request({ bot, threadId: "room" }, "notes", cfg.mcpServers!.notes as never);
  const card = async (auth: RequestAuth) => chat.mcpSignInCards.route("authorize", "POST", { auth, req: REQUEST, threadId: "room", message: store.messagesFor("room").at(-1)! });
  const approve = async (url: string) => new URL((await fetch(url, { redirect: "manual" })).headers.get("location")!);
  const connected = () => mcpOAuth.authState("notes", mcp.url) === "signed-in";
  return { host, screen, card, approve, connected };
}

const STARTS = {
  "the MCP servers screen": async (app: Awaited<ReturnType<typeof setup>>, id: string) => (await app.screen(signedIn(id), "sign-in")).body.auth.authorizationUrl as string,
  "the card in a chat": async (app: Awaited<ReturnType<typeof setup>>, id: string) => (await app.card(signedIn(id))).body.url as string,
};

describe.each(Object.entries(STARTS))("the company's sign-in started from %s", (_where, start) => {
  it.each([
    ["another administrator's browser", at(BIA)],
    ["a member's browser", at(BIA, false)],
    ["a browser signed in to nobody", at(null)],
    ["the starter's browser after they lost the permission", at(ADA, false)],
    ["a caller that doesn't say who is there", undefined],
  ])("is not finished from %s, and stays for whoever started it", async (_who, browser) => {
    const app = await setup();
    const back = await app.approve(await start(app, "id-ada"));
    const answer = await app.host.mcpCallback(back.host, back.search, browser);
    expect(answer.status).toBe(403);
    expect(oauth.counts.token).toBe(0);
    expect(app.connected()).toBe(false);
    expect((await app.host.mcpCallback(back.host, back.search, at(ADA))).status).toBe(200);
    expect(app.connected()).toBe(true);
  });
});

describe("the company's sign-in, on a server", () => {
  it("passes to whoever presses the card last, and the link made for the one before finishes nothing", async () => {
    const app = await setup();
    const first = await app.approve((await app.card(signedIn("id-ada"))).body.url as string);
    const second = await app.approve((await app.card(signedIn("id-bia"))).body.url as string);
    expect((await app.host.mcpCallback(first.host, first.search, at(ADA))).status).toBe(400);
    expect((await app.host.mcpCallback(second.host, second.search, at(BIA))).status).toBe(200);
  });

  it("is not started for a session that is nobody's", async () => {
    const app = await setup();
    const nobody = { kind: "session", via: "cookie", scopes: ["admin", "client"], session: { ...session("id-ada"), identityPerson: false }, principal: { permissions: new Set(["connectors.manage"]) } } as unknown as RequestAuth;
    expect((await app.screen(nobody, "sign-in")).status).toBe(409);
    expect((await app.card(nobody)).status).toBe(409);
    expect(oauth.counts.register).toBe(0);
  });

  it("takes a pasted address only from the session that started it", async () => {
    const app = await setup({ refuseRedirect: (uri) => uri.startsWith("https:") });
    const started = (await app.screen(signedIn("id-ada"), "sign-in")).body.auth;
    const back = await app.approve(started.authorizationUrl);
    expect((await app.screen(signedIn("id-bia"), `sign-in/${started.flowId}`, { callbackUrl: back.href })).status).toBe(404);
    expect((await app.screen(signedIn("id-ada"), `sign-in/${started.flowId}`, { callbackUrl: back.href })).status).toBe(200);
  });

  it("reads who is at the browser, and what they may do now, from the identity session's cookie", () => {
    let permissions = new Set(["connectors.manage"]);
    useIdentityGate({ session: (token: string) => token === "ada-token" ? { record: session("id-ada"), mustChangePassword: false, principal: { permissions } } : null } as never);
    const browser = callbackBrowser({ headers: { cookie: `${IDENTITY_SESSION_COOKIE}=ada-token` } } as IncomingMessage);
    expect([browser.person(), browser.manages()]).toEqual([ADA, true]);
    permissions = new Set();
    expect(browser.manages()).toBe(false);
    const stranger = callbackBrowser({ headers: {} } as IncomingMessage);
    expect([stranger.person(), stranger.manages()]).toEqual([null, false]);
  });
});
