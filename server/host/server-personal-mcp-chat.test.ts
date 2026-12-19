// The chat's own ways to a person's own server, on a server: the bot's Sign in card and its mcp_server test act for the
// person with the bot that asked, and say where each person signs in (2026-12-17-21, PR 2). Fake providers on loopback.
import { mkdtempSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { WireMessage as Message } from "../../shared/wire.ts";
import type { AppConfig } from "../config.ts";
import type { McpServerSpec } from "../contracts.ts";
import { McpOAuthManager, type McpSignInPhase } from "../mcp-oauth.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { startFakeHttpMcp, type FakeHttpMcp } from "../testing/fake-http-mcp-server.ts";
import { startFakeOAuth, type FakeOAuth } from "../testing/fake-oauth-server.ts";
import { createMcpChat } from "./mcp-chat.ts";
import { isCardOwnerLive } from "./mcp-sign-in-cards.ts";
import { createTeamConnectionsHost } from "./team-connections-host.ts";
import { usePlainFetchInTests } from "../safe-fetch.ts";

// The fake services this test starts listen on loopback, which the server never reaches.
usePlainFetchInTests();

const ADA = personKeyOf("id-ada"), BIA = personKeyOf("id-bia");
const PUBLIC = "https://dmz.example.test";
const signedIn = (id: string): RequestAuth => ({ kind: "session", via: "cookie", scopes: ["client"], session: {
  id: `s-${id}`, tokenHash: "0".repeat(64), label: id, scopes: ["client"], createdAt: 1, lastSeenAt: 1, expiresAt: 9_000_000_000_000,
  email: `${id}@acme.test`, userId: id, identityPerson: true,
} });
const REQUEST = { headers: { host: "dmz.example.test", origin: PUBLIC } } as unknown as IncomingMessage;

let oauth: FakeOAuth, mcp: FakeHttpMcp;
afterEach(async () => { await oauth?.close(); await mcp?.close(); });

async function setup(options: { preRegistered?: boolean } = {}) {
  oauth = await startFakeOAuth({});
  mcp = await startFakeHttpMcp({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-own-chat-"));
  const cfg = { mcpServers: { notes: { type: "http", url: mcp.url, headers: {}, enabled: true, ...(options.preRegistered ? { oauth: { clientId: "registered-app" } } : {}) } } } as unknown as AppConfig;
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
  const isOwnerLive = (owner: string) => isCardOwnerLive(store, owner);
  const onSettled = (name: string, phase: McpSignInPhase, owner: string) => chat.mcpSignInCards.settled(name, phase, owner);
  const mcpOAuth = new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json"), isOwnerLive, onSettled });
  const host = createTeamConnectionsHost({
    team: { id: "in_0123", name: "this server" },
    server: { available: () => true, manages: () => false, active: () => true, mayConnect: () => true, canChat: () => true, botOwner: () => BIA, bots: () => [] },
    dataDir, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
    audienceOf: (threadId) => (threadId === "ada-chat" ? `member:${ADA}` : "team"), requester: () => ADA, mint: () => "tok",
    mcpOAuth, botMcp: () => ({ notes: { type: "http", url: mcp.url, headers: {} } as McpServerSpec }), isOwnerLive, onSettled,
    composio: { configured: () => false, mcpIntegration: async () => null, connectedServices: async () => ({}) } as never,
  });
  host.scopes.set("mcp", "notes", "person");
  host.people.setBot(ADA, bot.id, BIA, true);
  const chat = createMcpChat({
    store: store as never, cfg, mcpOAuth, teamConnections: host, mcpServersHost: {} as never,
    managedPolicy: { current: () => null, mcpRefusal: () => undefined, mcpAllowed: () => true, botMcpRefusal: () => undefined } as never,
    secretCards: () => ({}) as never, mcpConfig: () => ({}) as never, threadLanguage: () => undefined,
    answerCardNode: () => true, followCard: () => {}, fullAccessForSource: () => false, cloudGuestDriven: () => false,
    liveTurnByThread: new Map(), broadcast: () => {}, publicOrigins: () => [PUBLIC], threadVisible: () => true,
  });
  const tool = (threadId: string) => chat.mcpServerDeps(bot as never, threadId, "gen");
  const askToSignIn = (threadId: string) => tool(threadId).requestSignIn("notes", cfg.mcpServers!.notes as never);
  const card = () => store.messagesFor("ada-chat").at(-1)!;
  const press = (auth: RequestAuth, action: string) => chat.mcpSignInCards.route(action, action === "status" ? "GET" : "POST", { auth, req: REQUEST, threadId: "ada-chat", message: card() });
  return { host, tool, askToSignIn, press, card };
}

describe("the chat's ways to a person's own server, on a server", () => {
  it("the Sign in card signs the person of the chat in, and nobody else can press it", async () => {
    const { host, tool, askToSignIn, press } = await setup();
    expect(askToSignIn("ada-chat")).toEqual({ posted: true });
    expect(await press(signedIn("id-bia"), "authorize")).toMatchObject({ status: 409 });
    const started = await press(signedIn("id-ada"), "authorize");
    expect(started.status).toBe(200);
    const back = new URL((await fetch(String(started.body.url), { redirect: "manual" })).headers.get("location")!);
    expect((await host.mcpCallback(back.host, back.search, { person: () => ADA })).status).toBe(200);
    expect(await press(signedIn("id-ada"), "status")).toMatchObject({ body: { connected: true } });
    expect(host.people.oauth(ADA).authState("notes", mcp.url)).toBe("signed-in");
    expect(tool("ada-chat").testAs("notes", mcp.url)).not.toBeNull();
    expect(tool("sales-room").testAs("notes", mcp.url)).toBeNull();
  });

  it("sends the person to My connections where the card can't finish the sign-in", async () => {
    const { askToSignIn, press, card } = await setup({ preRegistered: true });
    askToSignIn("ada-chat");
    expect(card().connector).toMatchObject({ slug: "notes" });
    expect(await press(signedIn("id-ada"), "authorize")).toMatchObject({ status: 409, body: { error: "Finish this sign-in in Apps → My connections." } });
  });

  it("says where each person signs in, on a server, where a room asks", async () => {
    const { askToSignIn } = await setup();
    const refused = askToSignIn("sales-room") as { status: number; error: string };
    expect(refused.status).toBe(409);
    expect(refused.error).toContain("My connections");
    expect(refused.error).not.toContain("Cloud");
  });
});
