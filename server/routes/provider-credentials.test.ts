// A provider's declaration and key: written by who holds providers.manage, never read back, gone when the destination
// changes, and every change in the Audit without the key.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "../config.ts";
import { json, readBody } from "../harness/http.ts";
import { setReleaseSource, type InternalAddress } from "../internal-addresses.ts";
import type { AuditEntry } from "../identity/audit.ts";
import { ClaudeSetupToken } from "../drivers/claude-setup-token.ts";
import { FAKE_TOKEN, GOOD_CODE, fakeSetupToken } from "../testing/fake-setup-token.ts";
import { CLAUDE_TOKEN_DESTINATION } from "../drivers/claude-token.ts";
import { createProviderCredentialStore } from "../provider-credential-store.ts";
import type { RequestAuth } from "../request-auth.ts";
import { holding, ownerTestSession } from "../testing/session.ts";
import { createInstanceRoutes, type InstanceRouteDeps } from "./instances.ts";
import { dispatchRoutes } from "./table.ts";

const SECRET = "fake-provider-key-0123456789";
const declaration = { keyEnv: "ACME_API_KEY", header: "authorization", baseUrlEnv: "ACME_BASE_URL", baseUrl: "https://llm.acme.test/v1" };
const ADDRESSES: Record<string, string> = { "llm.acme.test": "203.0.113.10", "model.internal": "10.255.255.1", "metadata.internal": "169.254.169.254", "link.internal": "169.254.7.7", "self.internal": "127.0.0.1", "zero.internal": "0.0.0.0" };

const released = (scheme: "http" | "https", host: string, port: number): InternalAddress => ({ use: "provider", scheme, host, port, addresses: [ADDRESSES[host]!] });
let releases: InternalAddress[];
beforeEach(() => {
  releases = [released("http", "model.internal", 8000), released("http", "self.internal", 11434)];
  setReleaseSource({ entries: () => releases, ownPort: () => false });
});

const servers: Server[] = [];
const dirs: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  setReleaseSource(null);
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function serve(auth: RequestAuth = ownerTestSession(), sandbox?: { boxed(): boolean; loginFile(driver: string): string | undefined }) {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-provider-routes-"));
  dirs.push(dataDir);
  const credentials = createProviderCredentialStore(dataDir);
  const audit: AuditEntry[] = [], seen: unknown[] = [];
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args) => { seen.push(args); });
  const { cli } = fakeSetupToken(dataDir);
  const cfg = { instances: {
    acme: { driver: "customAcp", config: { cli: "acme-agent" } },
    qwen: { driver: "qwenAgent", config: {} },
    droid: { driver: "droidAgent", config: {} },
    kimi: { driver: "kimiAgent", config: {} },
    plain: { driver: "codex", config: {} },
    "chatgpt-declared": { driver: "codex", config: {} },
    coder: { driver: "codex", config: { endpoint: { url: "https://llm.acme.test/v1", models: ["m"] } } },
    claude: { driver: "claudeAgent", config: { cli } },
    "claude-keyed": { driver: "claudeAgent", config: { requireApiKey: true } },
  } } as unknown as AppConfig;
  const deps = {
    store: { bots: [], tasks: () => [] },
    cfg,
    registry: { get: () => null, forgetSnapshots: () => {} },
    sessions: { isLive: () => true },
    providerAuthSessions: {},
    providerConfigBusy: { get: () => false, set: () => {} },
    providerInstancesChanging: new Set<string>(),
    describeInstances: async () => Object.entries(cfg.instances!).map(([instanceId, entry]) => ({ instanceId, driverKind: entry.driver, snapshot: {}, models: { options: [] } })),
    persistProviderInstance: async (_id: string, instances: AppConfig["instances"]) => { cfg.instances = instances; },
    configStatus: () => ({}),
    broadcast: (payload: unknown) => { seen.push(payload); },
    threadBusy: () => false,
    botForThread: () => null,
    activeGroupTurnForBot: () => null,
    visibleFor: () => ({ bot: () => true, thread: () => true }),
    providerCredentials: {
      store: credentials, port: 8799, setupToken: new ClaudeSetupToken(), ...(sandbox ? { sandbox } : {}),
      record: (entry: AuditEntry) => { audit.push(entry); },
      resolve: async (host: string) => (ADDRESSES[host] ? [{ address: ADDRESSES[host]!, family: 4 }] : []),
    },
  } as unknown as InstanceRouteDeps;
  const told: string[] = [];
  deps.providerCredentials!.refusals = { credentialChanged: (id) => { told.push(id); }, declared: () => {}, forgotten: () => {} };
  const routes = [createInstanceRoutes(deps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      const handled = await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody });
      if (!handled) json(res, 404, { from: "inline routes" });
    } catch (error) {
      const status = (error as { status?: unknown })?.status;
      json(res, typeof status === "number" ? status : 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, {
      method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await response.text();
    seen.push(text);
    return { status: response.status, body: JSON.parse(text) as any };
  };
  const declare = (id: string, over: Record<string, unknown> = {}) => call("PUT", `/api/instances/${id}/declaration`, { ...declaration, ...over });
  const save = (id: string, secret = SECRET) => call("PUT", `/api/instances/${id}/credential`, { secret });
  const listed = async (id: string) => (await call("GET", "/api/instances")).body.instances.find((instance: any) => instance.instanceId === id);
  const everything = () => JSON.stringify([seen, audit]);
  return { cfg, credentials, audit, told, call, declare, save, listed, everything };
}

const events = (audit: AuditEntry[]) => audit.map((entry) => entry.event);

describe("a provider's declaration and key", () => {
  it("declares the provider, saves its key, and only ever says whether there is one", async () => {
    const { declare, save, listed, cfg, credentials, audit, everything } = await serve();
    expect((await declare("acme")).body).toEqual({ declaration, credential: { state: "missing" }, credentialRemoved: false });
    expect(cfg.instances!.acme!.config).toEqual({ cli: "acme-agent", declaration });
    expect((await save("acme")).body).toEqual({ state: "configured" });
    expect(await listed("acme")).toMatchObject({ declaration, credential: { state: "configured" } });
    expect(await listed("qwen")).toMatchObject({ credential: { state: "missing" } });
    expect(await listed("droid")).not.toHaveProperty("credential");
    expect(await credentials.current("acme", declaration)).toBe(SECRET);
    expect(events(audit)).toEqual(["agents.provider-declared", "agents.provider-key-saved"]);
    expect(everything()).not.toContain(SECRET);
  });

  it("keeps a Claude subscription's token the same way, with no declaration to make", async () => {
    const { save, call, listed, credentials, audit, told, everything, declare } = await serve();
    expect(await listed("claude")).toMatchObject({ credential: { state: "missing" } });
    expect((await save("claude")).body).toEqual({ state: "configured" });
    expect(await listed("claude")).toMatchObject({ credential: { state: "configured" } });
    expect(await listed("claude")).not.toHaveProperty("declaration");
    expect(await credentials.current("claude", CLAUDE_TOKEN_DESTINATION)).toBe(SECRET);
    expect((await declare("claude")).status).toBe(400);
    expect((await call("DELETE", "/api/instances/claude/credential")).body).toEqual({ state: "missing" });
    expect(await credentials.current("claude", CLAUDE_TOKEN_DESTINATION)).toBeNull();
    expect(events(audit)).toEqual(["agents.provider-key-saved", "agents.provider-key-removed"]);
    expect(told).toEqual(["claude", "claude"]);
    // One that runs on a key has no token to take.
    expect((await save("claude-keyed")).status).toBe(400);
    expect(await listed("claude-keyed")).not.toHaveProperty("credential");
    expect(everything()).not.toContain(SECRET);
  });

  it.runIf(process.platform === "linux")("signs Claude in from the page: the token goes to the vault and never to the answer", async () => {
    const { call, listed, credentials, audit, told, everything } = await serve();
    const { body: { auth } } = await call("POST", "/api/instances/claude/credential/start");
    expect(auth).toMatchObject({ phase: "waiting", authorizationUrl: expect.stringContaining("https://claude.ai/oauth/authorize?") });
    expect((await call("GET", `/api/instances/claude/credential/status?flowId=${auth.flowId}`)).body.auth).toEqual(auth);
    expect(await call("POST", "/api/instances/claude/credential/complete", { flowId: auth.flowId, code: "1234" })).toMatchObject({ status: 400, body: { reason: "wrong_code", errorKey: "serverError.claudeToken.wrongCode" } });
    expect(await call("POST", "/api/instances/claude/credential/complete", { flowId: auth.flowId, code: GOOD_CODE })).toEqual({ status: 200, body: { ok: true } });
    expect(await credentials.current("claude", CLAUDE_TOKEN_DESTINATION)).toBe(FAKE_TOKEN);
    expect(await listed("claude")).toMatchObject({ credential: { state: "configured" } });
    expect(events(audit)).toEqual(["agents.provider-key-saved"]);
    expect(told).toEqual(["claude"]);
    expect(everything()).not.toContain(FAKE_TOKEN);
    expect(everything()).not.toContain(GOOD_CODE);
  });

  it("offers that sign-in only for a Claude subscription, with the sandbox on, to who manages providers", async () => {
    const { call } = await serve();
    for (const id of ["claude-keyed", "acme", "absent"]) expect((await call("POST", `/api/instances/${id}/credential/start`)).status).toBe(404);
    expect((await (await serve(ownerTestSession(), { boxed: () => false, loginFile: () => undefined })).call("POST", "/api/instances/claude/credential/start")).status).toBe(409);
    expect((await (await serve(holding(["bots.manage"]))).call("POST", "/api/instances/claude/credential/start")).status).toBe(403);
  });

  it("removes the key: the next request has none", async () => {
    const { declare, save, call, credentials, audit } = await serve();
    await declare("acme");
    await save("acme");
    expect((await call("DELETE", "/api/instances/acme/credential")).body).toEqual({ state: "missing" });
    expect(await credentials.current("acme", declaration)).toBeNull();
    expect(events(audit).at(-1)).toBe("agents.provider-key-removed");
    await call("DELETE", "/api/instances/acme/credential");
    expect(events(audit).filter((event) => event === "agents.provider-key-removed")).toHaveLength(1);
  });

  it.each([
    { baseUrl: "https://model.internal/v1" }, { header: "x-api-key" }, { internal: true, baseUrl: "http://model.internal:8000/v1" }, { keyEnv: "OTHER_API_KEY" },
  ])("drops the saved key when the destination changes (%o), and says it must be saved again", async (over) => {
    const { declare, save, call, listed, credentials } = await serve();
    await declare("acme");
    await save("acme");
    expect((await declare("acme", over)).body).toMatchObject({ credential: { state: "missing" }, credentialRemoved: true });
    expect(await credentials.current("acme", { ...declaration, ...over })).toBeNull();
    expect(await credentials.current("acme", declaration)).toBeNull();
    expect(await listed("acme")).toMatchObject({ credential: { state: "missing" } });
    expect((await call("GET", "/api/instances")).status).toBe(200);
  });

  it("keeps the key when only the base URL's variable changes", async () => {
    const { declare, save } = await serve();
    await declare("acme");
    await save("acme");
    expect((await declare("acme", { baseUrlEnv: "OTHER_BASE_URL" })).body).toMatchObject({ credential: { state: "configured" }, credentialRemoved: false });
  });

  it("asks an engine that lists none for its models, and changing them keeps the key", async () => {
    const { declare, save, listed } = await serve();
    expect((await declare("qwen", { baseUrlEnv: undefined })).status).toBe(400);
    expect((await declare("qwen", { baseUrlEnv: undefined, models: ["has space"] })).status).toBe(400);
    expect((await declare("qwen", { baseUrlEnv: undefined, models: ["m1"] })).status).toBe(200);
    expect((await save("qwen")).status).toBe(200);
    const changed = await declare("qwen", { baseUrlEnv: undefined, models: ["m1", "m2"] });
    expect(changed).toMatchObject({ status: 200, body: { credentialRemoved: false, credential: { state: "configured" } } });
    expect((await listed("qwen")).declaration.models).toEqual(["m1", "m2"]);
  });

  it("refuses Kimi a declaration under other names, saying which it reads", async () => {
    const { declare, cfg } = await serve();
    const refused = await declare("kimi", { models: ["m1"] });
    expect(refused).toMatchObject({ status: 400, body: { errorKey: "serverError.provider.kimiNames" } });
    expect(refused.body.error).toMatch(/KIMI_MODEL_API_KEY.*KIMI_MODEL_BASE_URL/);
    expect(cfg.instances!.kimi!.config).not.toHaveProperty("declaration");
    expect((await declare("kimi", { keyEnv: "KIMI_MODEL_API_KEY", baseUrlEnv: "KIMI_MODEL_BASE_URL", models: ["m1"] })).status).toBe(200);
  });

  it("a Codex that already has an address takes no declaration, and one without takes a Bearer key only", async () => {
    const { declare, cfg } = await serve();
    expect(await declare("coder", { models: ["m1"] })).toMatchObject({ status: 400, body: { errorKey: "serverError.provider.codexOwnAddress" } });
    expect(cfg.instances!.coder!.config).not.toHaveProperty("declaration");
    expect(await declare("plain", { models: ["m1"], header: "x-api-key" })).toMatchObject({ status: 400, body: { errorKey: "serverError.provider.codexHeader" } });
    expect((await declare("plain", { models: ["m1"] })).status).toBe(200);
  });

  it("removing the declaration removes the key", async () => {
    const { declare, save, call, cfg, credentials, audit } = await serve();
    await declare("acme");
    await save("acme");
    expect((await call("DELETE", "/api/instances/acme/declaration")).body).toEqual({ credential: { state: "missing" }, credentialRemoved: true });
    expect(cfg.instances!.acme!.config).toEqual({ cli: "acme-agent" });
    expect(await credentials.current("acme", declaration)).toBeNull();
    expect(events(audit).at(-1)).toBe("agents.provider-removed");
  });

  it("refuses a declaration that is incomplete, on an engine that takes none, or on no instance", async () => {
    const { call, declare, save, audit } = await serve();
    expect((await declare("acme", { keyEnv: "ACME_HOST" })).status).toBe(400);
    expect((await declare("acme", { baseUrlEnv: undefined })).status).toBe(400);
    expect((await declare("qwen", { baseUrlEnv: undefined, models: ["m1"] })).status).toBe(200);
    expect((await declare("acme", { extra: true })).status).toBe(400);
    expect((await declare("droid")).status).toBe(400);
    expect((await declare("nobody")).status).toBe(404);
    expect((await save("acme")).status).toBe(409);
    expect((await call("PUT", "/api/instances/droid/credential", { secret: SECRET })).status).toBe(400);
    expect(events(audit)).toEqual(["agents.provider-declared"]);
  });

  it("refuses a key that cannot go in a header, without repeating it", async () => {
    const { declare, call, everything } = await serve();
    await declare("acme");
    for (const body of [{ secret: "" }, { secret: "   " }, { secret: `${SECRET}\r\nx-evil: 1` }, { secret: `${SECRET} two` }, { secret: 42 }, { secret: SECRET, also: SECRET }, `{"secret":"${SECRET}"`]) {
      expect((await call("PUT", "/api/instances/acme/credential", body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(everything()).not.toContain(SECRET);
  });
});

describe("an internal address", () => {
  it("is declared with its own line in the Audit, and removed with one", async () => {
    const { declare, call, audit, everything } = await serve();
    expect((await declare("acme", { internal: true, baseUrl: "http://model.internal:8000/v1" })).status).toBe(200);
    expect(audit.at(-1)).toMatchObject({ event: "agents.internal-endpoint-declared", details: { resource: "acme", address: "http://model.internal:8000/v1" } });
    expect((await declare("acme")).status).toBe(200);
    expect(events(audit).filter((event) => event === "agents.internal-endpoint-removed")).toHaveLength(1);
    await declare("acme", { internal: true, baseUrl: "http://model.internal:8000/v1" });
    await call("DELETE", "/api/instances/acme/declaration");
    expect(events(audit).filter((event) => event === "agents.internal-endpoint-removed")).toHaveLength(2);
    expect(everything()).not.toContain(SECRET);
  });

  it.each([
    "http://metadata.internal/v1", "http://169.254.169.254/v1", "http://link.internal/v1", "http://zero.internal/v1", "http://nobody.internal/v1",
    "http://self.internal:8799/v1", "http://self.internal:18080/v1", "http://127.0.0.1:3128/v1", "http://[::1]:8799/v1",
  ])("is refused at %s", async (baseUrl) => {
    const { declare, cfg, audit } = await serve();
    expect((await declare("acme", { internal: true, baseUrl })).status).toBe(400);
    expect(cfg.instances!.acme!.config).toEqual({ cli: "acme-agent" });
    expect(audit).toEqual([]);
  });

  it("reaches the Audit without the query of its address, which may carry a secret", async () => {
    const { declare, call, audit } = await serve();
    await declare("acme", { internal: true, baseUrl: `http://model.internal:8000/v1?key=${SECRET}#${SECRET}` });
    await call("DELETE", "/api/instances/acme/declaration");
    expect(audit.filter((entry) => entry.event.startsWith("agents.internal-endpoint-")).map((entry) => entry.details?.address)).toEqual(["http://model.internal:8000/v1", "http://model.internal:8000/v1"]);
    expect(JSON.stringify(audit)).not.toContain(SECRET);
  });

  it("goes with its instance: the key and the release are both gone, and the Audit says so", async () => {
    const { declare, save, call, credentials, audit } = await serve();
    // An added account is what can be removed.
    const id = "chatgpt-declared", internal = { internal: true, baseUrl: "http://model.internal:8000/v1", models: ["m1"] };
    expect((await declare(id, internal)).status).toBe(200);
    await save(id);
    expect((await call("DELETE", `/api/instances/${id}`)).status).toBe(200);
    expect(await credentials.current(id, { ...declaration, ...internal })).toBeNull();
    expect(events(audit).at(-1)).toBe("agents.internal-endpoint-removed");
  });

  it("needs the address released on the providers list first, and says where", async () => {
    releases = [];
    const { declare, cfg, audit } = await serve();
    const refused = await declare("acme", { internal: true, baseUrl: "http://model.internal:8000/v1" });
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ errorKey: "serverError.addresses.providerNotReleased", error: expect.stringContaining("under AI providers") });
    expect(cfg.instances!.acme!.config).toEqual({ cli: "acme-agent" });
    expect(audit).toEqual([]);
    releases = [released("http", "model.internal", 8000)];
    expect((await declare("acme", { internal: true, baseUrl: "http://model.internal:8000/v1" })).status).toBe(200);
  });

  it("may be a model on this machine, on a port of its own", async () => {
    const { declare } = await serve();
    expect((await declare("acme", { internal: true, baseUrl: "http://self.internal:11434/v1" })).status).toBe(200);
  });
});

describe("who may", () => {
  it.each([
    ["a member", holding()],
    ["someone with another permission", holding("connectors.manage", "server.manage")],
  ])("is nobody but providers.manage: %s is refused and reads nothing", async (_who, auth) => {
    const { call, declare, save, listed, audit, everything } = await serve(auth);
    expect((await declare("acme")).status).toBe(403);
    expect((await save("acme")).status).toBe(403);
    expect((await call("DELETE", "/api/instances/acme/credential")).status).toBe(403);
    expect((await call("DELETE", "/api/instances/acme/declaration")).status).toBe(403);
    const row = await listed("acme");
    expect(row).not.toHaveProperty("credential");
    expect(row).not.toHaveProperty("declaration");
    expect(audit).toEqual([]);
    expect(everything()).not.toContain(SECRET);
  });
});

describe("a Claude token on a server whose sandbox is off, or that keeps a sign-in file", () => {
  it("is not saved with the sandbox off, where its turns would fail, and says why", async () => {
    const { save, listed, credentials } = await serve(ownerTestSession(), { boxed: () => false, loginFile: () => undefined });
    const refused = await save("claude");
    expect([refused.status, refused.body.errorKey]).toEqual([409, "serverError.provider.tokenNeedsSandbox"]);
    expect((await listed("claude")).credential).toEqual({ state: "missing", sandboxOff: true });
    expect(credentials.state("claude", CLAUDE_TOKEN_DESTINATION)).toBe("missing");
    // A declared provider's key is another path: it is saved as before.
    expect((await serve(ownerTestSession(), { boxed: () => false, loginFile: () => undefined }).then(async (other) => { await other.declare("acme"); return other.save("acme"); })).body).toEqual({ state: "configured" });
  });

  it("names the sign-in file before and after the token is saved", async () => {
    const path = "~/.claude/.credentials.json";
    const { save, listed } = await serve(ownerTestSession(), { boxed: () => true, loginFile: (driver) => (driver === "claudeAgent" ? path : undefined) });
    expect((await listed("claude")).credential).toEqual({ state: "missing", loginFile: path });
    expect((await save("claude")).status).toBe(200);
    expect((await listed("claude")).credential).toEqual({ state: "configured", loginFile: path });
    expect((await listed("qwen")).credential).toEqual({ state: "missing" });
  });
});
