// A ChatGPT plan's Codex in the bots' sandbox (change 2026-12-14-27, F9): the process holds the broker's token and the
// broker asks the server for the account's access token at each request, so a renewal holds from the next one and no
// access or refresh token is ever inside. The issuer here is a fake one on loopback: no account, no real provider.
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { exportJWK, generateKeyPair } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { declaredRewrite } from "../bot-box/broker-env.ts";
import { BOX_BROKER_PORT } from "../bot-box/box.ts";
import type { BrokerGrant } from "../bot-box/broker.ts";
import { ensureDirs } from "../config.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createProviderRefusals } from "../host/provider-refusals.ts";
import { subscriptionHeld } from "../host/provider-refusals-host.ts";
import { recordEvents } from "../testing/events.ts";
import { serverBoxOn } from "../testing/server-box.ts";
import { ChatGptPlanAuthController } from "./chatgpt-plan-auth.ts";
import { planBoxRoute } from "./codex-plan-box.ts";
import { CodexDriver } from "./codex.ts";

const TOKEN = `dmz_t0_${"a".repeat(48)}`;
let home: string, directory: string, server: Server, origin: string, refused: boolean, renewals: number;
let controller: ChatGptPlanAuthController;

const stored = () => JSON.parse(readFileSync(join(directory, "credentials.json"), "utf8"));
const save = (expiresAt: number) => writeFileSync(join(directory, "credentials.json"), JSON.stringify({ clientId: "oaiapp_fixture_account_1", subject: "fixture-subject", hostId: "fixture-host",
  tokens: { access: "fixture-access-first", refresh: "fixture-refresh-first", id: "fixture-id", expiresAt, scopes: ["chatgpt.tokens.use.direct"] } }), { mode: 0o600 });

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "dmz-plan-box-"));
  directory = join(home, "chatgpt-plan", "account");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  refused = false; renewals = 0;
  const jwk = await exportJWK((await generateKeyPair("RS256")).publicKey);
  server = createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    if (request.url === "/.well-known/jwks.json") return response.end(JSON.stringify({ keys: [{ ...jwk, kid: "fixture", alg: "RS256" }] }));
    if (refused) { response.statusCode = 400; return response.end(JSON.stringify({ error: "refresh_token_reused" })); }
    renewals += 1;
    return response.end(JSON.stringify({ access_token: `fixture-access-${renewals}`, refresh_token: `fixture-refresh-${renewals}`, token_type: "Bearer", expires_in: 3600 }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  controller = new ChatGptPlanAuthController({ directory, testServerUrl: origin });
});
afterEach(async () => {
  await controller.dispose();
  await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
  await removeTempDir(home);
});

const spawned = (stillCurrent: () => void = () => {}) => {
  const route = planBoxRoute("codex-plan", controller, stillCurrent);
  return { route, ...declaredRewrite({}, route.declared, TOKEN, BOX_BROKER_PORT) };
};

describe("a ChatGPT plan through the broker", () => {
  it("gives the process the broker's token and address, and no token of the account", () => {
    save(Date.now() + 3_600_000);
    const { route, env, grants } = spawned();
    expect(env).toEqual({ DMZBOT_CHATGPT_TOKEN: TOKEN });
    const [name] = Object.keys(grants);
    expect(grants[name!]).toMatchObject({ upstream: "https://api.openai.com/v1", header: "authorization" });
    expect(route.args.join("\n")).toContain(`model_providers.openai_chatgpt_plan.base_url="http://127.0.0.1:${BOX_BROKER_PORT}/g/${name}"`);
    expect(route.args.join("\n")).toContain('model_providers.openai_chatgpt_plan.env_key="DMZBOT_CHATGPT_TOKEN"');
    expect(route.args.join("\n")).not.toContain("auth.command");
    expect(JSON.stringify([env, route.args])).not.toContain("fixture-");
  });

  it("renews in the middle of a process: the next request carries the new token", async () => {
    save(Date.now() + 3_600_000);
    const grant = Object.values(spawned().grants)[0]!;
    expect(await grant.current!()).toBe("fixture-access-first");
    save(Date.now() - 1_000);
    expect(await grant.current!()).toBe("fixture-access-1");
    expect(stored().tokens.refresh).toBe("fixture-refresh-1");
    expect(renewals).toBe(1);
  });

  it("serves nothing once the provider refuses the renewal for good, and forgets the sign-in", async () => {
    save(Date.now() - 1_000);
    refused = true;
    expect(await Object.values(spawned().grants)[0]!.current!()).toBeNull();
    expect(stored().tokens).toBeUndefined();
    expect((await controller.snapshot()).authenticated).toBe(false);
  });

  it("serves nothing once the account changed", async () => {
    save(Date.now() + 3_600_000);
    const grant = Object.values(spawned(() => { throw new Error("This ChatGPT account changed."); }).grants)[0]!;
    expect(await grant.current!()).toBeNull();
  });
});

describe("a boxed Codex on a ChatGPT plan", () => {
  const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "testing", "fake-codex-app-server.ts");
  const CATALOG = { default: "gpt-fixture", options: [{ id: "gpt-fixture", label: "Fixture" }] };
  let scratch: string;
  let minted: Array<Record<string, BrokerGrant>>;

  beforeEach(() => {
    // The runner's own session tokens are not the server's, and the box would rightly refuse them.
    for (const name of Object.keys(process.env)) if (name.startsWith("CLAUDE_CODE_")) vi.stubEnv(name, "");
    ensureDirs();
    chmodSync(FAKE_CLI, 0o755);
    scratch = mkdtempSync(join(process.cwd(), ".dmz-test-codex-plan-"));
    mkdirSync(join(scratch, "home"));
    minted = serverBoxOn(scratch, join(scratch, "home"), "FAKE_CODEX_");
    vi.spyOn(ChatGptPlanAuthController.prototype, "models").mockResolvedValue(CATALOG);
    vi.spyOn(ChatGptPlanAuthController.prototype, "accessToken").mockResolvedValue("fixture-access-secret");
  });
  afterEach(async () => {
    for (const name of Object.keys(process.env)) if (name.startsWith("FAKE_CODEX_")) delete process.env[name];
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await removeTempDir(scratch);
  });

  it("runs a turn and a background call on the broker's token, with no token of the account inside", async () => {
    const instance = await CodexDriver.create({
      instanceId: "codex-plan", displayName: "Codex", enabled: true, environment: { HOME: join(scratch, "home") },
      config: CodexDriver.decodeConfig({ cli: FAKE_CLI, authMode: "chatgpt-plan" }),
    });
    const recorder = recordEvents(instance.adapter);
    process.env.FAKE_CODEX_DUMP = join(scratch, "dump.json");
    process.env.FAKE_CODEX_TEXT_LOG = join(scratch, "text.jsonl");
    try {
      await instance.adapter.sendTurn({ threadId: "t-plan", text: "hi", model: "gpt-fixture", cwd: join(scratch, "work") });
      await recorder.until((event) => event.type === "turn.completed");
      await instance.generateMemoryText!("synthetic background prompt");
      const turn = JSON.parse(readFileSync(join(scratch, "dump.json"), "utf8"));
      const background = JSON.parse(readFileSync(join(scratch, "text.jsonl"), "utf8").trim().split("\n").at(-1)!);
      for (const seen of [turn, background]) {
        expect(seen.env.DMZBOT_CHATGPT_TOKEN).toMatch(/^dmz_t0_[0-9a-f]{48}$/);
        expect(seen.argv.join("\n")).toContain(`base_url="http://127.0.0.1:${BOX_BROKER_PORT}/g/declared-`);
        expect(seen.argv.join("\n")).not.toContain("auth.command");
        expect(seen.env.DMZ_CODEX_AUTH_SECRET).toBeUndefined();
        expect(JSON.stringify(seen)).not.toContain("fixture-access-secret");
      }
      expect(await Object.values(minted.find((grants) => Object.keys(grants).length)!)[0]!.current!()).toBe("fixture-access-secret");
    } finally {
      recorder.stop();
      await instance.dispose();
    }
  });
});

describe("an AI's sign-in the server holds", () => {
  it("is not a sign-in the sandbox cannot protect for a ChatGPT plan, and still is for a Codex of its own", () => {
    const home = mkdtempSync(join(tmpdir(), "dmz-plan-held-"));
    const refusals = createProviderRefusals({
      file: join(home, "refusals.json"), boxed: () => true, loginFilePresent: () => false, keyState: () => "missing", tell: () => {},
      instances: () => ({ plan: { driver: "codex", config: { authMode: "chatgpt-plan" } }, own: { driver: "codex", config: {} } }),
      serverSubscription: (instance) => subscriptionHeld(instance, home),
    });
    expect(refusals.of("plan")).toBeNull();
    expect(refusals.of("own")).toMatchObject({ reason: "login" });
    return removeTempDir(home);
  });
});
