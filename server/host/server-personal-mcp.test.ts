// Server mode: an MCP server becomes each person's own only when someone who manages connectors chooses it, server by
// server; from then on each person's login or key serves their own turns alone (2026-12-17-21, PR 2).
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Audience } from "../audience.ts";
import type { AppConfig } from "../config.ts";
import type { McpServerSpec } from "../contracts.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { McpOAuthStore } from "../mcp-oauth-store.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createTeamConnectionRoutes, CONNECTION_SCOPES_PATH, MY_CONNECTIONS_PATH } from "../routes/team-connections.ts";
import { startFakeOAuth, type FakeOAuth } from "../testing/fake-oauth-server.ts";
import { createTeamConnectionsHost } from "./team-connections-host.ts";
import { usePlainFetchInTests } from "../safe-fetch.ts";

// The fake services this test starts listen on loopback, which the server never reaches.
usePlainFetchInTests();

const ADA = personKeyOf("id-ada"), BIA = personKeyOf("id-bia"), ADM = personKeyOf("id-admin");
const AUDIENCES: Record<string, Audience> = { "ada-chat": `member:${ADA}`, "bia-chat": `member:${BIA}`, "adm-chat": `member:${ADM}`, "room-chat": "room:launch", "adm-routine": `member:${ADM}` };
const OWNERS: Record<string, string | null> = { adas: ADA, bias: BIA, shared: null };
const notes = (headers: Record<string, string> = {}, extra: Record<string, unknown> = {}) => ({ type: "http", url: "https://notes.example/mcp", headers, enabled: true, ...extra });

const signedIn = (id: string): RequestAuth => ({ kind: "session", via: "cookie", scopes: ["client"], session: {
  id: `s-${id}`, tokenHash: "0".repeat(64), label: id, scopes: ["client"], createdAt: 1, lastSeenAt: 1, expiresAt: 9_000_000_000_000,
  email: `${id}@acme.test`, userId: id, identityPerson: true,
} });
const ada = () => signedIn("id-ada"), bia = () => signedIn("id-bia"), admin = () => signedIn("id-admin");

function setup(servers: Record<string, unknown> = { notes: notes() }, extra: Partial<AppConfig> = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-mcp-"));
  const cfg = { mcpServers: servers, ...extra } as unknown as AppConfig;
  const requester: Record<string, string> = { "ada-chat": ADA, "bia-chat": BIA, "adm-chat": ADM, "room-chat": ADA };
  const state = { available: true, gone: new Set<string>() };
  const host = createTeamConnectionsHost({
    team: { id: "in_0123", name: "this server" },
    server: {
      available: () => state.available, manages: (person) => person === ADM, active: (person) => !state.gone.has(person),
      mayConnect: () => true, canChat: () => true, botOwner: (botId) => OWNERS[botId] ?? null, bots: () => [{ id: "adas", name: "Ada's", sharedFolder: false }],
    },
    dataDir, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
    audienceOf: (threadId) => AUDIENCES[threadId] ?? "team", requester: (threadId) => requester[threadId] ?? null,
    // A routine's turn: nobody asked for it in the chat, and it acts for its author.
    turnActor: (threadId) => (threadId === "adm-routine" ? ADM : requester[threadId] ?? null),
    mint: () => "tok", mcpOAuth: new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json") }),
    botMcp: () => Object.fromEntries(Object.entries(cfg.mcpServers ?? {}).map(([name, raw]) => {
      const server = raw as { url: string; headers: Record<string, string> };
      return [name, { type: "http", url: server.url, headers: server.headers } as McpServerSpec];
    })),
    isOwnerLive: () => true,
    composio: { configured: () => false, mcpIntegration: async () => null, connectedServices: async () => ({}) } as never,
  });
  const route = createTeamConnectionRoutes({ host, cfg: () => cfg, composio: { configured: () => false } as never, publicOrigin: null });
  const call = async (auth: RequestAuth, method: string, path: string, body: Record<string, unknown> = {}) => {
    const answers: Array<{ status: number; body: any }> = [];
    await route({
      req: { headers: {} } as IncomingMessage, res: { setHeader: () => {} } as unknown as ServerResponse, url: new URL(`http://localhost${path}`), path, method, auth,
      json: (_res, status, answer) => { answers.push({ status, body: answer }); }, readBody: async () => body,
    });
    return answers[0]!;
  };
  const choose = (scope: "person" | "team", id = "notes") => call(admin(), "PUT", CONNECTION_SCOPES_PATH, { kind: "mcp", id, scope });
  const key = (auth: RequestAuth, value: string, name = "notes") => call(auth, "PUT", `${MY_CONNECTIONS_PATH}/mcp/${name}/key`, { value });
  const turn = async (botId: string, threadId: string) => host.turnMcp({ id: botId, name: botId }, threadId, "gen");
  return { host, cfg, state, call, choose, key, turn, dataDir };
}

describe("choosing who connects a server", () => {
  it("serves each person their own key, in their own turn only, and nobody the server otherwise", async () => {
    const { choose, key, turn, host } = setup();
    expect((await choose("person")).status).toBe(200);
    expect((await key(ada(), "ada-own-key-000000")).status).toBe(200);
    expect((await turn("adas", "ada-chat")).notes).toMatchObject({ headers: { Authorization: "Bearer ada-own-key-000000" } });
    expect((await turn("shared", "ada-chat")).notes, "a shared bot she hasn't allowed").toBeUndefined();
    host.people.setBot(ADA, "shared", null, true);
    expect((await turn("shared", "ada-chat")).notes).toBeDefined();
    for (const [bot, thread] of [["adas", "bia-chat"], ["adas", "adm-chat"], ["bias", "bia-chat"], ["adas", "room-chat"], ["adas", "routine-chat"]] as const) {
      expect((await turn(bot, thread)).notes, `${bot} ${thread}`).toBeUndefined();
    }
  });

  it("lets an author's routine manage the company's servers without receiving the author's own", async () => {
    const { choose, key, turn, host } = setup({ notes: notes(), docs: notes() });
    await choose("person");
    await key(admin(), "adm-own-key-000000");
    host.people.setBot(ADM, "shared", null, true);
    expect((await turn("shared", "adm-chat")).notes, "in the author's own chat it serves").toBeDefined();
    expect(host.actsForAdmin("adm-routine", "gen")).toBe(true);
    const routine = await turn("shared", "adm-routine");
    expect(routine.docs).toBeDefined();
    expect(routine.notes).toBeUndefined();
  });

  it("lists it in each person's My connections, only once chosen", async () => {
    const { choose, key, call } = setup();
    const listed = async (auth: RequestAuth) => (await call(auth, "GET", MY_CONNECTIONS_PATH)).body.mcp as Array<{ name: string; connected: boolean }>;
    expect(await listed(ada())).toEqual([]);
    await choose("person");
    await key(ada(), "ada-own-key-000000");
    expect(await listed(ada())).toEqual([expect.objectContaining({ name: "notes", connected: true, how: "key" })]);
    for (const other of [bia(), admin()]) expect(await listed(other)).toEqual([expect.objectContaining({ name: "notes", connected: false, how: null })]);
    expect(JSON.stringify(await listed(ada()))).not.toContain("ada-own-key");
  });

  it("leaves a server the company's until chosen, whether it was there or is added now", async () => {
    const { host, turn } = setup({ notes: notes({ Authorization: "" }) });
    host.serverAdded("notes", notes({ Authorization: "" }) as never);
    expect(host.personMcp()).toEqual([]);
    expect((await turn("adas", "ada-chat")).notes).toBeDefined();
  });

  it("gives it back to the company with each person's key kept and unused", async () => {
    const { choose, key, turn, dataDir } = setup();
    await choose("person");
    await key(ada(), "ada-own-key-000000");
    expect((await choose("team")).status).toBe(200);
    expect((await turn("adas", "ada-chat")).notes).toMatchObject({ headers: {} });
    expect((await turn("adas", "bia-chat")).notes).toBeDefined();
    expect(readFileSync(join(dataDir, "people-connections", "mcp-keys.json"), "utf8")).toContain("ada-own-key-000000");
    await choose("person");
    expect((await turn("adas", "ada-chat")).notes).toMatchObject({ headers: { Authorization: "Bearer ada-own-key-000000" } });
  });

  it.each([
    ["a header carries the company's key", notes({ Authorization: "Bearer company" }), {}],
    ["a header points at the Vault", notes({ Authorization: "vault:2f0c1d9e-1111-2222-3333-444455556666" }), {}],
    ["it takes two headers", notes({ "X-Id": "", "X-Secret": "" }), {}],
    ["it runs on a lent computer", notes({}, { runsOn: { environmentId: "computer-1", label: "Ada's Mac" } }), {}],
    ["it is a command", { command: "npx", args: ["notes"], env: {}, enabled: true }, {}],
  ])("refuses, and leaves it serving everyone, when %s", async (_why, server, extra) => {
    const { choose, host } = setup({ notes: server }, extra);
    const answer = await choose("person");
    expect(answer.status).toBe(409);
    expect(answer.body.error).toEqual(expect.any(String));
    expect(host.personMcp()).toEqual([]);
  });

  it("refuses the company's Postiz while the company's Postiz key is saved", async () => {
    const { choose, host } = setup({ postiz: { type: "http", url: "https://api.postiz.com/mcp", headers: {}, enabled: true } }, { postiz: { key: "company-postiz-key" } } as never);
    expect((await choose("person", "postiz")).status).toBe(409);
    expect(host.personMcp()).toEqual([]);
  });

  it("refuses while this server may not hold connections, which would leave nobody with it", async () => {
    const { choose, state, host } = setup();
    state.available = false;
    expect((await choose("person")).body.code).toBe("connections_unavailable");
    expect(host.personMcp()).toEqual([]);
  });
});

describe("taking away what a person signed in to", () => {
  let oauth: FakeOAuth;
  afterEach(async () => { vi.restoreAllMocks(); await oauth?.close(); });
  const seed = (dataDir: string, revocationEndpoint: string) => new McpOAuthStore(join(dataDir, "people-connections", "mcp-oauth", `${ADA}.json`)).put("notes", {
    url: "https://notes.example/mcp", state: "signed-in", issuer: "https://notes.example", clientId: "client",
    tokenEndpoint: "https://notes.example/token", revocationEndpoint, tokens: { access: "ada-access-token", refresh: "ada-refresh-token" },
  } as never);

  it("asks the provider to revoke it when the person is forgotten", async () => {
    oauth = await startFakeOAuth();
    const { host, choose, dataDir } = setup();
    await choose("person");
    host.people.remember(ADA, "ada@acme.test");
    host.people.oauth(ADA);
    seed(dataDir, `${oauth.issuer}/revoke`);
    await host.forgetPerson(ADA);
    expect(oauth.counts.revoke).toBe(1);
    expect(existsSync(join(dataDir, "people-connections", "mcp-oauth", `${ADA}.json`))).toBe(false);
  });

  it("drops the token even when the provider can't be told, and says so without it", async () => {
    const { host, choose, dataDir } = setup();
    await choose("person");
    host.people.oauth(ADA);
    seed(dataDir, "http://127.0.0.1:1/revoke");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    await host.forgetPerson(ADA);
    expect(existsSync(join(dataDir, "people-connections", "mcp-oauth", `${ADA}.json`))).toBe(false);
    const said = warned.mock.calls.flat().join(" ");
    expect(said).toContain("notes");
    expect(said).not.toMatch(/ada-(access|refresh)-token/);
  });
});
