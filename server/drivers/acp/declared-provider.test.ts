// A declared provider on the engines with a program of their own (ADR 0024 §1): the process gets the broker's token and
// address, never the key, and without the bots' sandbox the turn is refused. The box's rewrite is the real one
// (BoxRunner); only bubblewrap itself is left out, so the fake CLI runs.
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BOX_BROKER_PORT } from "../../bot-box/box.ts";
import type { BrokerGrant } from "../../bot-box/broker.ts";
import { DATA_DIR, ensureDirs } from "../../config.ts";
import { setReleaseSource } from "../../internal-addresses.ts";
import type { ProviderDriver, ProviderInstance } from "../../contracts.ts";
import { createProviderCredentialStore } from "../../provider-credential-store.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { recordEvents, type EventRecorder } from "../../testing/events.ts";
import { serverBoxOn } from "../../testing/server-box.ts";
import { CustomAcpDriver } from "./custom.ts";
import { HermesAgentDriver } from "./hermes.ts";
import { KimiAgentDriver } from "./kimi.ts";
import { QwenAgentDriver } from "./qwen.ts";

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "testing", "fake-acp-cli.ts");
const SECRET = "fake-provider-key-0123456789";
const BROKER = `http://127.0.0.1:${BOX_BROKER_PORT}`;
const TOKEN = /^dmz_t0_[0-9a-f]{48}$/;
/** The grant's name, one per instance. */
const NAME = "declared-[0-9a-f]{8}";

const declaration = (over: Record<string, unknown> = {}) => ({ keyEnv: "ACME_API_KEY", header: "authorization", baseUrlEnv: "ACME_BASE_URL", baseUrl: "https://llm.acme.test/v1", ...over });

let scratch: string, home: string, instance: ProviderInstance | undefined, recorder: EventRecorder | undefined;
let grants: () => Record<string, BrokerGrant>;

beforeEach(() => {
  // The runner's own session tokens are not the server's, and the box would rightly refuse them.
  for (const name of Object.keys(process.env)) if (name.startsWith("CLAUDE_CODE_")) vi.stubEnv(name, "");
  ensureDirs();
  chmodSync(FAKE_CLI, 0o755);
  scratch = mkdtempSync(join(process.cwd(), ".dmz-test-declared-"));
  home = join(scratch, "home");
  mkdirSync(home);
  mkdirSync(join(scratch, "work"));
  grants = () => ({});
});
afterEach(async () => {
  for (const name of Object.keys(process.env)) if (name.startsWith("FAKE_ACP_")) delete process.env[name];
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  setReleaseSource(null);
  recorder?.stop();
  await instance?.dispose();
  instance = recorder = undefined;
  for (const id of ["declared-test", "declared-other"]) createProviderCredentialStore(DATA_DIR).remove(id);
  await removeTempDir(scratch);
});

function sandbox() {
  const minted = serverBoxOn(scratch, home, "FAKE_ACP_");
  grants = () => Object.assign({}, ...minted);
}

async function start(driver: ProviderDriver<any>, config: Record<string, unknown>, environment: Record<string, string> = {}, instanceId = "declared-test") {
  instance = await driver.create({ instanceId, displayName: "Declared", enabled: true,
    environment: { HOME: home, ...environment }, config: driver.decodeConfig({ cli: FAKE_CLI, workspace: join(scratch, "work"), ...config }) });
  recorder = recordEvents(instance.adapter);
  return instance;
}
const save = (value: Record<string, unknown>, instanceId = "declared-test") => createProviderCredentialStore(DATA_DIR).set(instanceId, SECRET, value as never);
/** The one declared grant a box was given. */
const grant = () => Object.values(grants())[0]!;
async function turn(model?: string) {
  await instance!.adapter.sendTurn({ threadId: `t-${randomBytes(4).toString("hex")}`, text: "hi", ...(model ? { model } : {}) });
  await recorder!.until((event) => event.type === "turn.completed");
  return recorder!.events.at(-1) as { ok?: boolean };
}
const dumped = () => JSON.parse(readFileSync(join(scratch, "dump.json"), "utf8")) as { argv: string[]; env: Record<string, string | undefined> };

/** Every file below `dir`, read as text. */
function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : [readFileSync(path, "utf8")]; });
}
/** Neither the process, its arguments, what the driver wrote nor what it said holds the key. */
function expectNoKey() {
  expect(JSON.stringify([dumped(), files(home), recorder!.events])).not.toContain(SECRET);
}

const engines = [
  { name: "a custom ACP agent", driver: CustomAcpDriver, declared: declaration(), model: undefined },
  { name: "Qwen", driver: QwenAgentDriver, declared: declaration({ models: ["m1"] }), model: "m1", fake: "m1(openai)" },
  { name: "Hermes", driver: HermesAgentDriver, declared: declaration({ models: ["m1"] }), model: "m1", fake: "custom:declared:m1" },
  { name: "Kimi", driver: KimiAgentDriver, declared: declaration({ keyEnv: "KIMI_MODEL_API_KEY", baseUrlEnv: "KIMI_MODEL_BASE_URL", models: ["m1"] }), model: "m1" },
] as const;

describe.each(engines)("$name with a declared provider", ({ driver, declared, model, ...rest }) => {
  const run = async () => {
    sandbox();
    save(declared);
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    if ("fake" in rest) process.env.FAKE_ACP_MODELS = rest.fake;
    await start(driver, { declaration: declared });
    return turn(model);
  };

  it("runs with the broker's token in the key's variable, and the key nowhere", async () => {
    expect(await run()).toMatchObject({ ok: true });
    const { env } = dumped();
    expect(env[declared.keyEnv]).toMatch(TOKEN);
    expect(env[declared.baseUrlEnv]).toMatch(new RegExp(`^${BROKER}/b/dmz_t0_[0-9a-f]{48}/${NAME}$`));
    expectNoKey();
    expect(await grant().current!()).toBe(SECRET);
    expect(grant()).toMatchObject({ upstream: declared.baseUrl, header: "authorization" });
  });
});

describe("what each engine is told about the provider", () => {
  const ran = async (driver: ProviderDriver<any>, declared: Record<string, unknown>, fake?: string) => {
    sandbox();
    save(declared);
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    if (fake) process.env.FAKE_ACP_MODELS = fake;
    await start(driver, { declaration: declared });
    expect(await turn("m1")).toMatchObject({ ok: true });
  };

  it("Qwen's settings name the broker and the key's variable", async () => {
    await ran(QwenAgentDriver, declaration({ models: ["m1", "m2"] }), "m1(openai),m2(openai)");
    const settings = JSON.parse(readFileSync(join(home, ".qwen", "settings.json"), "utf8"));
    const url = expect.stringMatching(new RegExp(`^${BROKER}/g/${NAME}$`));
    expect(settings.modelProviders.openai).toEqual([
      { id: "m1", name: "m1", baseUrl: url, envKey: "ACME_API_KEY" },
      { id: "m2", name: "m2", baseUrl: url, envKey: "ACME_API_KEY" },
    ]);
    expectNoKey();
  });

  it("Hermes' config names the broker and the key's variable", async () => {
    await ran(HermesAgentDriver, declaration({ models: ["m1"] }), "custom:declared:m1");
    const config = readFileSync(join(home, ".hermes", "config.yaml"), "utf8");
    expect(config).toMatch(new RegExp(`  (${NAME}):\\n    base_url: ${BROKER}/g/\\1\\n    key_env: ACME_API_KEY`));
    expect(config).not.toContain("api_key:");
    expectNoKey();
  });

  it("two declared providers of one engine keep their own rows in its settings", async () => {
    sandbox();
    const other = declaration({ keyEnv: "OTHER_API_KEY", baseUrlEnv: "OTHER_BASE_URL", baseUrl: "https://other.acme.test/v1", models: ["m2"] });
    save(declaration({ models: ["m1"] }));
    save(other, "declared-other");
    process.env.FAKE_ACP_MODELS = "m1(openai),m2(openai)";
    await start(QwenAgentDriver, { declaration: declaration({ models: ["m1"] }) });
    expect(await turn("m1")).toMatchObject({ ok: true });
    const first = instance!;
    recorder!.stop();
    await start(QwenAgentDriver, { declaration: other }, {}, "declared-other");
    expect(await turn("m2")).toMatchObject({ ok: true });
    await first.dispose();
    const rows = JSON.parse(readFileSync(join(home, ".qwen", "settings.json"), "utf8")).modelProviders.openai as Array<{ id: string; envKey: string; baseUrl: string }>;
    expect(rows.map((row) => [row.id, row.envKey])).toEqual([["m1", "ACME_API_KEY"], ["m2", "OTHER_API_KEY"]]);
    expect(new Set(rows.map((row) => row.baseUrl)).size).toBe(2);
  });

  it("memory upkeep's one-shot runs through the broker as a turn does", async () => {
    sandbox();
    save(declaration());
    process.env.FAKE_ACP_TEXT_REPLY = "noted";
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    await start(CustomAcpDriver, { declaration: declaration() });
    expect(await instance!.generateMemoryText!("remember")).toBe("noted");
    expect(dumped().env.ACME_API_KEY).toMatch(TOKEN);
    expect(JSON.stringify(dumped())).not.toContain(SECRET);
  });

  it.each([["authorization", "openai"], ["x-api-key", "anthropic"]])("Kimi gets the model from the declaration (%s: %s), with no -m", async (header, type) => {
    await ran(KimiAgentDriver, declaration({ header, keyEnv: "KIMI_MODEL_API_KEY", baseUrlEnv: "KIMI_MODEL_BASE_URL", models: ["m1"] }));
    const { env, argv } = dumped();
    expect(env.KIMI_MODEL_NAME).toBe("m1");
    expect(env.KIMI_MODEL_PROVIDER_TYPE).toBe(type);
    expect(argv).not.toContain("-m");
    expectNoKey();
  });

  it("a key or an address left in the instance's environment never reaches the process", async () => {
    sandbox();
    save(declaration());
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    await start(CustomAcpDriver, { declaration: declaration() }, { ACME_API_KEY: SECRET, ACME_BASE_URL: "https://elsewhere.acme.test" });
    expect(await turn()).toMatchObject({ ok: true });
    expect(dumped().env.ACME_API_KEY).toMatch(TOKEN);
    expect(dumped().env.ACME_BASE_URL).toContain(BROKER);
  });

  it("lists the declared models, for an engine that has none of its own", async () => {
    await start(QwenAgentDriver, { declaration: declaration({ models: ["m1", "m2"] }) });
    await instance!.refreshModels?.();
    expect(instance!.models.options.map((option) => option.id)).toEqual(["m1", "m2"]);
    expect(instance!.models.default).toBe("m1");
  });
});

describe("a declared provider that cannot run", () => {
  const events = () => JSON.stringify(recorder!.events);

  it.each(engines)("$name is refused without the sandbox, saying why and what to do", async ({ driver, declared, model }) => {
    save(declared);
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    await start(driver, { declaration: declared });
    await expect(turn(model)).rejects.toThrow(/sandbox.*DMZ_BOT_BOX/);
    expect(existsSync(join(scratch, "dump.json"))).toBe(false);
    expect(events()).not.toContain(SECRET);
  });

  it("is refused with no key saved, saying where to add it", async () => {
    sandbox();
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    await start(CustomAcpDriver, { declaration: declaration() });
    expect(await turn()).toMatchObject({ ok: false });
    expect(events()).toContain("Providers");
    expect(existsSync(join(scratch, "dump.json"))).toBe(false);
  });

  it.each(engines)("$name is refused before it starts while its internal address is not released, saying where to release it", async ({ driver, declared, model }) => {
    const internal = { ...declared, internal: true, baseUrl: "http://model.internal:8000/v1" };
    sandbox();
    save(internal);
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    await start(driver, { declaration: internal });
    await expect(turn(model)).rejects.toMatchObject({ errorKey: "serverError.addresses.providerNotReleased", message: expect.stringContaining("Released internal addresses, under AI providers") });
    expect(existsSync(join(scratch, "dump.json"))).toBe(false);
  });

  it("runs once the internal address is released", async () => {
    const internal = declaration({ internal: true, baseUrl: "http://model.internal:8000/v1" });
    setReleaseSource({ entries: () => [{ use: "provider", scheme: "http", host: "model.internal", port: 8000, addresses: ["10.0.0.5"] }], ownPort: () => false });
    sandbox();
    save(internal);
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    await start(CustomAcpDriver, { declaration: internal });
    expect(await turn()).toMatchObject({ ok: true });
  });
});
