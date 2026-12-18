// A provider's sign-in belongs to the session that started it: another session reads, finishes or cancels nothing
// of it. The unit is in provider-auth-sessions.test.ts; this is the route choosing the owner from the request.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "../config.ts";
import type { ProviderAuthenticationStart } from "../contracts.ts";
import { ProviderRegistry } from "../harness/registry.ts";
import { json, readBody } from "../harness/http.ts";
import { ProviderAuthSessions } from "../provider-auth-sessions.ts";
import type { RequestAuth } from "../request-auth.ts";
import { makeFakeDriver } from "../testing/fake-driver.ts";
import { createInstanceRoutes, type InstanceRouteDeps } from "./instances.ts";
import { dispatchRoutes } from "./table.ts";

const servers: Server[] = [];
const FLOW = "7d9c0f5e-6a41-4c52-9b0e-3f1f6f0a2c11";
const STARTED: ProviderAuthenticationStart = { phase: "waiting", flowId: FLOW, authorizationUrl: "https://example.test/device", userCode: "ABCD-1234", expiresAt: null };

let live: Set<string>;
beforeEach(() => { live = new Set(["s-ada", "s-bia"]); });
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

const sessionAuth = (id: string) => ({ kind: "session", via: "cookie", scopes: ["admin", "client"], session: { id, scopes: ["admin", "client"] } }) as unknown as RequestAuth;

async function serve() {
  const fake = makeFakeDriver();
  const registry = new ProviderRegistry([fake.driver]);
  await registry.load({ a: { driver: "fake" } });
  const engine = {
    startAuthentication: vi.fn(async () => ({ ...STARTED })),
    getAuthentication: vi.fn(async () => ({ phase: "waiting", flowId: FLOW, authorizationUrl: null, expiresAt: null })),
    completeAuthentication: vi.fn(async () => {}),
    cancelAuthentication: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
  };
  Object.assign(registry.get("a")!, engine);
  const deps = {
    store: { bots: [], tasks: () => [] }, cfg: { instances: { a: { driver: "fake" } } } as unknown as AppConfig, registry,
    sessions: { isLive: (id: string) => live.has(id) }, providerAuthSessions: new ProviderAuthSessions(),
    providerConfigBusy: { get: () => false, set: () => {} }, providerInstancesChanging: new Set<string>(),
    describeInstances: async () => [], threadBusy: () => false, botForThread: () => null, activeGroupTurnForBot: () => null,
  } as unknown as InstanceRouteDeps;
  const routes = [createInstanceRoutes(deps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const who = String(req.headers["x-test-session"] ?? "");
    const auth = who === "loopback" ? ({ kind: "loopback", scopes: ["admin", "client"] } as unknown as RequestAuth) : sessionAuth(who);
    try {
      if (!await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody })) json(res, 404, {});
    } catch (error) {
      // The status route lets a refusal's status travel up, as the server's own handler reads it.
      const status = (error as { status?: unknown })?.status;
      json(res, typeof status === "number" ? status : 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const as = (who: string) => async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, {
      method, headers: { "content-type": "application/json", "x-test-session": who }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() as any };
  };
  return { engine, ada: as("s-ada"), bia: as("s-bia"), loopback: as("loopback") };
}

describe("a provider sign-in, by the session that started it", () => {
  it("is read only by its own session, which gets the flow id and the code to type", async () => {
    const { ada, engine } = await serve();
    const started = await ada("POST", "/api/instances/a/auth/start", {});
    expect(started.status).toBe(200);
    expect(started.body.auth).toMatchObject({ phase: "waiting", flowId: FLOW, userCode: "ABCD-1234" });
    const read = await ada("GET", `/api/instances/a/auth/status?flowId=${FLOW}`);
    expect(read.status).toBe(200);
    expect(read.body.auth.phase).toBe("waiting");
    expect(engine.getAuthentication).toHaveBeenCalledTimes(1);
  });

  it("is not read, finished, cancelled or restarted by another session, even one that knows the flow id", async () => {
    const { ada, bia, engine } = await serve();
    await ada("POST", "/api/instances/a/auth/start", {});

    const status = await bia("GET", `/api/instances/a/auth/status?flowId=${FLOW}`);
    expect(status.status).toBe(404);
    expect(JSON.stringify(status.body)).not.toContain("ABCD-1234");
    expect(JSON.stringify(status.body)).not.toContain("example.test");
    expect((await bia("POST", "/api/instances/a/auth/complete", { flowId: FLOW, code: "stolen-code" })).status).toBe(404);
    expect((await bia("POST", "/api/instances/a/auth/complete", { flowId: FLOW, callbackUrl: "http://localhost:1/cb?code=x&state=y" })).status).toBe(404);
    expect((await bia("POST", "/api/instances/a/auth/cancel", { flowId: FLOW })).status).toBe(404);
    expect((await bia("POST", "/api/instances/a/auth/start", {})).status).toBe(409);

    expect(engine.getAuthentication).not.toHaveBeenCalled();
    expect(engine.completeAuthentication).not.toHaveBeenCalled();
    expect(engine.cancelAuthentication).not.toHaveBeenCalled();
    expect(engine.startAuthentication).toHaveBeenCalledTimes(1);

    expect((await ada("GET", `/api/instances/a/auth/status?flowId=${FLOW}`)).status).toBe(200);
  });

  it("is not the computer's own sign-in either: a loopback caller is another owner", async () => {
    const { ada, loopback, engine } = await serve();
    await ada("POST", "/api/instances/a/auth/start", {});
    expect((await loopback("GET", `/api/instances/a/auth/status?flowId=${FLOW}`)).status).toBe(404);
    expect((await loopback("POST", "/api/instances/a/auth/complete", { flowId: FLOW, code: "x" })).status).toBe(404);
    expect(engine.completeAuthentication).not.toHaveBeenCalled();
  });

  it("is finished only with its exact flow id, by the session that started it", async () => {
    const { ada, engine } = await serve();
    await ada("POST", "/api/instances/a/auth/start", {});
    expect((await ada("POST", "/api/instances/a/auth/complete", { flowId: "00000000-0000-4000-8000-000000000000", code: "c" })).status).toBe(404);
    expect((await ada("POST", "/api/instances/a/auth/complete", { code: "c" })).status).toBe(400);
    expect(engine.completeAuthentication).not.toHaveBeenCalled();
    expect((await ada("POST", "/api/instances/a/auth/complete", { flowId: FLOW, code: "c" })).status).toBe(200);
    expect(engine.completeAuthentication).toHaveBeenCalledTimes(1);
  });

  it("is cancelled when its session ends while the CLI was still starting", async () => {
    const { ada, bia, engine } = await serve();
    engine.startAuthentication.mockImplementationOnce(async () => { live.delete("s-ada"); return { ...STARTED }; });
    const started = await ada("POST", "/api/instances/a/auth/start", {});
    expect(started.status).toBe(401);
    expect(JSON.stringify(started.body)).not.toContain("ABCD-1234");
    await vi.waitFor(() => expect(engine.cancelAuthentication).toHaveBeenCalledTimes(1));
    // the dead session left no reservation behind
    expect((await bia("POST", "/api/instances/a/auth/start", {})).status).toBe(200);
  });
});
