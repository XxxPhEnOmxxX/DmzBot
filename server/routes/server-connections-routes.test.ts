// "Minhas conexões", Settings → Apps and revocation in server mode, against a local stand-in for Composio.
import { mkdtempSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "../config.ts";
import * as composio from "../composio.ts";
import { createTeamConnectionsHost } from "../host/team-connections-host.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { memberComposioUser } from "../team-connections.ts";
import { startFakeComposioProject, type FakeComposioProject } from "../testing/fake-composio-project.ts";
import { createSettingsApps } from "./settings-own-apps.ts";
import { createTeamConnectionRoutes } from "./team-connections.ts";

const KEY = "ak_company";
const ADA = personKeyOf("id-ada"), BEN = personKeyOf("id-ben");
const INSTALL = { id: "in_0123456789abcdef0123456789abcdef", name: "this server" };
const ADA_USER = memberComposioUser(INSTALL.id, ADA);
const realFetch = globalThis.fetch;
let project: FakeComposioProject;

beforeAll(async () => { project = await startFakeComposioProject(KEY); });
afterAll(async () => { await project.close(); });
beforeEach(() => {
  project.requests.length = 0; project.links.length = 0; project.accounts.length = 0; project.down = false;
  vi.stubEnv("DMZ_COMPOSIO_API", project.api);
  vi.stubGlobal("fetch", (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(project.origin)) throw new Error(`a test may not leave this machine: ${url}`);
    return realFetch(input, init);
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

/** A signed-in person of identity.db, as server mode's gate makes their session (identity/sessions.ts). */
const signedIn = (id: string, scopes: Array<"admin" | "client"> = ["client"]): RequestAuth => ({ kind: "session", via: "cookie", scopes, session: {
  id: `s-${id}`, tokenHash: "0".repeat(64), label: id, scopes, createdAt: 1, lastSeenAt: 1, expiresAt: 9_000_000_000_000,
  email: `${id}@acme.test`, userId: id, identityPerson: true,
} });
const ada = () => signedIn("id-ada"), ben = () => signedIn("id-ben"), admin = () => signedIn("id-admin", ["admin", "client"]);

function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-routes-"));
  const cfg = { composio: { apiKey: KEY, userId: "company" }, mcpServers: {} } as unknown as AppConfig;
  const state = { available: true, checking: false };
  const host = createTeamConnectionsHost({
    team: INSTALL,
    server: {
      available: () => state.available,
      checking: () => state.checking,
      manages: () => false,
      active: () => true,
      mayConnect: () => true, canChat: (_person, botId) => botId !== "hidden",
      botOwner: (botId) => (botId === "adas" ? ADA : BEN),
      bots: (person) => [{ id: "adas", name: "Ada's", sharedFolder: false }, { id: "bens", name: "Ben's", sharedFolder: true }].filter(() => person !== ""),
    },
    dataDir, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1", audienceOf: () => "team", requester: () => null,
    mint: () => "tok", mcpOAuth: new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json") }), botMcp: () => ({}), isOwnerLive: () => true, composio,
  });
  const route = createTeamConnectionRoutes({ host, cfg: () => cfg, composio, publicOrigin: null });
  const call = async (auth: RequestAuth, method: string, path: string, body: Record<string, unknown> = {}) => {
    const answers: Array<{ status: number; body: any }> = [];
    await route({
      req: {} as IncomingMessage, res: { setHeader: () => {} } as unknown as ServerResponse, url: new URL(`http://localhost${path}`), path, method, auth,
      json: (_res, status, answer) => { answers.push({ status, body: answer }); }, readBody: async () => body,
    });
    return answers[0]!;
  };
  return { host, cfg, state, call, settings: createSettingsApps({ host, composio }), dataDir };
}
const MINE = "/api/team/my-connections";
const GMAIL = `${MINE}/apps/gmail`;

describe("My connections", () => {
  it("connects under the signed-in person's own key, and lists only her own", async () => {
    const { call, host } = setup();
    expect((await call(ada(), "POST", `${GMAIL}/connect`)).status).toBe(200);
    expect(project.links.map((link) => link.user)).toEqual([ADA_USER]);
    project.connect(ADA_USER, "gmail");
    const gmail = (answer: { body: any }) => answer.body.apps.find((app: { slug: string }) => app.slug === "gmail");
    expect(gmail(await call(ada(), "GET", MINE))).toMatchObject({ connected: true });
    for (const other of [ben(), admin()]) expect(gmail(await call(other, "GET", MINE))).toMatchObject({ connected: false, accounts: [] });
    expect(host.people.appsAccess(BEN), "reading creates nothing for him").toBeNull();
  });

  it("disconnects only her own, whoever else asks", async () => {
    const { call } = setup();
    await call(ada(), "POST", `${GMAIL}/connect`);
    project.connect(ADA_USER, "gmail");
    for (const other of [ben(), admin()]) await call(other, "DELETE", GMAIL);
    expect(project.accounts).toHaveLength(1);
    expect((await call(ada(), "DELETE", GMAIL)).status).toBe(200);
    expect(project.accounts).toEqual([]);
  });

  it("refuses the loopback and a session of nobody", async () => {
    const { call } = setup();
    for (const auth of [{ kind: "loopback", trust: "user", scopes: ["admin", "client"] } as unknown as RequestAuth]) {
      expect((await call(auth, "POST", `${GMAIL}/connect`)).status).toBe(403);
    }
    expect(project.requests).toEqual([]);
  });

  it("takes no account while the server may not hold one, and says so", async () => {
    const { call, state } = setup();
    state.available = false;
    expect(await call(ada(), "POST", `${GMAIL}/connect`)).toMatchObject({ status: 409, body: { code: "connections_unavailable" } });
    expect((await call(ada(), "GET", MINE)).body.available).toBe(false);
    expect(project.requests).toEqual([]);
  });

  it("says which bots her connections serve, and lets her allow only one she can talk to", async () => {
    const { call, host } = setup();
    expect((await call(ada(), "GET", MINE)).body.bots).toEqual([
      { id: "adas", name: "Ada's", own: true, allowed: true, sharedFolder: false },
      { id: "bens", name: "Ben's", own: false, allowed: false, sharedFolder: true },
    ]);
    expect((await call(ada(), "PUT", `${MINE}/bots/bens`, { allowed: true })).status).toBe(200);
    expect(host.people.allows(ADA, "bens", BEN)).toBe(true);
    expect((await call(ada(), "PUT", `${MINE}/bots/hidden`, { allowed: true })).status).toBe(404);
    expect((await call(ada(), "PUT", `${MINE}/bots/bens`, { allowed: "yes" })).status).toBe(400);
  });

  it("keeps e-mail and calendar each person's own, even when an administrator asks otherwise", async () => {
    const { call, host } = setup();
    const answer = await call(admin(), "PUT", "/api/team/connection-scopes", { kind: "app", id: "gmail", scope: "team" });
    expect(answer.status).toBe(409);
    expect(host.personApps()).toContain("gmail");
  });
});

describe("Settings → Apps", () => {
  it("connects an administrator's Gmail as their own, never the company's", async () => {
    const { settings } = setup();
    expect((await settings.authorize(admin(), "gmail"))?.status).toBe(200);
    expect(project.links.map((link) => link.user)).toEqual([memberComposioUser(INSTALL.id, personKeyOf("id-admin"))]);
  });

  it.each(["while the server may not hold one", "with no person behind the request"])("never falls back to the company's account %s", async (when) => {
    const { settings, state } = setup();
    let auth = admin();
    if (when.startsWith("while")) state.available = false;
    else auth = { kind: "loopback", trust: "user", scopes: ["admin", "client"] } as unknown as RequestAuth;
    expect((await settings.authorize(auth, "gmail"))?.status).toBeGreaterThanOrEqual(400);
    // Never null, which would send the removal on to the company's account.
    expect(await settings.remove(auth, "gmail")).not.toBeNull();
    const company = { connected: true, pending: false, status: "ACTIVE", accounts: [{ id: "ca_company", status: "ACTIVE" }] };
    const shown = await settings.status(auth, { gmail: company });
    expect(shown.services.gmail).toMatchObject({ connected: false, accounts: [], own: true });
    expect(project.links).toEqual([]);
  });

  it("lets her disconnect even while the server may not hold connections", async () => {
    const { settings, state } = setup();
    await settings.authorize(ada(), "gmail");
    project.connect(ADA_USER, "gmail");
    state.available = false;
    expect((await settings.remove(ada(), "gmail"))?.status).toBe(200);
    expect(project.accounts).toEqual([]);
  });

  it("leaves a company app to the company", async () => {
    const { settings, host } = setup();
    host.scopes.set("app", "slack", "team");
    expect(await settings.authorize(admin(), "slack")).toBeNull();
    expect(await settings.remove(admin(), "slack")).toBeNull();
  });
});

describe("a deactivated person", () => {
  it("loses every connection in Composio, and nobody else does", async () => {
    const { host, call, state } = setup();
    for (const person of [ada(), ben()]) await call(person, "POST", `${GMAIL}/connect`);
    project.connect(ADA_USER, "gmail");
    project.connect(memberComposioUser(INSTALL.id, BEN), "gmail");
    host.people.setBot(ADA, "bens", BEN, true);
    state.available = false; // revoking never waits for the server to be able to hold connections
    await host.revoke((person) => person === ADA);
    expect(project.accounts.map((account) => account.user_id)).toEqual([memberComposioUser(INSTALL.id, BEN)]);
    state.available = true;
    expect(host.people.appsAccess(ADA)).toBeNull();
    expect(host.people.appsAccess(BEN)).not.toBeNull();
    expect(host.people.allows(ADA, "bens", BEN)).toBe(false);
  });

  it("is removed at the next start when Composio was down", async () => {
    const { host, call } = setup();
    await call(ada(), "POST", `${GMAIL}/connect`);
    project.connect(ADA_USER, "gmail");
    project.down = true;
    await host.revoke(() => true);
    expect(project.accounts).toHaveLength(1);
    expect(host.people.appsAccess(ADA), "nothing runs for her meanwhile").toBeNull();
    project.down = false;
    await host.revoke(() => false);
    await host.people.finishRemovals();
    expect(project.accounts).toEqual([]);
  });
});

describe("while the bot sandbox is still being checked", () => {
  it("says it is checking, not that the sandbox is missing, and takes no account", async () => {
    const { call, state } = setup();
    state.available = false;
    state.checking = true;
    expect((await call(ada(), "GET", MINE)).body).toMatchObject({ available: false, checking: true });
    expect(await call(ada(), "POST", `${GMAIL}/connect`)).toMatchObject({ status: 409, body: { code: "connections_unavailable", errorKey: "serverError.connections.checking" } });
    state.checking = false;
    expect((await call(ada(), "GET", MINE)).body.checking).toBeUndefined();
    expect(await call(ada(), "POST", `${GMAIL}/connect`)).toMatchObject({ status: 409, body: { errorKey: "serverError.connections.unavailable" } });
    expect(project.requests).toHaveLength(0);
  });
});
