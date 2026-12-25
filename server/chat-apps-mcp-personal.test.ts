// Integration, with no double for the part under test: the real team connections host, the real `createPersonMcp`, the real
// `createChatAppsMcp` and `createChatApps`, against a fake HTTP MCP server that offers an app and records every Authorization
// header it receives. Two people, Ada and Ben, each with their own key for a server scoped "person".
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ownerTestSession } from "./testing/session.ts";
import type { Audience } from "./audience.ts";
import type { AppConfig } from "./config.ts";
import type { McpServerSpec } from "./contracts.ts";
import { APP_MIME, type AppPayload } from "../shared/app.ts";
import { createChatApps } from "./chat-apps.ts";
import { createChatAppsMcp, type ChatAppsMcpStore } from "./chat-apps-mcp.ts";
import { createPersonMcp } from "./host/person-mcp-view.ts";
import { createTeamConnectionsHost } from "./host/team-connections-host.ts";
import { McpOAuthManager } from "./mcp-oauth.ts";
import { personKey } from "./person-key.ts";
import type { McpRpcRequest } from "./routes/chat-apps.ts";
import type { BotRecord, Message } from "./store.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startFakeHttpMcp, type FakeHttpMcp } from "./testing/fake-http-mcp-server.ts";
import { usePlainFetchInTests } from "./safe-fetch.ts";

// The fake services this test starts listen on loopback, which the server never reaches.
usePlainFetchInTests();

const ADA = personKey({ id: "", email: "ada@acme.test" });
const BEN = personKey({ id: "", email: "ben@acme.test" });
const ADA_CHAT = "ada-chat";
const BEN_CHAT = "ben-chat";
const URI = "ui://notes/board.html";
const COMPANY = "Bearer the-company's-own";
const keyOf = (email: string) => `Bearer ${email}-key`;
const ADA_KEY = keyOf("ada@acme.test");
const BEN_KEY = keyOf("ben@acme.test");
const AUDIENCES: Record<string, Audience> = { [ADA_CHAT]: `member:${ADA}`, [BEN_CHAT]: `member:${BEN}` };
const TOOL = { name: "list_board", inputSchema: { type: "object" }, annotations: { readOnlyHint: true }, _meta: { ui: { resourceUri: URI } } };
const RESOURCE = { uri: URI, mimeType: APP_MIME, text: "<h1>board</h1>" };

const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => { for (const step of cleanup.splice(0).reverse()) await step(); });

const reportFor = (server: string) => ({
  tool: "mcp_app", server, serverInfo: { name: "fake", title: "Fake", version: "1" },
  definition: TOOL, call: { arguments: {}, toolUseId: "toolu_1" },
  result: { content: [{ type: "text", text: "Board" }] },
});

async function setup(options: { toolsDelayMs?: number } = {}) {
  const personal = await startFakeHttpMcp({ ...(options.toolsDelayMs ? { toolsDelayMs: options.toolsDelayMs } : {}), tools: [TOOL], resources: [RESOURCE], acceptBearer: (auth) => auth === ADA_KEY || auth === BEN_KEY });
  const company = await startFakeHttpMcp({ tools: [TOOL], resources: [RESOURCE], acceptBearer: (auth) => auth === COMPANY });
  cleanup.push(() => personal.close(), () => company.close());
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-chat-apps-personal-"));
  cleanup.push(() => removeTempDir(dataDir));
  const cfg = { mcpServers: {
    notes: { type: "http", url: personal.url, headers: { Authorization: "" }, enabled: true },
    wiki: { type: "http", url: company.url, headers: { Authorization: COMPANY }, enabled: true },
  } as Record<string, unknown> } as unknown as AppConfig;
  const requester: Record<string, string> = { [ADA_CHAT]: ADA, [BEN_CHAT]: BEN };
  const bot = { id: "shared", name: "Shared", color: "blue", threadId: "shared-main", approvalMode: "ask" } as unknown as BotRecord;
  const mountedOnBot = (): Record<string, McpServerSpec> => ({
    notes: { type: "http" as const, url: personal.url, headers: { Authorization: COMPANY } },
    wiki: { type: "http" as const, url: company.url, headers: { Authorization: COMPANY } },
  });
  const connections = createTeamConnectionsHost({
    team: { id: "team-acme-1", name: "Acme" }, dataDir, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
    audienceOf: (threadId) => AUDIENCES[threadId] ?? "team", requester: (threadId) => requester[threadId] ?? null,
    server: { available: () => true, manages: () => false, active: () => true, mayConnect: () => true, canChat: () => true, granted: () => true, botOwner: () => ADA, bots: () => [] },
    mint: () => "token", mcpOAuth: new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json") }),
    botMcp: mountedOnBot, isOwnerLive: () => true, composio: {} as never,
  });
  connections.scopes.set("mcp", "notes", "person");
  for (const [person, email] of [[ADA, "ada@acme.test"], [BEN, "ben@acme.test"]] as const) {
    connections.people.putKey(person, email, "notes", { url: personal.url, header: "Authorization", value: keyOf(email) });
    connections.people.setBot(person, "shared", ADA, true);
  }
  const personMcp = createPersonMcp({
    connections, audienceOf: (threadId) => AUDIENCES[threadId] ?? "team", stored: (name) => cfg.mcpServers?.[name], onlyHers: () => true, mounted: mountedOnBot,
  });

  const threads = new Map<string, Message[]>();
  const rows = (threadId: string) => threads.get(threadId) ?? threads.set(threadId, []).get(threadId)!;
  let next = 1;
  const store = {
    bot: (id: string) => (id === bot.id ? bot : undefined),
    botByThread: (threadId: string) => (threadId === ADA_CHAT || threadId === BEN_CHAT ? bot : undefined),
    groupByThread: () => undefined,
    messagesFor: rows,
    appendMessage: (threadId: string, message: Omit<Message, "id" | "at">): Message => {
      const full = { ...message, id: `m${next++}`, at: 1 } as Message;
      rows(threadId).push(full);
      return full;
    },
    patchMessage: () => null,
    projectBotForTask: () => null,
  } as unknown as ChatAppsMcpStore;
  const apps = createChatApps({ store: store as never, dataDir, sweeps: false, references: () => [] });
  const mcp = createChatAppsMcp({
    store, apps, storedServers: () => cfg.mcpServers!,
    mountedServers: (forBot) => connections.engineMcp(forBot as never),
    personMcp, oauth: connections.people.oauth(ADA) as never, startupProbes: false, log: () => {},
    // "Always allow" as it is saved: Ada's for her own server, the bot's for the company's.
    granted: (_bot, _threadId, server, tool, person) => tool === "list_board" && person === (server === "notes" ? ADA : null),
  });
  cleanup.push(() => { mcp.close(); apps.close(); });

  const show = (threadId: string, generation: string, server = "notes") => mcp.recordMcpAppCall({ bot, threadId, input: reportFor(server), generation });
  const row = (threadId: string, id: string) => rows(threadId).find((message) => message.id === id) as Message & { app: AppPayload };
  const click = (threadId: string, id: string, person: string | null, method: McpRpcRequest["method"], params: Record<string, unknown> = {}) =>
    mcp.rpc({ auth: ownerTestSession() as never, viewer: { person }, bot, threadId, row: row(threadId, id), method, params });
  const authorizations = (fake: FakeHttpMcp) => [...new Set(fake.seenHeaders.map((headers) => headers.authorization))];
  return { connections, mcp, personal, company, show, click, row, rows, authorizations };
}

describe("the screen of a server each person connects, with the real person view", () => {
  it("(1) is written in Ada's private chat from her turn, with the page read with her key alone", async () => {
    const { show, row, personal, authorizations, rows } = await setup();
    expect(await show(ADA_CHAT, "g1")).toEqual({ ok: true, messageId: "m1" });
    expect(row(ADA_CHAT, "m1").app).toMatchObject({ source: "mcp", doc: expect.stringMatching(/^[0-9a-f]{64}$/), mcp: { server: "notes", resourceUri: URI } });
    expect(row(ADA_CHAT, "m1").app.blocked).toBeUndefined();
    expect(rows(BEN_CHAT)).toEqual([]);
    expect(personal.reads).toEqual([URI]);
    expect(authorizations(personal)).toEqual([ADA_KEY]);
  });

  it("(2) opens and answers Ada's clicks in her chat with her key alone, never the company's", async () => {
    const { show, click, mcp, row, personal, authorizations } = await setup();
    await show(ADA_CHAT, "g1");
    expect(await mcp.viewerAccess(row(ADA_CHAT, "m1"), ADA_CHAT, { person: ADA })).toMatchObject({ can: { serverTools: true, serverResources: true } });
    const read = await click(ADA_CHAT, "m1", ADA, "resources/read", { uri: URI });
    expect(read.status).toBe(200);
    expect(JSON.stringify(read.body)).toContain("<h1>board</h1>");
    const call = await click(ADA_CHAT, "m1", ADA, "tools/call", { name: "list_board", arguments: {} });
    expect(call.status).toBe(200);
    expect(personal.calls).toEqual([{ name: "list_board", arguments: {} }]);
    expect(authorizations(personal)).toEqual([ADA_KEY]);
    expect(personal.seenHeaders.some((headers) => headers.authorization === COMPANY)).toBe(false);
  });

  it("(3) shuts Ben out of Ada's screen: not-yours, and not one more request reaches the server", async () => {
    const { show, click, mcp, row, personal } = await setup();
    await show(ADA_CHAT, "g1");
    const before = personal.seenHeaders.length;
    const readsBefore = personal.reads.length;
    expect(await mcp.viewerAccess(row(ADA_CHAT, "m1"), ADA_CHAT, { person: BEN })).toMatchObject({ can: { serverTools: false, serverResources: false }, blocked: { reason: "not-yours" } });
    for (const [method, params] of [["resources/read", { uri: URI }], ["tools/call", { name: "list_board", arguments: {} }], ["tools/list", {}]] as const) {
      expect(await click(ADA_CHAT, "m1", BEN, method, params)).toMatchObject({ status: 410, body: { blocked: { reason: "not-yours" } } });
    }
    expect(await click(ADA_CHAT, "m1", null, "tools/list")).toMatchObject({ status: 410, body: { blocked: { reason: "not-yours" } } });
    expect(personal.seenHeaders.length).toBe(before);
    expect(personal.reads.length).toBe(readsBefore);
    expect(personal.calls).toEqual([]);
  });

  it("(4) after Ada disconnects, her click is disconnected: no request, and never the company's sign-in", async () => {
    const { show, click, mcp, row, personal, connections } = await setup();
    await show(ADA_CHAT, "g1");
    connections.people.deleteKey(ADA, "notes");
    const before = personal.seenHeaders.length;
    for (const [method, params] of [["resources/read", { uri: URI }], ["tools/call", { name: "list_board", arguments: {} }], ["tools/list", {}]] as const) {
      const answer = await click(ADA_CHAT, "m1", ADA, method, params);
      expect(answer).toMatchObject({ status: 410, body: { blocked: { reason: "disconnected" } } });
      expect(answer.body).not.toHaveProperty("signIn");
    }
    expect(await mcp.viewerAccess(row(ADA_CHAT, "m1"), ADA_CHAT, { person: ADA })).toMatchObject({ can: { serverTools: false }, blocked: { reason: "disconnected" } });
    expect(personal.seenHeaders.length).toBe(before);
    expect(personal.calls).toEqual([]);
  });

  it("(4a) closes in the middle of a click: she disconnects while the tool list is awaited, and the call is never made", async () => {
    const { show, click, personal, connections } = await setup({ toolsDelayMs: 300 });
    await show(ADA_CHAT, "g1");
    const clicked = click(ADA_CHAT, "m1", ADA, "tools/call", { name: "list_board", arguments: {} });
    await vi.waitFor(() => expect(personal.delayedToolsLists).toBe(1));
    connections.people.deleteKey(ADA, "notes");
    const answer = await clicked;
    expect(answer).toMatchObject({ status: 410, body: { blocked: { reason: "disconnected" } } });
    expect(answer.body).not.toHaveProperty("signIn");
    expect(personal.calls).toEqual([]);
  });

  it("(4b) a new screen after she disconnects is not written, and no request is made for it", async () => {
    const { show, rows, personal, connections } = await setup();
    connections.people.deleteKey(ADA, "notes");
    expect(await show(ADA_CHAT, "g2")).toMatchObject({ ok: false, status: 404 });
    expect(rows(ADA_CHAT)).toEqual([]);
    expect(personal.seenHeaders).toEqual([]);
  });

  it("(5) never serves Ada's cached page to Ben: his own screen in his own chat is read again, with his key", async () => {
    const { show, click, personal } = await setup();
    await show(ADA_CHAT, "g1");
    await click(ADA_CHAT, "m1", ADA, "resources/read", { uri: URI });
    expect(personal.reads).toEqual([URI, URI]);
    expect(personal.readAuthorizations).toEqual([ADA_KEY, ADA_KEY]);
    await show(BEN_CHAT, "g2");
    expect(personal.reads).toEqual([URI, URI, URI]);
    expect(personal.readAuthorizations).toEqual([ADA_KEY, ADA_KEY, BEN_KEY]);
    expect(await click(BEN_CHAT, "m2", BEN, "resources/read", { uri: URI })).toMatchObject({ status: 200 });
    expect(personal.readAuthorizations.at(-1)).toBe(BEN_KEY);
    // and Ada's own repeated open is still hers, never Ben's key
    expect(personal.readAuthorizations.filter((auth) => auth === ADA_KEY).length).toBe(2);
    expect(personal.seenHeaders.every((headers) => headers.authorization === ADA_KEY || headers.authorization === BEN_KEY)).toBe(true);
  });

  it("(6) a company server with another name goes on as before: the company's sign-in, no per-person check", async () => {
    const { show, click, row, company, personal } = await setup();
    expect(await show(ADA_CHAT, "g1", "wiki")).toEqual({ ok: true, messageId: "m1" });
    expect(row(ADA_CHAT, "m1").app.blocked).toBeUndefined();
    // anyone who may open the conversation's screen gets the company's server, as always
    expect(await click(ADA_CHAT, "m1", BEN, "resources/read", { uri: URI })).toMatchObject({ status: 200 });
    expect(await click(ADA_CHAT, "m1", ADA, "tools/call", { name: "list_board", arguments: {} })).toMatchObject({ status: 200 });
    expect([...new Set(company.seenHeaders.map((headers) => headers.authorization))]).toEqual([COMPANY]);
    expect(personal.seenHeaders).toEqual([]);
  });
});
