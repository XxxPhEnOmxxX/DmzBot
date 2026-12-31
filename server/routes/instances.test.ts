// A finished sign-in step changes what an engine reports: the next engine list probes its CLI again.
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DATA_DIR, instanceConfigs, type AppConfig } from "../config.ts";
import { ClaudeLoginController } from "../drivers/claude-login-auth.ts";
import { flushNativeLogs } from "../drivers/native.ts";
import { createSignInTrace } from "../sign-in-trace.ts";
import type { ProviderAuthenticationStart, ProviderAuthenticationStatus, ProviderInstance } from "../contracts.ts";
import { EngineHomes } from "../engine-homes/engine-homes.ts";
import { withOwnSignIns } from "../engine-homes/own-claude.ts";
import { ENGINE_LIST_REUSE_MS, ProviderRegistry } from "../harness/registry.ts";
import { json, readBody } from "../harness/http.ts";
import { ProviderAuthSessions } from "../provider-auth-sessions.ts";
import { resolveRequestAuth, type RequestAuth } from "../request-auth.ts";
import { createSessionShell } from "../identity/session-record.ts";
import { createIdentityGate, createSession } from "../identity/sessions.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { makeFakeDriver } from "../testing/fake-driver.ts";
import { ownerTestSession, testSession, holding } from "../testing/session.ts";
import { appUpdateLock } from "../cli-updates.ts";
import { lightModelRefusals } from "../host/light-model-refusals.ts";
import { createInstanceRoutes, type InstanceRouteDeps } from "./instances.ts";
import { dispatchRoutes } from "./table.ts";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

async function serve(extra: Partial<InstanceRouteDeps> = {}, authFor: RequestAuth | ((req: IncomingMessage, url: URL) => RequestAuth | null) = ownerTestSession()) {
  const fake = makeFakeDriver();
  const registry = new ProviderRegistry([fake.driver]);
  await registry.load({ a: { driver: "fake" } });
  const sign = {
    start: { phase: "waiting", flowId: "flow-1", authorizationUrl: "https://example.test/sign-in", expiresAt: null } as ProviderAuthenticationStart,
    status: { phase: "waiting", flowId: "flow-1", authorizationUrl: null, expiresAt: null } as ProviderAuthenticationStatus,
  };
  Object.assign(registry.get("a")!, {
    startAuthentication: async () => ({ ...sign.start }),
    getAuthentication: async () => ({ ...sign.status }),
    completeAuthentication: async () => {},
    cancelAuthentication: async () => {},
    signOut: async () => {},
  });
  const deps = {
    store: { bots: [], tasks: () => [] },
    cfg: { instances: { a: { driver: "fake" } } } as unknown as AppConfig,
    registry,
    sessions: { isLive: () => true },
    providerAuthSessions: new ProviderAuthSessions(),
    providerConfigBusy: { get: () => false, set: () => {} },
    providerInstancesChanging: new Set<string>(),
    describeInstances: () => registry.describe({ reuse: { ms: ENGINE_LIST_REUSE_MS, changed: () => {} } }),
    threadBusy: () => false,
    botForThread: () => null,
    activeGroupTurnForBot: () => null,
    visibleFor: () => ({ bot: () => true, thread: () => true }),
    ...extra,
  } as unknown as InstanceRouteDeps;
  const routes = [createInstanceRoutes(deps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const auth = typeof authFor === "function" ? authFor(req, url) : authFor;
    if (!auth) return json(res, 401, { error: "not signed in" });
    try {
      const handled = await dispatchRoutes(routes, {
        req, res, url, path: url.pathname, method: req.method ?? "GET",
        auth, json, readBody,
      });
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
      method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    expect(response.status, `${method} ${path}`).toBe(200);
    return response.json() as Promise<any>;
  };
  const probesAfterList = async () => {
    await call("GET", "/api/instances");
    return fake.probes.length;
  };
  return { sign, call, probesAfterList, base, fake, registry };
}

describe("engine sign-in routes", () => {
  it("probe the engine again after a sign-in that finished at once, a device sign-in, a pasted code or a sign-out", async () => {
    const { sign, call, probesAfterList } = await serve();
    expect(await probesAfterList()).toBe(1);
    expect(await probesAfterList()).toBe(1);

    // Still waiting: nothing changed yet.
    expect((await call("POST", "/api/instances/a/auth/start", {})).auth).toMatchObject({ phase: "waiting" });
    expect((await call("GET", "/api/instances/a/auth/status?flowId=flow-1")).auth).toMatchObject({ phase: "waiting" });
    expect(await probesAfterList()).toBe(1);

    sign.status.phase = "succeeded";
    expect((await call("GET", "/api/instances/a/auth/status?flowId=flow-1")).auth).toMatchObject({ phase: "succeeded" });
    expect(await probesAfterList()).toBe(2);

    sign.start.flowId = "flow-2";
    await call("POST", "/api/instances/a/auth/start", {});
    expect(await probesAfterList()).toBe(2);
    await call("POST", "/api/instances/a/auth/complete", { flowId: "flow-2", code: "pasted-code" });
    expect(await probesAfterList()).toBe(3);

    sign.start.phase = "succeeded";
    expect((await call("POST", "/api/instances/a/auth/start", {})).auth).toMatchObject({ phase: "succeeded" });
    expect(await probesAfterList()).toBe(4);

    await call("POST", "/api/instances/a/auth/sign-out", {});
    expect(await probesAfterList()).toBe(5);
  });
});

describe("sign-ins only the engine's program renews, on a server whose bots run in the sandbox", () => {
  const post = (base: string, id: string, action: string) =>
    fetch(`${base}/api/instances/${id}/auth/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ flowId: "flow-1", code: "c" }) });

  it("do not start or finish: the route answers as one that is off", async () => {
    const { base } = await serve({ boxed: () => true });
    for (const action of ["start", "complete"]) {
      const answered = await post(base, "a", action);
      expect([answered.status, ((await answered.json()) as { code?: string }).code], action).toEqual([404, "server_mode"]);
    }
  });

  it("can still be left and cancelled", async () => {
    const { base } = await serve({ boxed: () => true });
    expect((await post(base, "a", "sign-out")).status).toBe(200);
    expect(((await (await post(base, "a", "cancel")).json()) as { code?: string }).code).not.toBe("server_mode");
  });

  it("start as before for the ChatGPT plan, whose sign-in the server renews, and with the sandbox off", async () => {
    const plan = await serve({ boxed: () => true, cfg: { instances: { a: { driver: "codex", config: { authMode: "chatgpt-plan" } } } } });
    expect((await post(plan.base, "a", "start")).status).toBe(200);
    const open = await serve({ boxed: () => false });
    expect((await post(open.base, "a", "start")).status).toBe(200);
  });

  // A known gap, kept visible until F13 retires a person's own sign-in (Q832): that route answers before this check. When
  // it goes, this test goes with it.
  it("do not yet cover a person's own Claude sign-in on a Team Cloud, which answers before the check", async () => {
    const root = mkdtempSync(join(tmpdir(), "dmz-boxed-own-sign-in-")), home = join(root, "home");
    mkdirSync(home, { recursive: true });
    try {
      const homes = new EngineHomes();
      homes.start({ dataDir: join(home, ".dmzbot"), serverHome: home, audienceOf: () => "team", threads: () => [], log: () => {} });
      withOwnSignIns({
        instanceId: "claude-own-boxed", driverKind: "claudeAgent", displayName: "Claude", authenticationMethod: "paste-code",
        snapshot: async () => ({ state: "available" }), dispose: async () => {}, adapter: { sendTurn: async () => ({ turnId: "x" }) },
      } as unknown as ProviderInstance, { entry: { driver: "claudeAgent" }, config: { cli: join(root, "no-claude-here") }, env: { HOME: home }, log: () => {} }, homes);
      const start = vi.fn(async () => ({ phase: "waiting", flowId: "own-flow", authorizationUrl: "https://claude.ai/x", expiresAt: null }));
      const { base } = await serve({ boxed: () => true, ownSignIns: { policy: () => undefined }, providerAuthSessions: { start } as unknown as InstanceRouteDeps["providerAuthSessions"] });
      for (const kind of ["auth", "own-auth"]) {
        const answered = await fetch(`${base}/api/instances/claude-own-boxed/${kind}/start`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
        expect(answered.status, kind).toBe(200);
      }
      expect(start).toHaveBeenCalledTimes(2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

const remoteHeaders = { "x-forwarded-for": "203.0.113.5" };

describe("browser sign-in from another machine", () => {
  const start = (base: string, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/instances/a/auth/start`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" });

  it("is refused with the instruction to use the computer, while a code sign-in and a browser on the computer are not", async () => {
    const { base, registry } = await serve();
    const instance = registry.get("a") as { authenticationMethod?: string };

    instance.authenticationMethod = "browser";
    const refused = await start(base, remoteHeaders);
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: string }).error).toMatch(/happens in a browser on the computer/);

    // Q923: the ChatGPT plan starts from anywhere and says the return address is to be pasted.
    instance.authenticationMethod = "browser-pkce";
    const pkce = await start(base, remoteHeaders);
    expect(pkce.status).toBe(200);
    expect(((await pkce.json()) as { auth: { kind?: string } }).auth.kind).toBe("pasted-code");
    expect(((await (await start(base)).json()) as { auth: { kind?: string } }).auth.kind).toBeUndefined();

    // A Cloud's added ChatGPT account signs in by device code (no browser callback), from any browser.
    instance.authenticationMethod = undefined;
    expect((await start(base, remoteHeaders)).status).toBe(200);

    instance.authenticationMethod = "code";
    expect((await start(base, remoteHeaders)).status).toBe(200);

    instance.authenticationMethod = "browser";
    expect((await start(base)).status).toBe(200);
  });
});

describe("the engine list", () => {
  it("answers again from the last status read, and reads every engine again when asked for fresh", async () => {
    const { call, probesAfterList, fake } = await serve();
    expect(await probesAfterList()).toBe(1);
    expect(await probesAfterList()).toBe(1);
    await call("GET", "/api/instances?fresh=1");
    expect(fake.probes).toHaveLength(2);
    expect(await probesAfterList()).toBe(2);
  });

  it("shows a member names, models and capabilities only, and never reads the engines afresh for one", async () => {
    const member = { kind: "session", via: "cookie", session: {} } as unknown as RequestAuth;
    const describeInstances = async () => [{ instanceId: "a", driverKind: "fake", displayName: "Fake", models: { default: "m", options: [{ id: "m", label: "M" }] },
      capabilities: { queueing: true }, cli: "/home/owner/bin/fake", cliCandidates: ["/home/owner/bin/fake"], url: "https://llm.internal.example",
      claudeAccount: { configDir: "/home/owner/.claude" }, snapshot: { state: "available", authenticated: true, account: { email: "owner@example.test" } } }];
    const { call, fake } = await serve({ describeInstances } as Partial<InstanceRouteDeps>, member);
    const { instances } = await call("GET", "/api/instances?fresh=1");
    expect(instances).toEqual([{ instanceId: "a", driverKind: "fake", displayName: "Fake", readOnly: true, models: { default: "m", options: [{ id: "m", label: "M" }] },
      capabilities: { queueing: true }, snapshot: { state: "available", authenticated: true } }]);
    expect(fake.probes).toHaveLength(0);
  });
});

describe("a member's engine list and the light model", () => {
  it("adds the light model's id and nothing else, not even a refusal, on the same instances", async () => {
    const described = ["a", "b"].map((instanceId) => ({ instanceId, driverKind: "fake", displayName: "Fake", models: { default: "m", options: [{ id: "m", label: "M" }] }, snapshot: { state: "available" } }));
    const listed = async (instances: unknown) => {
      const { call } = await serve({ cfg: { instances } as AppConfig, describeInstances: async () => described } as Partial<InstanceRouteDeps>, testSession());
      return (await call("GET", "/api/instances")).instances as Array<Record<string, unknown>>;
    };
    const before = await listed({ a: { driver: "fake" }, b: { driver: "fake" } });
    lightModelRefusals().remember("a", "m");
    try {
      const after = await listed({ a: { driver: "fake", lightModel: "m" }, b: { driver: "fake" }, unlisted: { driver: "fake", lightModel: "m" } });
      expect(after).toEqual([{ ...before[0], lightModel: "m" }, before[1]]);
      expect(after.map((row) => Object.keys(row).sort())).toEqual([[...Object.keys(before[0]!), "lightModel"].sort(), Object.keys(before[1]!).sort()]);
    } finally { lightModelRefusals().clear("a"); }
  });
});

describe("whether the server can start a bot", () => {
  it("counts the engines that are available and names none of them", async () => {
    const { call } = await serve({
      describeInstances: async () => [
        { instanceId: "claude", snapshot: { state: "available" } },
        { instanceId: "codex", snapshot: { state: "needs-login" } },
        { instanceId: "custom-1", snapshot: { state: "available" } },
        { instanceId: "broken" },
      ],
    });
    expect(await call("GET", "/api/health/engines")).toEqual({ app: "dmzbot", engines: 2 });
    const none = await serve({ describeInstances: async () => [{ instanceId: "codex", snapshot: { state: "unavailable" } }] });
    expect(await none.call("GET", "/api/health/engines")).toEqual({ app: "dmzbot", engines: 0 });
  });

  it("counts none while the bots' sandbox is required and not running, so an update that leads there is rolled back", async () => {
    const refusing = await serve({ describeInstances: async () => [{ instanceId: "claude", snapshot: { state: "available" } }], boxRefusing: () => true });
    expect(await refusing.call("GET", "/api/health/engines")).toEqual({ app: "dmzbot", engines: 0, sandbox: "refusing" });
  });
});

describe("an engine's check", () => {
  it("goes through the server's tested-AI record, so the welcome's test also settles the new-bot default", async () => {
    const asked: string[] = [];
    const { call } = await serve({ checkInstance: async (instance) => { asked.push(instance.instanceId); return { ok: false, error: "no answer" }; } });
    expect(await call("POST", "/api/instances/a/check", {})).toEqual({ ok: false, error: "no answer" });
    expect(asked).toEqual(["a"]);
  });
});

describe("installing an engine's own build from Settings", () => {
  async function serveInstall(options: { useCli?: string; busy?: boolean }) {
    const persisted: Array<{ instanceId: string; instances: unknown }> = [];
    const deps = {
      store: { bots: [], tasks: () => [] },
      cfg: { instances: { opencode: { driver: "opencodeGo" } } } as unknown as AppConfig,
      registry: {
        installRuntime: async () => options.useCli ? { useCli: options.useCli } : true,
        get: () => null,
        forgetSnapshots: () => {},
        refreshModels: async () => true,
        cliTarget: () => null,
      },
      sessions: { isLive: () => true },
      providerAuthSessions: new ProviderAuthSessions(),
      providerConfigBusy: { get: () => options.busy === true, set: () => {} },
      providerInstancesChanging: new Set<string>(),
      describeInstances: async () => [],
      persistProviderInstance: async (instanceId: string, instances: unknown) => { persisted.push({ instanceId, instances }); },
      threadBusy: () => false,
      botForThread: () => null,
      activeGroupTurnForBot: () => null,
    } as unknown as InstanceRouteDeps;
    const routes = [createInstanceRoutes(deps)];
    const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: ownerTestSession(), json, readBody });
    });
    servers.push(server);
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/instances/opencode/install`, {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    });
    return { status: response.status, body: await response.json() as Record<string, unknown>, persisted };
  }

  it("points the engine at the app's own copy, as Set CLI would, and says so", async () => {
    const appCopy = "/data/tools/standalone/opencode/bin/opencode";
    const { status, body, persisted } = await serveInstall({ useCli: appCopy });
    expect(status).toBe(200);
    expect(body.usingAppCopy).toBe(true);
    expect(persisted).toEqual([{ instanceId: "opencode", instances: { opencode: { driver: "opencodeGo", config: { cli: appCopy } } } }]);
  });

  it("changes nothing while provider settings are being saved", async () => {
    const { body, persisted } = await serveInstall({ useCli: "/data/tools/standalone/opencode/bin/opencode", busy: true });
    expect(body.usingAppCopy).toBeUndefined();
    expect(persisted).toEqual([]);
  });

  it("changes nothing when the CLI already starts", async () => {
    const { body, persisted } = await serveInstall({});
    expect(body.usingAppCopy).toBeUndefined();
    expect(persisted).toEqual([]);
  });
});

describe("an added server's model IDs", () => {
  it("replaces the list, goes back to detecting models with an empty list, and refuses other servers", async () => {
    const persisted: Array<Record<string, { driver: string; config?: Record<string, unknown> }>> = [];
    const cfg = { instances: {
      a: { driver: "fake" },
      openaiCompat: { driver: "openai-compat", config: { url: "http://127.0.0.1:11434/v1" } },
      "openai-compat-1": { driver: "openai-compat", config: { url: "https://api.example.com/v1", key: "k", managedModels: ["glm-4.6"] } },
    } };
    const { call, base } = await serve({
      cfg: cfg as unknown as AppConfig,
      persistProviderInstance: async (_id: string, instances: typeof persisted[number]) => {
        persisted.push(structuredClone(instances));
        (cfg as { instances: unknown }).instances = instances;
      },
    });
    await call("PATCH", "/api/instances/openai-compat-1", { models: ["glm-5", " qwen3 ", "glm-5"] });
    expect(persisted.at(-1)!["openai-compat-1"]!.config).toEqual({ url: "https://api.example.com/v1", key: "k", managedModels: ["glm-5", "qwen3"] });
    await call("PATCH", "/api/instances/openai-compat-1", { models: [] });
    expect(persisted.at(-1)!["openai-compat-1"]!.config).toEqual({ url: "https://api.example.com/v1", key: "k" });
    const status = async (id: string, body: unknown) => (await fetch(`${base}/api/instances/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    })).status;
    expect(await status("openaiCompat", { models: ["m"] })).toBe(400);
    expect(await status("a", { models: ["m"] })).toBe(400);
    for (const bad of [[""], ["x".repeat(201)], "glm-5", Array.from({ length: 65 }, (_, i) => `m${i}`)]) {
      expect(await status("openai-compat-1", { models: bad })).toBe(400);
    }
    expect(persisted).toHaveLength(2);
  });

  it("refuses to drop the default model from the list, and allows going back to detecting models", async () => {
    const persisted: unknown[] = [];
    const cfg = {
      defaultModelSelection: { instanceId: "openai-compat-1", model: "glm-4.6" },
      instances: { "openai-compat-1": { driver: "openai-compat", config: { url: "https://api.example.com/v1", key: "k", managedModels: ["glm-4.6"] } } },
    };
    const { base } = await serve({
      cfg: cfg as unknown as AppConfig,
      persistProviderInstance: async (_id: string, instances: unknown) => { persisted.push(structuredClone(instances)); },
    });
    const patch = (models: string[]) => fetch(`${base}/api/instances/openai-compat-1`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ models }),
    });
    const refused = await patch(["glm-5"]);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ errorKey: "serverError.instance.defaultModelRemoved", errorParams: { model: "glm-4.6" } });
    expect(persisted).toHaveLength(0);
    expect((await patch(["glm-5", "glm-4.6"])).status).toBe(200);
    expect((await patch([])).status).toBe(200);
    expect(persisted).toHaveLength(2);
  });

  it("lists the IDs entered for an added server so they can be edited", async () => {
    const cfg = { instances: { "openai-compat-1": { driver: "openai-compat", config: { url: "https://api.example.com/v1", key: "k", managedModels: ["glm-4.6", "glm-5"] } } } };
    const { base } = await serve({
      cfg: cfg as unknown as AppConfig,
      describeInstances: async () => [{ instanceId: "openai-compat-1", driverKind: "openai-compat" }, { instanceId: "a", driverKind: "fake" }],
    });
    const body = await (await fetch(`${base}/api/instances`)).json() as { instances: Array<Record<string, unknown>> };
    expect(body.instances).toEqual([
      { instanceId: "openai-compat-1", driverKind: "openai-compat", url: "https://api.example.com/v1", managedModels: ["glm-4.6", "glm-5"] },
      { instanceId: "a", driverKind: "fake" },
    ]);
  });
});

describe("a server's reply wait", () => {
  it("saves minutes for an OpenAI-compatible server, clears them with null, and refuses other engines or bad values", async () => {
    const persisted: Array<Record<string, { driver: string; config?: Record<string, unknown> }>> = [];
    const cfg = { instances: { a: { driver: "fake" }, "openai-compat-1": { driver: "openai-compat", config: { url: "http://127.0.0.1:11434/v1", key: "k" } } } };
    const { call, base } = await serve({
      cfg: cfg as unknown as AppConfig,
      persistProviderInstance: async (_id: string, instances: typeof persisted[number]) => {
        persisted.push(structuredClone(instances));
        (cfg as { instances: unknown }).instances = instances;
      },
    });
    await call("PATCH", "/api/instances/openai-compat-1", { replyWaitMinutes: 20 });
    expect(persisted.at(-1)!["openai-compat-1"]!.config).toEqual({ url: "http://127.0.0.1:11434/v1", key: "k", replyWaitMinutes: 20 });
    await call("PATCH", "/api/instances/openai-compat-1", { replyWaitMinutes: null });
    expect(persisted.at(-1)!["openai-compat-1"]!.config).toEqual({ url: "http://127.0.0.1:11434/v1", key: "k" });
    const status = async (id: string, body: unknown) => (await fetch(`${base}/api/instances/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    })).status;
    expect(await status("a", { replyWaitMinutes: 20 })).toBe(400);
    for (const bad of [0, 61, 2.5, "10"]) expect(await status("openai-compat-1", { replyWaitMinutes: bad })).toBe(400);
    expect(persisted).toHaveLength(2);
  });

  it("saves minutes for the built-in OpenAI-compatible server, such as a local Ollama set by its base URL", async () => {
    const persisted: Array<Record<string, { driver: string; config?: Record<string, unknown> }>> = [];
    const cfg = { openaiCompat: { url: "http://127.0.0.1:11434/v1" } };
    const { call } = await serve({
      cfg: cfg as unknown as AppConfig,
      persistProviderInstance: async (_id: string, instances: typeof persisted[number]) => {
        persisted.push(structuredClone(instances));
        (cfg as { instances?: unknown }).instances = instances;
      },
    });
    await call("PATCH", "/api/instances/openaiCompat", { replyWaitMinutes: 30 });
    expect(persisted.at(-1)!.openaiCompat).toEqual({ driver: "openai-compat", config: { replyWaitMinutes: 30 } });
    expect(instanceConfigs(cfg as unknown as AppConfig).openaiCompat!.config).toMatchObject({ url: "http://127.0.0.1:11434/v1", replyWaitMinutes: 30 });
  });

  it("saves custom request headers per OpenAI-compatible instance, preserves existing secret values, masks summaries, and enforces validation + owner/admin access", async () => {
    const persisted: Array<Record<string, { driver: string; config?: Record<string, unknown> }>> = [];
    const cfg = {
      instances: {
        a: { driver: "fake" },
        "openai-compat-1": { driver: "openai-compat", config: { url: "https://gw.example/v1", key: "k" } },
      },
    };
    const { call, base } = await serve({
      cfg: cfg as unknown as AppConfig,
      describeInstances: async () => [
        { instanceId: "a", driverKind: "fake" },
        { instanceId: "openai-compat-1", driverKind: "openai-compat" },
      ],
      persistProviderInstance: async (_id: string, instances: typeof persisted[number]) => {
        persisted.push(structuredClone(instances));
        (cfg as { instances: unknown }).instances = instances;
      },
    });
    const saved = await call("PATCH", "/api/instances/openai-compat-1", {
      customHeaders: {
        enabled: true,
        headers: [
          { name: "X-DmzBot-Thread-ID", value: "{threadId}", required: true },
          { name: "X-Gateway-Token", value: "gw-secret-value-123", secret: true },
        ],
      },
    });
    expect(persisted.at(-1)!["openai-compat-1"]!.config).toMatchObject({
      customHeaders: {
        enabled: true,
        headers: [
          { name: "X-DmzBot-Thread-ID", value: "{threadId}", required: true, secret: false },
          { name: "X-Gateway-Token", value: "gw-secret-value-123", required: true, secret: true },
        ],
      },
    });
    const listText = JSON.stringify(saved);
    expect(listText).not.toContain("gw-secret-value-123");
    const updated = await call("PATCH", "/api/instances/openai-compat-1", {
      customHeaders: {
        enabled: true,
        headers: [
          { name: "X-DmzBot-Thread-ID", value: "{threadId}", required: true },
          { name: "X-Gateway-Token", keepExisting: true, secret: true },
        ],
      },
    });
    expect(persisted.at(-1)!["openai-compat-1"]!.config).toMatchObject({
      customHeaders: {
        enabled: true,
        headers: [
          { name: "X-DmzBot-Thread-ID", value: "{threadId}", required: true, secret: false },
          { name: "X-Gateway-Token", value: "gw-secret-value-123", required: true, secret: true },
        ],
      },
    });
    expect(JSON.stringify(updated)).not.toContain("gw-secret-value-123");

    const status = async (id: string, body: unknown) => (await fetch(`${base}/api/instances/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    })).status;
    expect(await status("a", { customHeaders: { enabled: true, headers: [{ name: "X-Ok", value: "1" }] } })).toBe(400);
    expect(await status("openai-compat-1", { customHeaders: { enabled: true, headers: [{ name: "Authorization", value: "Bearer bad" }] } })).toBe(400);
    expect(await status("openai-compat-1", { customHeaders: { enabled: true, headers: [{ name: "X-Bad", value: "line1\r\nline2" }] } })).toBe(400);
    expect(await status("openai-compat-1", { customHeaders: { enabled: true, headers: [{ name: "X-Gateway-Token", value: "s3cr3t", secret: true }] } })).toBe(400);
    expect(await status("openai-compat-1", { customHeaders: { enabled: true, headers: [{ name: "X-Api-Key", value: "short" }] } })).toBe(400);
    expect(await status("openai-compat-1", { customHeaders: { enabled: true, headers: [{ name: "X-Client-Tag", value: "short", secret: false }] } })).toBe(200);

    await call("PATCH", "/api/instances/openai-compat-1", {
      customHeaders: { enabled: true, headers: [{ name: "X-Tenant-Pin", value: "pin-987654", secret: true }] },
    });
    expect(await status("openai-compat-1", {
      customHeaders: { enabled: true, headers: [{ name: "X-Tenant-Pin", keepExisting: true, secret: false }] },
    })).toBe(400);

    await call("PATCH", "/api/instances/openai-compat-1", { customHeaders: null });
    expect(persisted.at(-1)!["openai-compat-1"]!.config).toEqual({ url: "https://gw.example/v1", key: "k" });

    (cfg.instances["openai-compat-1"] as { config: Record<string, unknown> }).config = {
      url: "https://gw.example/v1", key: "k",
      customHeaders: { enabled: true, headers: { "X-Gateway-Token": "gw-map-secret-999" } },
    };
    await call("PATCH", "/api/instances/openai-compat-1", {
      customHeaders: { enabled: true, headers: [{ name: "X-Gateway-Token", keepExisting: true, secret: true }] },
    });
    expect(persisted.at(-1)!["openai-compat-1"]!.config).toMatchObject({
      customHeaders: { enabled: true, headers: [{ name: "X-Gateway-Token", value: "gw-map-secret-999", required: true, secret: true }] },
    });
    (cfg.instances["openai-compat-1"] as { config: Record<string, unknown> }).config = {
      url: "https://gw.example/v1", key: "k", customHeaders: { enabled: "bad", headers: 42 },
    };
    expect(await status("openai-compat-1", { customHeaders: { enabled: true, headers: [] } })).toBe(400);
    await call("PATCH", "/api/instances/openai-compat-1", { customHeaders: null });

    const nonOwner = await serve(
      { cfg: cfg as unknown as AppConfig, persistProviderInstance: async () => {} },
      testSession(),
    );
    expect((await fetch(`${nonOwner.base}/api/instances/openai-compat-1`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ customHeaders: { enabled: true, headers: [] } }),
    })).status).toBe(403);

    const inheritedCfg = {
      openaiCompat: {
        url: "https://gw.example/v1",
        customHeaders: {
          enabled: true,
          headers: [{ name: "X-Workspace-Secret", value: "ws-secret-value-123", required: true, secret: true }],
        },
      },
      instances: { openaiCompat: { driver: "openai-compat", config: {} } },
    };
    const inheritedPersisted: Array<Record<string, { driver: string; config?: Record<string, unknown> }>> = [];
    const inheritedSrv = await serve({
      cfg: inheritedCfg as unknown as AppConfig,
      persistProviderInstance: async (_id: string, instances: typeof inheritedPersisted[number]) => {
        inheritedPersisted.push(structuredClone(instances));
        (inheritedCfg as { instances: unknown }).instances = instances;
      },
    });
    await inheritedSrv.call("PATCH", "/api/instances/openaiCompat", { replyWaitMinutes: 15 });
    expect(inheritedPersisted.at(-1)!.openaiCompat!.config).toEqual({ replyWaitMinutes: 15 });
    await inheritedSrv.call("PATCH", "/api/instances/openaiCompat", {
      customHeaders: {
        enabled: true,
        headers: [
          { name: "X-Workspace-Secret", keepExisting: true, secret: true },
          { name: "X-DmzBot-Thread-ID", value: "{threadId}" },
        ],
      },
    });
    expect(inheritedPersisted.at(-1)!.openaiCompat!.config).toMatchObject({
      replyWaitMinutes: 15,
      customHeaders: {
        enabled: true,
        headers: [
          { name: "X-Workspace-Secret", value: "ws-secret-value-123", required: true, secret: true },
          { name: "X-DmzBot-Thread-ID", value: "{threadId}", required: true, secret: false },
        ],
      },
    });
  });
});

describe("an instance's light model", () => {
  it("saves a model from the instance's catalog, clears it with null, refuses others and a member without providers.manage", async () => {
    const persisted: Array<Record<string, { driver: string; lightModel?: string }>> = [];
    const cfg = { instances: { a: { driver: "fake" } } };
    const deps = {
      cfg: cfg as unknown as AppConfig,
      persistProviderInstance: async (_id: string, instances: typeof persisted[number]) => {
        persisted.push(structuredClone(instances));
        (cfg as { instances: unknown }).instances = instances;
      },
    };
    const { call, base } = await serve(deps);
    const saved = await call("PATCH", "/api/instances/a", { lightModel: "fake-1" });
    expect(persisted.at(-1)!.a).toEqual({ driver: "fake", lightModel: "fake-1" });
    expect(saved.instances.find((row: { instanceId: string }) => row.instanceId === "a")).toMatchObject({ lightModel: "fake-1" });
    const status = async (url: string, body: unknown) => (await fetch(`${url}/api/instances/a`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    })).status;
    expect(await status(base, { lightModel: "not-in-catalog" })).toBe(400);
    expect(await status(base, { lightModel: "" })).toBe(400);
    const member = await serve(deps, testSession());
    expect(await status(member.base, { lightModel: "fake-1" })).toBe(403);
    await call("PATCH", "/api/instances/a", { lightModel: null });
    expect(persisted.at(-1)!.a).toEqual({ driver: "fake" });
    expect(persisted).toHaveLength(2);
  });

  it("says on one Codex engine how many deleted conversations still have their words on this server", async () => {
    const file = join(DATA_DIR, "codex-pending-delete.json");
    const entry = (conversation: string, attempts: number, blocked?: boolean) => ({ session: conversation, conversation, home: "/nowhere", attempts, blocked });
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(file, JSON.stringify({ pending: [entry("t1", 3), entry("t2", 4, true), entry("t3", 1, true)] }));
    try {
      const codex = (instanceId: string) => ({ instanceId, driverKind: "codex", snapshot: {}, models: { default: "", options: [] } });
      const { call } = await serve({ describeInstances: (async () => [codex("first"), codex("codex")]) as unknown as InstanceRouteDeps["describeInstances"] });
      const rows = (await call("GET", "/api/instances")).instances as Array<Record<string, unknown>>;
      expect(rows.map((row) => [row.unerasedConversations, row.unerasedBlocked])).toEqual([[undefined, undefined], [2, 1]]);
    } finally { rmSync(file, { force: true }); }
  });

  it("tells the folders and links only to who may configure providers", async () => {
    const file = join(DATA_DIR, "codex-pending-delete.json");
    const link = { link: "/srv/codex-home/state_5.sqlite", target: "/elsewhere/kept.sqlite" };
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(file, JSON.stringify({ pending: [{ session: "s", conversation: "t1", home: "/srv/codex-home", attempts: 3, blocked: true, folders: ["/srv/codex-home"], links: [link] }] }));
    try {
      const answer = async (auth?: RequestAuth) => (await serve({ describeInstances: (async () => []) as unknown as InstanceRouteDeps["describeInstances"] }, auth)).call("GET", "/api/instances");
      for (const auth of [undefined, holding("providers.manage")]) expect(await answer(auth)).toMatchObject({ unerasedFolders: ["/srv/codex-home"], unerasedLinks: [link] });
      for (const auth of [testSession(), { kind: "turn" } as RequestAuth]) expect(JSON.stringify(await answer(auth))).not.toMatch(/codex-home|elsewhere/);
    } finally { rmSync(file, { force: true }); }
  });

  it("says it with no Codex engine listed too, as long as something is pending", async () => {
    const file = join(DATA_DIR, "codex-pending-delete.json");
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(file, JSON.stringify({ pending: [{ session: "s", conversation: "t1", home: "/nowhere", attempts: 3 }] }));
    try {
      const { call } = await serve({ describeInstances: (async () => []) as unknown as InstanceRouteDeps["describeInstances"] });
      expect(await call("GET", "/api/instances")).toMatchObject({ instances: [], unerasedConversations: 1 });
    } finally { rmSync(file, { force: true }); }
  });

  it("says when the instance refused its light model, until the light model is saved again", async () => {
    const cfg = { instances: { a: { driver: "fake", lightModel: "fake-1" } } };
    const { call } = await serve({
      cfg: cfg as unknown as AppConfig,
      persistProviderInstance: async (_id: string, instances: unknown) => { (cfg as { instances: unknown }).instances = instances; },
    });
    lightModelRefusals().remember("a", "fake-1");
    const row = async () => (await call("GET", "/api/instances")).instances.find((one: { instanceId: string }) => one.instanceId === "a");
    expect(await row()).toMatchObject({ lightModel: "fake-1", lightModelRefused: true });
    await call("PATCH", "/api/instances/a", { lightModel: "fake-1" });
    expect(lightModelRefusals().refused("a")).toBe(false);
    expect(await row()).not.toHaveProperty("lightModelRefused");
  });

  it("closes the live consult conversations of the bots on the instance when its light model changes", async () => {
    const cfg = { instances: { a: { driver: "fake" } } };
    const consult = { threadId: "t-consult", openedBy: { botId: "writer", name: "Redatora", kind: "consult" } };
    const closed: Array<[string, string, unknown]> = [];
    const bots = [{ id: "counter", modelSelection: { instanceId: "a", model: "fake-1" } }, { id: "elsewhere", modelSelection: { instanceId: "b", model: "m" } }];
    const { call } = await serve({
      cfg: cfg as unknown as AppConfig,
      store: { bots, tasks: () => [consult], setTaskClosedBy: (botId: string, threadId: string, by: unknown) => { closed.push([botId, threadId, by]); return null; } } as never,
      persistProviderInstance: async (_id: string, instances: unknown) => { (cfg as { instances: unknown }).instances = instances; },
    });
    await call("PATCH", "/api/instances/a", { hidden: false });
    expect(closed).toEqual([]);
    await call("PATCH", "/api/instances/a", { lightModel: "fake-1" });
    expect(closed).toEqual([["counter", "t-consult", expect.objectContaining({ botId: "writer", name: "Redatora" })]]);
  });
});

describe("hiding a provider", () => {
  it("hides a built-in provider, lists it apart, refuses while a bot uses it, and unhides", async () => {
    const persisted: Array<Record<string, { driver: string; hidden?: boolean }>> = [];
    const cfg = { instances: { a: { driver: "fake" }, hermes: { driver: "fake", displayName: "Hermes" } } };
    const bots = [{ id: "pen", modelSelection: { instanceId: "a", model: "m" } }];
    const { call, base } = await serve({
      cfg: cfg as unknown as AppConfig,
      store: { bots, tasks: () => [] } as never,
      persistProviderInstance: async (_id: string, instances: typeof persisted[number]) => {
        persisted.push(structuredClone(instances));
        (cfg as { instances: unknown }).instances = instances;
      },
    });
    const status = async (id: string, body: unknown) => (await fetch(`${base}/api/instances/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    })).status;
    expect(await status("a", { hidden: true })).toBe(409);
    await call("PATCH", "/api/instances/hermes", { hidden: true });
    expect(persisted.at(-1)!.hermes).toMatchObject({ driver: "fake", hidden: true });
    expect((await call("GET", "/api/instances/hidden")).instances).toEqual([{ instanceId: "hermes", driverKind: "fake", displayName: "Hermes" }]);
    await call("PATCH", "/api/instances/hermes", { hidden: false });
    expect(persisted.at(-1)!.hermes).not.toHaveProperty("hidden");
    expect((await call("GET", "/api/instances/hidden")).instances).toEqual([]);
  });
});


describe("removing or hiding an account a conversation uses", () => {
  it("names the conversations that still use it, on Remove and Hide, instead of blaming the bots", async () => {
    const cfg = { instances: { a: { driver: "fake" }, "claude-extra": { driver: "claudeAgent", displayName: "Extra" } } };
    const bots = [{ id: "pen", name: "Pen", modelSelection: { instanceId: "a", model: "m" } }];
    const tasks = [
      { threadId: "t1", title: "Weekly report", modelSelection: { instanceId: "claude-extra", model: "m" } },
      { threadId: "t2", title: "Follows the bot" },
    ];
    const { base } = await serve({
      cfg: cfg as unknown as AppConfig,
      store: { bots, tasks: () => tasks } as never,
      persistProviderInstance: async () => {},
    });
    const response = await fetch(`${base}/api/instances/claude-extra`, { method: "DELETE" });
    expect(response.status).toBe(409);
    const { error } = await response.json() as { error: string };
    expect(error).toContain("Conversations with their own model: “Weekly report” (Pen).");
    expect(error).not.toContain("Follows the bot");
    expect(error).not.toContain("Bots:");
    expect(error).not.toContain("default model");
    const hide = await fetch(`${base}/api/instances/claude-extra`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ hidden: true }),
    });
    expect(hide.status).toBe(409);
    expect((await hide.json() as { error: string }).error).toContain("“Weekly report” (Pen)");
  });

  it("answers what holds each account as the viewer may see it, and refuses the removal with the same answer", async () => {
    const cfg = {
      instances: { a: { driver: "fake" }, "claude-extra": { driver: "claudeAgent", displayName: "Extra" } },
      defaultModelSelection: { instanceId: "claude-extra", model: "m" },
    };
    const own = { instanceId: "claude-extra", model: "m" }, other = { instanceId: "a", model: "m" };
    const bots = [
      { id: "pen", name: "Pen", modelSelection: own },
      { id: "ink", name: "Ink", modelSelection: other, fallback: [own] },
      { id: "secret", name: "Hidden name", modelSelection: own },
    ];
    const tasks: Record<string, unknown[]> = {
      pen: [{ threadId: "mine", title: "Weekly report", modelSelection: own }, { threadId: "theirs", title: "Hidden title", modelSelection: own }],
      secret: [{ threadId: "secret-1", title: "Hidden title two", modelSelection: own }],
    };
    const { call, base } = await serve({
      cfg: cfg as unknown as AppConfig,
      store: { bots, tasks: (id: string) => tasks[id] ?? [] } as never,
      visibleFor: () => ({ bot: (id: string) => id !== "secret", thread: (id: string) => id === "mine" }),
      persistProviderInstance: async () => { throw new Error("must not be saved"); },
    });
    const { inUse } = await call("GET", "/api/instances/in-use");
    expect(inUse["claude-extra"]).toEqual({
      bots: [{ name: "Pen" }, { name: "Ink", backup: true }], unseenBots: 1,
      conversations: [{ title: "Weekly report", bot: "Pen" }], unseenConversations: 2,
      newBotDefault: true, running: false,
    });
    expect(Object.keys(inUse).sort()).toEqual(["a", "claude-extra"]);
    const response = await fetch(`${base}/api/instances/claude-extra`, { method: "DELETE" });
    expect(response.status).toBe(409);
    const refused = await response.json() as { error: string; inUse: unknown };
    expect(refused.inUse).toEqual(inUse["claude-extra"]);
    expect(refused.error).toBe("This account is still in use. Bots: Pen, Ink (backup model) and 1 more you can't see. Conversations with their own model: “Weekly report” (Pen) and 2 more you can't see. It is the model in “Defaults for new bots”. Choose another model there first.");
    expect(JSON.stringify([inUse, refused])).not.toMatch(/Hidden|secret|theirs/);
  });

  it("says when only a running reply holds the account, and leaves out an account nothing holds", async () => {
    const cfg = { instances: { a: { driver: "fake" }, "claude-extra": { driver: "claudeAgent" } } };
    const bots = [{ id: "pen", name: "Pen", modelSelection: { instanceId: "a", model: "m" } }];
    let busy = true;
    const { call, base } = await serve({
      cfg: cfg as unknown as AppConfig,
      store: { bots, tasks: () => [{ threadId: "t1", title: "Chat" }] } as never,
      threadBusy: () => busy, botForThread: () => ({ modelSelection: { instanceId: "claude-extra", model: "m" } }),
    });
    expect((await call("GET", "/api/instances/in-use")).inUse["claude-extra"]).toEqual({ bots: [], unseenBots: 0, conversations: [], unseenConversations: 0, newBotDefault: false, running: true });
    const refused = await (await fetch(`${base}/api/instances/claude-extra`, { method: "DELETE" })).json() as { error: string };
    expect(refused.error).toBe("This account is still in use. A reply is running on it now. Wait for it to finish.");
    busy = false;
    expect((await call("GET", "/api/instances/in-use")).inUse).not.toHaveProperty("claude-extra");
  });
});

describe("looking for Ollama", () => {
  it("answers what one address said, and refuses an address that is not one", async () => {
    const ollama = createServer((request, response) => {
      response.setHeader("content-type", "application/json");
      if (request.url === "/api/tags") return response.end(JSON.stringify({ models: [{ name: "qwen3:4b", size: 2_500_000_000, details: { parameter_size: "4.0B" } }] }));
      if (request.url === "/api/version") return response.end(JSON.stringify({ version: "0.12.6" }));
      response.statusCode = 404;
      response.end("{}");
    });
    servers.push(ollama);
    await new Promise<void>((ready) => ollama.listen(0, "127.0.0.1", ready));
    const address = `http://127.0.0.1:${(ollama.address() as AddressInfo).port}`;
    const { call, base } = await serve();
    expect(await call("GET", `/api/instances/ollama?url=${encodeURIComponent(`${address}/v1`)}`)).toEqual({
      status: { state: "ready", url: address, version: "0.12.6", models: [{ name: "qwen3:4b", bytes: 2_500_000_000, parameters: "4.0B" }] },
    });
    const refused = await fetch(`${base}/api/instances/ollama?url=${encodeURIComponent("ftp://127.0.0.1:11434")}`);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: "Enter an http or https address, such as http://127.0.0.1:11434." });
  });

  it("is only for the owner: a member's session can't make this server ask an address", async () => {
    const shell = await serve({}, testSession());
    expect((await fetch(`${shell.base}/api/instances/ollama?url=${encodeURIComponent("http://127.0.0.1:9")}`)).status).toBe(403);
  });
});

describe("the body a route reads", () => {
  const post = (base: string, path: string, size: number) =>
    fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload: "x".repeat(size) }),
    });

  it("is capped on the sign-in completion, CLI probe and Claude update routes", async () => {
    const { base } = await serve();
    for (const [path, size] of [
      ["/api/instances/a/auth/complete", 9_000],
      ["/api/cli-test", 5_000],
      ["/api/instances/a/claude-update", 5_000],
    ] as const) {
      const response = await post(base, path, size);
      expect(response.status, path).toBe(413);
      expect(((await response.json()) as { error?: string }).error, path).toBe("body too large");
    }
  });
});

describe("the Claude sign-in a viewer is offered", () => {
  const closers: (() => void)[] = [];
  afterEach(() => { for (const close of closers.splice(0)) close(); });

  /** The server's own request check in front of the routes, as a server in server mode runs it: identity.db opens the sessions. */
  async function identityServer() {
    const { db, close } = temporaryIdentity();
    closers.push(close);
    const gate = createIdentityGate(db);
    const served = await serve({}, (req, url) =>
      resolveRequestAuth(req, { sessions: createSessionShell(), identity: gate, cookieName: "dmz_session", streamPath: "/api/events", url }).auth);
    const cookieOf = (role: "admin" | "member") =>
      `__Host-dmz_session=${createSession(db, { person: activePerson(db, `${role}@example.test`, role), deviceId: null, verified: true }).token}`;
    const send = (method: string, path: string, cookie: string, headers: Record<string, string> = {}) => fetch(`${served.base}${path}`, {
      method,
      headers: { "content-type": "application/json", cookie, origin: served.base.replace("http:", "https:"), "sec-fetch-site": "same-origin",
        "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https", ...headers },
      ...(method === "GET" ? {} : { body: "{}" }),
    });
    return { ...served, cookieOf, send };
  }

  it("is the two steps for every viewer who is signed in, an admin or a member", async () => {
    const { send, cookieOf } = await identityServer();
    const admin = cookieOf("admin");
    expect(await (await send("GET", "/api/instances", admin)).json()).toMatchObject({ claudeSignIn: "in-app" });
    expect(await (await send("GET", "/api/instances", cookieOf("member"))).json()).toMatchObject({ claudeSignIn: "in-app" });
    // A session credential carried as a bearer opens nothing in server mode: the browser's session is its cookie.
    expect((await send("GET", "/api/instances", "", { authorization: `Bearer ${admin.split("=")[1]}` })).status).toBe(401);
  });
});

describe("a pasted Claude sign-in code", () => {
  const roots: string[] = [];
  const controllers: ClaudeLoginController[] = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(controllers.splice(0).map((controller) => controller.dispose()));
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  const filesUnder = (dir: string): string[] => {
    let names: string[] = [];
    try { names = readdirSync(dir); } catch { return []; }
    return names.flatMap((name) => {
      const path = join(dir, name);
      const stats = statSync(path, { throwIfNoEntry: false });
      return stats?.isDirectory() ? filesUnder(path) : stats?.isFile() ? [path] : [];
    });
  };

  it("goes to the CLI and nowhere else: no answer, status, event, console line, trace or file has it", { timeout: 60_000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), "dmz-claude-code-leak-"));
    roots.push(root);
    const home = join(root, "home"), dataDir = join(root, "data");
    mkdirSync(home, { recursive: true });
    mkdirSync(dataDir, { recursive: true });
    const cli = join(root, "fake-claude.mjs");
    writeFileSync(cli, `#!${process.execPath}\nawait import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, "..", "testing", "fake-claude-cli.ts")).href)});\n`);
    chmodSync(cli, 0o755);
    const login = new ClaudeLoginController({
      cli, environment: () => ({ ...process.env, HOME: home, CLAUDE_CONFIG_DIR: join(home, ".claude"), FAKE_CLAUDE_AUTH: "file" }),
      startupTimeoutMs: 20_000, completeTimeoutMs: 20_000, terminateTimeoutMs: 50,
    });
    controllers.push(login);
    const said: unknown[] = [];
    for (const level of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { said.push(args); });
    const events: unknown[] = [];
    const { base, registry } = await serve({
      providerAuthSessions: new ProviderAuthSessions({ trace: createSignInTrace({ dataDir }) }),
      broadcast: (payload) => { events.push(payload); },
    } as Partial<InstanceRouteDeps>);
    Object.assign(registry.get("a")!, {
      authenticationMethod: "paste-code",
      startAuthentication: () => login.start(), getAuthentication: (flowId: string) => login.get(flowId),
      completeAuthentication: (flowId: string, code: string) => login.complete(flowId, code), cancelAuthentication: () => login.cancel(),
    });
    const answers: string[] = [];
    const send = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const text = await response.text();
      answers.push(text);
      return { status: response.status, body: JSON.parse(text) as any };
    };

    const tails = ["Q7vXk29LmTzP4wR8sN3c", "Hj3Kq9Wn2Vx7Lp5Rt8Zm"];
    const accepted = `alice-${tails[0]}`, refused = `bad-${tails[1]}`;
    const first = await send("POST", "/api/instances/a/auth/start", {});
    expect(first.body.auth).toMatchObject({ phase: "waiting", authorizationUrl: expect.stringContaining("https://claude.ai/oauth/authorize") });
    const waiting = await send("GET", `/api/instances/a/auth/status?flowId=${first.body.auth.flowId}`);
    expect(waiting.body.auth).toMatchObject({ phase: "waiting", output: expect.arrayContaining([expect.stringContaining("https://claude.ai/oauth/authorize")]) });
    expect((await send("POST", "/api/instances/a/auth/complete", { flowId: first.body.auth.flowId, code: accepted })).body).toEqual({ ok: true });

    // Signed in already: Sign in again starts a fresh flow, and a refused code says why.
    const again = await send("POST", "/api/instances/a/auth/start", {});
    expect(again.body.auth).toMatchObject({ phase: "waiting" });
    expect(again.body.auth.flowId).not.toBe(first.body.auth.flowId);
    const refusal = await send("POST", "/api/instances/a/auth/complete", { flowId: again.body.auth.flowId, code: refused });
    expect(refusal.status).toBe(500);
    expect(refusal.body).toMatchObject({ reason: "refused" });
    const failed = await send("GET", `/api/instances/a/auth/status?flowId=${again.body.auth.flowId}`);
    expect(failed.body.auth).toMatchObject({ phase: "failed", reason: "refused" });
    expect(failed.body.auth.output).not.toContain("OAuth error: Invalid code");
    await send("GET", "/api/instances");

    flushNativeLogs();
    const files = [...filesUnder(root), ...filesUnder(DATA_DIR)];
    expect(files.some((file) => file.endsWith("sign-in-trace.json"))).toBe(true);
    const everything = [...answers, JSON.stringify(events), JSON.stringify(said), ...files.map((file) => readFileSync(file).toString("latin1"))].join("\n");
    for (const secret of [accepted, refused, ...tails]) expect(everything.includes(secret), secret).toBe(false);
  });
});

describe("an install's progress", () => {
  it("answers for an Antigravity account, nothing running, and is no route for another engine", async () => {
    const { base, registry } = await serve();
    const fakeEngine = await fetch(`${base}/api/instances/a/install`);
    expect(fakeEngine.status).toBe(404);
    Object.assign(registry.get("a")!, { driverKind: "antigravityAgent" });
    const antigravity = await fetch(`${base}/api/instances/a/install`);
    expect(antigravity.status).toBe(200);
    expect(antigravity.headers.get("cache-control")).toBe("no-store");
    expect(await antigravity.json()).toEqual({ installing: false });
  });
});

describe("Claude's own Update button", () => {
  it("never runs while an AI app update runs or waits its turn", async () => {
    const { registry } = await serve();
    let release!: () => void;
    const held = appUpdateLock.run(() => new Promise<void>((done) => { release = done; }));
    const { base } = await serve({ registry: Object.assign(Object.create(registry), { cliTarget: () => ({ driverKind: "claudeAgent", cli: "claude" }) }) });
    try {
      const response = await fetch(`${base}/api/instances/a/claude-update`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "Another AI app is updating. Try again when it finishes." });
    } finally {
      release();
      await held;
    }
  });
});

