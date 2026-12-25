// Codex with an address of its own (a direct endpoint, the organization's models, a declared provider) in the bots'
// sandbox (ADR 0024 §1): the address is the broker's, the variable holds the broker's token, and the key is nowhere in
// the process: not in its environment, arguments, files or what it said. Both spawns: a turn and a background call.
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BOX_BROKER_PORT } from "../bot-box/box.ts";
import type { BrokerGrant } from "../bot-box/broker.ts";
import { DATA_DIR, ensureDirs } from "../config.ts";
import { setReleaseSource } from "../internal-addresses.ts";
import type { ProviderInstance } from "../contracts.ts";
import { createProviderCredentialStore } from "../provider-credential-store.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { recordEvents, type EventRecorder } from "../testing/events.ts";
import { serverBoxOn } from "../testing/server-box.ts";
import { CodexDriver } from "./codex.ts";

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "testing", "fake-codex-app-server.ts");
const SECRET = "fake-provider-key-0123456789";
const URL_ = "https://llm.acme.test/v1";
const TOKEN = /^dmz_t0_[0-9a-f]{48}$/;
const AT_BROKER = new RegExp(`base_url="http://127\\.0\\.0\\.1:${BOX_BROKER_PORT}/g/(declared-[0-9a-f]{8})"`);
const DECLARATION = { keyEnv: "ACME_API_KEY", header: "authorization", baseUrl: URL_, models: ["m1"] };

const KINDS = [
  { kind: "a direct endpoint", keyEnv: "DMZBOT_CODEX_API_KEY", config: { endpoint: { url: URL_, models: ["m1"] } } },
  { kind: "the organization's models", keyEnv: "DMZBOT_COMPANY_API_KEY", config: { managed: { url: URL_, models: ["m1"] } } },
  { kind: "a declared provider", keyEnv: "ACME_API_KEY", config: { declaration: DECLARATION } },
] as const;
type Kind = (typeof KINDS)[number];

let scratch: string, home: string, minted: Array<Record<string, BrokerGrant>>;
const instances: ProviderInstance[] = [];
let recorder: EventRecorder | undefined;
let logged: string[];

beforeEach(() => {
  // The runner's own session tokens are not the server's, and the box would rightly refuse them.
  for (const name of Object.keys(process.env)) if (name.startsWith("CLAUDE_CODE_")) vi.stubEnv(name, "");
  ensureDirs();
  chmodSync(FAKE_CLI, 0o755);
  scratch = mkdtempSync(join(process.cwd(), ".dmz-test-codex-declared-"));
  home = join(scratch, "home");
  mkdirSync(home);
  mkdirSync(join(scratch, "work"));
  minted = [];
  logged = [];
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...line: unknown[]) => { logged.push(line.map(String).join(" ")); });
});
afterEach(async () => {
  for (const name of Object.keys(process.env)) if (name.startsWith("FAKE_CODEX_")) delete process.env[name];
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  setReleaseSource(null);
  recorder?.stop();
  recorder = undefined;
  for (const instance of instances.splice(0)) await instance.dispose();
  for (const id of ["codex-declared", "codex-other"]) createProviderCredentialStore(DATA_DIR).remove(id);
  await removeTempDir(scratch);
});

/** An instance of `kind` as the server saves it: its key in the instance's environment, or in the vault. */
async function start({ kind, keyEnv, config }: Kind, instanceId = "codex-declared", secret = SECRET) {
  const declared = kind === "a declared provider";
  if (declared && secret) createProviderCredentialStore(DATA_DIR).set(instanceId, secret, DECLARATION);
  const instance = await CodexDriver.create({
    instanceId, displayName: "Codex", enabled: true,
    environment: { HOME: home, ...(declared ? {} : { CODEX_HOME: join(scratch, instanceId), ...(secret ? { [keyEnv]: secret } : {}) }) },
    config: CodexDriver.decodeConfig({ cli: FAKE_CLI, ...config }),
  });
  instances.push(instance);
  recorder?.stop();
  recorder = recordEvents(instance.adapter);
  process.env.FAKE_CODEX_DUMP = join(scratch, "dump.json");
  process.env.FAKE_CODEX_TEXT_LOG = join(scratch, "text.jsonl");
  return instance;
}
async function turn(instance: ProviderInstance) {
  await instance.adapter.sendTurn({ threadId: `t-${randomBytes(4).toString("hex")}`, text: "hi", model: "m1", cwd: join(scratch, "work") });
  await recorder!.until((event) => event.type === "turn.completed");
  return recorder!.events.at(-1) as { ok?: boolean };
}
type Seen = { argv: string[]; env: Record<string, string | undefined> };
const dumped = (): Seen => JSON.parse(readFileSync(join(scratch, "dump.json"), "utf8"));
const background = (): Seen => JSON.parse(readFileSync(join(scratch, "text.jsonl"), "utf8").trim().split("\n").at(-1)!);

/** Every file below `dir`, read as text. */
function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : [readFileSync(path, "utf8")]; });
}
const grantIn = (seen: Seen) => AT_BROKER.exec(seen.argv.join("\n"))?.[1];

/** What a boxed process of `kind` must look like. */
async function expectBrokered(seen: Seen, keyEnv: string) {
  const name = grantIn(seen);
  expect(name, seen.argv.join(" ")).toBeDefined();
  expect(seen.argv).toContain(`model_providers.${seen.argv.join("\n").match(/model_provider="(\w+)"/)![1]}.env_key="${keyEnv}"`);
  expect(seen.env[keyEnv]).toMatch(TOKEN);
  expect(seen.argv.join(" ")).not.toContain("dmz_t0_");
  // The instance's own folders, what it said and what the server logged. The vault is not the instance's.
  expect(JSON.stringify([seen, files(scratch), files(join(DATA_DIR, "engine-accounts", "codex-declared")), recorder!.events, logged])).not.toContain(SECRET);
  const grant = minted.map((grants) => grants[name!]).find(Boolean)!;
  expect(grant).toMatchObject({ upstream: URL_, header: "authorization" });
  expect(await grant.current!()).toBe(SECRET);
}

describe.each(KINDS)("$kind in the bots' sandbox", (one) => {
  it("a turn gets the broker's address and token, and no key", async () => {
    minted = serverBoxOn(scratch, home, "FAKE_CODEX_");
    expect(await turn(await start(one))).toMatchObject({ ok: true });
    await expectBrokered(dumped(), one.keyEnv);
  });

  it("a background call does too", async () => {
    minted = serverBoxOn(scratch, home, "FAKE_CODEX_");
    const instance = await start(one);
    expect(await instance.generateMemoryText!("remember")).toBe("fake background answer");
    await expectBrokered(background(), one.keyEnv);
  });

  it("two instances each reach only their own grant", async () => {
    minted = serverBoxOn(scratch, home, "FAKE_CODEX_");
    await turn(await start(one));
    const first = grantIn(dumped())!;
    const before = minted.length;
    await turn(await start(one, "codex-other", "fake-other-key-9876543210"));
    const second = grantIn(dumped())!;
    expect(second).not.toBe(first);
    for (const grants of minted.slice(before)) expect(Object.keys(grants)).not.toContain(first);
    const own = minted.slice(before).map((grants) => grants[second]).find(Boolean)!;
    expect(await own.current!()).toBe("fake-other-key-9876543210");
  });
});

describe("with the sandbox off", () => {
  it.each(KINDS.filter((one) => one.kind !== "a declared provider"))("$kind runs as before, on its own address with its key", async (one) => {
    expect(await turn(await start(one))).toMatchObject({ ok: true });
    expect(dumped().env[one.keyEnv]).toBe(SECRET);
    expect(dumped().argv.join(" ")).toContain(`base_url="${URL_}"`);
  });

  it("a declared provider is refused, saying why and what to do", async () => {
    const instance = await start(KINDS[2]);
    await expect(instance.adapter.sendTurn({ threadId: "t-off", text: "hi", model: "m1" })).rejects.toThrow(/sandbox.*DMZ_BOT_BOX/);
    expect(existsSync(join(scratch, "dump.json"))).toBe(false);
    await expect(instance.generateMemoryText!("remember")).rejects.toThrow(/sandbox.*DMZ_BOT_BOX/);
    expect(existsSync(join(scratch, "text.jsonl"))).toBe(false);
  });
});

describe("a declared provider with no key saved", () => {
  it("says where to add it, and starts nothing", async () => {
    minted = serverBoxOn(scratch, home, "FAKE_CODEX_");
    const instance = await start(KINDS[2], "codex-declared", "");
    await expect(instance.adapter.sendTurn({ threadId: "t-nokey", text: "hi", model: "m1" })).rejects.toThrow("Providers");
    expect(existsSync(join(scratch, "dump.json"))).toBe(false);
  });
});

describe("a declared provider on an internal address", () => {
  const internal = { ...DECLARATION, internal: true, baseUrl: "http://model.internal:8000/v1" };
  const startInternal = async () => {
    createProviderCredentialStore(DATA_DIR).set("codex-declared", SECRET, internal);
    return start({ kind: "a declared provider", keyEnv: "ACME_API_KEY", config: { declaration: internal } } as unknown as Kind, "codex-declared", "");
  };

  it("is refused while the address is not released, saying where to release it, and starts nothing", async () => {
    minted = serverBoxOn(scratch, home, "FAKE_CODEX_");
    const instance = await startInternal();
    const refused = { errorKey: "serverError.addresses.providerNotReleased", message: expect.stringContaining("under AI providers") };
    await expect(instance.adapter.sendTurn({ threadId: "t-closed", text: "hi", model: "m1" })).rejects.toMatchObject(refused);
    await expect(instance.generateMemoryText!("remember")).rejects.toMatchObject(refused);
    expect(existsSync(join(scratch, "dump.json"))).toBe(false);
    expect(existsSync(join(scratch, "text.jsonl"))).toBe(false);
  });

  it("runs once the address is released", async () => {
    setReleaseSource({ entries: () => [{ use: "provider", scheme: "http", host: "model.internal", port: 8000, addresses: ["10.0.0.5"] }], ownPort: () => false });
    minted = serverBoxOn(scratch, home, "FAKE_CODEX_");
    expect(await turn(await startInternal())).toMatchObject({ ok: true });
  });
});
