// A provider declared by asking (change 2026-12-14-27, F11): the `engines` setting over the real declaration route and the
// real vault. A key never passes through the bot, and nothing is declared from a conversation that read outside content.
import { rmSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { DATA_DIR, type AppConfig } from "../config.ts";
import { createHeldActions } from "../host/held-actions.ts";
import type { AuditEntry } from "../identity/audit.ts";
import { createProviderCredentialStore } from "../provider-credential-store.ts";
import { createInstanceRoutes, type InstanceRouteDeps } from "../routes/instances.ts";
import { createAppSettings } from "./host.ts";
import { routeBackedRegistry } from "./registry.ts";

const KEY = "sk-live-9f8e7d6c5b4a";
const URL_A = "https://llm.acme.test/v1";
const URL_B = "https://other.acme.test/v1";
const store = createProviderCredentialStore(DATA_DIR);
afterEach(() => rmSync(join(DATA_DIR, "providers"), { recursive: true, force: true }));

function fixture(options: { readOutside?: boolean; asked?: boolean } = {}) {
  const cfg = { instances: {
    qwen: { driver: "qwenAgent", config: {} },
    kimi: { driver: "kimiAgent", config: {} },
    acme: { driver: "customAcp", config: { cli: "acme-agent" } },
    droid: { driver: "droidAgent", config: {} },
  } } as unknown as AppConfig;
  const audit: AuditEntry[] = [];
  const instances = createInstanceRoutes({
    store: { bots: [], tasks: () => [] }, cfg,
    registry: { get: () => null, forgetSnapshots: () => {} }, sessions: { isLive: () => true }, providerAuthSessions: {},
    providerConfigBusy: { get: () => false, set: () => {} }, providerInstancesChanging: new Set<string>(),
    describeInstances: async () => [], persistProviderInstance: async (_id: string, next: AppConfig["instances"]) => { cfg.instances = next; },
    configStatus: () => ({}), broadcast: () => {}, threadBusy: () => false, botForThread: () => null, activeGroupTurnForBot: () => null,
    visibleFor: () => ({ bot: () => true, thread: () => true }),
    providerCredentials: { store, port: 8799, record: (entry: AuditEntry) => { audit.push(entry); }, resolve: async () => [{ address: "203.0.113.7", family: 4 }] },
  } as unknown as InstanceRouteDeps);
  const bot = { id: "kiwi", name: "Kiwi" };
  const entries = routeBackedRegistry({
    cfg: () => cfg, store: { bots: [], sections: [], patchTask: () => {} } as never, profileOff: () => [],
    routes: { instances } as never, credentials: () => ({}), window: { read: () => undefined, write: () => null },
    providers: {
      instances: () => Object.entries(cfg.instances!).map(([instanceId, entry]) => ({ instanceId, driverKind: entry.driver, enabled: true, displayName: instanceId })),
      lastSnapshot: () => undefined,
    } as never,
  });
  const messages: Array<Record<string, any>> = [];
  const rows = {
    appendMessage: (threadId: string, message: Record<string, unknown>) => { const row = { ...message, id: `m${messages.length + 1}`, threadId }; messages.push(row); return row; },
    bot: () => bot, messagesFor: () => messages,
    patchMessage: (_t: string, id: string, patch: Record<string, unknown>) => { Object.assign(messages.find((one) => one.id === id)!, patch); return null; },
  };
  const asked = options.asked === false ? null : "p_aaaaaaaaaaaaaaaaaaaaaa";
  const host = createAppSettings({
    store: rows as never, dataDir: DATA_DIR, entries, turnOwner: () => null,
    server: { refusal: () => (asked ? null : "server-request"), asker: () => asked, shows: () => true, person: () => asked, ownBot: () => null,
      decidedBy: () => ({ kind: "session", sessionId: "", userId: "u-ana", label: "Ana" }) } as never,
    readOutside: () => options.readOutside === true,
    requestCredential: async () => ({ status: 201, body: {} }), connectorThread: () => null, language: () => undefined,
  });
  const turn = { botId: "kiwi", threadId: "t-kiwi", generation: "gen-1" };
  const set = async (value: unknown) => host.handle({ action: "set", id: "engines", value }, turn);
  const get = async () => String((await host.handle({ action: "get", id: "engines" }, turn)).body.text);
  const undo = () => host.undo({ threadId: turn.threadId, requestId: String(messages.at(-1)!.card.requestId), may: () => true, person: "p_aaaaaaaaaaaaaaaaaaaaaa" });
  const declaration = (id: string) => (cfg.instances![id]!.config as { declaration?: Record<string, unknown> }).declaration;
  return { host, turn, set, get, undo, declaration, audit, messages, rows, cfg };
}

const declare = (more: Record<string, unknown> = {}) => ({ kind: "declare", instanceId: "qwen", baseUrl: URL_A, models: ["qwen3"], ...more });

describe("declaring an AI's provider by asking", () => {
  it("saves it through the Settings route with the engine's usual names, and says where the key goes", async () => {
    const { set, get, declaration, audit, messages } = fixture();
    expect(await set(declare())).toMatchObject({ status: 200 });
    expect(declaration("qwen")).toEqual({ keyEnv: "DMZBOT_QWEN_API_KEY", header: "authorization", baseUrl: URL_A, models: ["qwen3"] });
    expect(audit).toContainEqual(expect.objectContaining({ actor: "u-ana", event: "agents.provider-declared" }));
    expect(messages.at(-1)!.card.subtitle).toContain("Settings");
    const read = await get();
    expect(read).toContain(URL_A);
    expect(read).toContain("key missing");
    expect(read).toContain("Settings");
  });

  it("fills in Kimi's variable names", async () => {
    const { set, declaration } = fixture();
    expect(await set({ kind: "declare", instanceId: "kimi", baseUrl: URL_A, models: ["kimi-k2"] })).toMatchObject({ status: 200 });
    expect(declaration("kimi")).toMatchObject({ keyEnv: "KIMI_MODEL_API_KEY", baseUrlEnv: "KIMI_MODEL_BASE_URL" });
  });

  it("asks for the names of a custom agent, which has none of its own", async () => {
    const { set, declaration } = fixture();
    expect((await set({ kind: "declare", instanceId: "acme", baseUrl: URL_A })).status).toBe(409);
    expect(declaration("acme")).toBeUndefined();
    expect((await set({ kind: "declare", instanceId: "acme", baseUrl: URL_A, keyEnv: "ACME_API_KEY", baseUrlEnv: "ACME_BASE_URL" })).status).toBe(200);
  });

  it("refuses an engine that takes no provider", async () => {
    const { set, declaration } = fixture();
    expect((await set(declare({ instanceId: "droid" }))).status).toBe(409);
    expect(declaration("droid")).toBeUndefined();
  });

  it.each([
    ["keyEnv", KEY], ["keyEnv", "AKIAABCDEFGHIJKLMNOP"], ["keyEnv", "ghp_abcdefghijklmnopqrstuvwxyz"], ["header", KEY], ["header", "0123456789abcdef0123456789abcdef"],
    ["baseUrlEnv", KEY], ["baseUrl", `${URL_A}?api_key=${KEY}`], ["baseUrl", `https://${KEY}@llm.acme.test/v1`], ["models", [KEY]], ["apiKey", KEY], ["secret", KEY],
  ])("takes no key as %s (%s)", async (field, value) => {
    const { set, declaration, messages } = fixture();
    const reply = await set(declare({ [field]: value }));
    expect(reply.status).toBeGreaterThanOrEqual(400);
    expect(declaration("qwen")).toBeUndefined();
    expect(JSON.stringify([reply, messages])).not.toContain(Array.isArray(value) ? value[0] : value);
  });

  it("never returns the saved key or a part of it", async () => {
    const { set, get, declaration } = fixture();
    await set(declare());
    store.set("qwen", KEY, declaration("qwen") as never);
    const read = await get();
    expect(read).toContain("key saved");
    for (const part of [KEY, KEY.slice(-6), KEY.slice(0, 7)]) expect(read).not.toContain(part);
  });

  it("takes providers.manage of whoever asked", () => {
    const { host, turn } = fixture();
    expect(host.needs({ action: "set", id: "engines", value: declare() }, turn)).toContain("providers.manage");
  });

  it("is the person's own request: a turn with nobody asking declares nothing", async () => {
    const { set, declaration } = fixture({ asked: false });
    expect((await set(declare())).status).toBe(403);
    expect(declaration("qwen")).toBeUndefined();
  });

  it("is refused in a conversation that read outside content, with no card to answer", async () => {
    const { set, declaration, messages, host, turn, rows } = fixture({ readOutside: true });
    const held = createHeldActions({
      store: rows as never, holds: () => true, actorOf: () => null, triggerKind: () => "schedule", roomOf: () => undefined,
      bot: () => ({ name: "Kiwi", color: "green" }), answered: () => true,
    });
    for (const value of [declare(), JSON.stringify(declare())]) {
      expect(held.check(turn, "/api/internal/app-settings", { action: "set", id: "engines", value })).toBeNull();
      const reply = await set(value);
      expect(reply.status).toBe(403);
      expect(String(reply.body.error)).toContain("Settings");
      expect(String(reply.body.error)).not.toContain("internet");
    }
    expect(declaration("qwen")).toBeUndefined();
    expect(messages).toEqual([]);
    // Every other change of an engine still waits on the person's card.
    expect(held.check(turn, "/api/internal/app-settings", { action: "set", id: "engines", value: { kind: "ollama", url: "http://127.0.0.1:11434" } })).not.toBeNull();
    expect(await host.handle({ action: "get", id: "engines" }, turn)).toMatchObject({ status: 200 });
  });

  it("undoes to no declaration", async () => {
    const { set, undo, declaration } = fixture();
    await set(declare());
    expect(await undo()).toMatchObject({ state: "undone" });
    expect(declaration("qwen")).toBeUndefined();
  });

  it("warns that another address erases the key, and Undo gives the address back without it", async () => {
    const { set, undo, declaration, messages } = fixture();
    await set(declare());
    const first = declaration("qwen") as never;
    store.set("qwen", KEY, first);
    expect(await set(declare({ baseUrl: URL_B }))).toMatchObject({ status: 200 });
    expect(messages.at(-1)!.card.subtitle).toContain("erased");
    expect(store.state("qwen", declaration("qwen") as never)).toBe("missing");
    expect(await undo()).toMatchObject({ state: "undone" });
    expect(declaration("qwen")).toEqual(first);
    expect(store.state("qwen", first)).toBe("missing");
  });

  it("does not undo over a key the person saved since", async () => {
    const { set, undo, declaration } = fixture();
    await set(declare());
    store.set("qwen", KEY, declaration("qwen") as never);
    expect(await undo()).toMatchObject({ state: "invalid", stale: true });
    expect(store.state("qwen", declaration("qwen") as never)).toBe("configured");
  });

  // Needs the administrator's list for providers (branch dev/2026-12-14-27-provedor-pela-lista): turn on once it is in main.
  it.skip("asks the route for an internal address, and relays that it is not released", async () => {
    const { set, declaration } = fixture();
    const reply = await set(declare({ baseUrl: "https://10.1.2.3/v1", internal: true }));
    expect(reply.status).toBe(409);
    expect(String(reply.body.error)).toContain("Released internal addresses");
    expect(declaration("qwen")).toBeUndefined();
  });
});
