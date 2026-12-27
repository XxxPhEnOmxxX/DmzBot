// The credential ratchet (ADR 0012, section 3; Q116 with Q204): in server mode every bot process is planned with test
// values everywhere a credential could be (config.json, DmzBot's and the providers' variables, every engine's sign-in in
// HOME, workspace-credentials.json and the server's own files), and none of them may reach it, in its environment or in a
// file its box shows, but a broker token (dmz_t0_), the bearers minted for its turn and the declared environment of an MCP
// server by command. The refusal at process creation holds even where a driver's declaration is wrong.
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { instanceConfigs, type AppConfig } from "../config.ts";
import { CREDENTIAL_VAULT_FOLDER } from "../credential-declaration.ts";
import { PROVIDER_CREDENTIAL_ENV, WORKSPACE_CREDENTIAL_ENV } from "../credential-env.ts";
import { BUILT_IN_DRIVERS } from "../drivers/builtIn.ts";
import { ENGINE_FOLDERS } from "../engine-homes/layout.ts";
import { createProviderCredentialStore } from "../provider-credential-store.ts";
import { WEBHOOK_KEY_FILE } from "../webhooks.ts";
import { BOX_BROKER_PORT, BOX_EGRESS_PORT, BoxRunner, type WrappedSpawn } from "./box.ts";
import { BROKERED_PROVIDERS, UNBROKERED_KEY_ENV } from "./broker-env.ts";
import type { BrokerGrant } from "./broker.ts";
import { CredentialRefusedError, PROTECTED_SERVER_FILES, assertProcessPlanIsBrokered } from "./brokered-spawn.ts";
import { spawnAllowEnv } from "./env.ts";
import { planBox, under, visibleInBox, type BoxMutation, type BoxPlan, type BoxRequest } from "./plan.ts";
import { SERVER_MODE_SIGN_INS, signInFilePresent, signInMasks } from "./sign-in-masks.ts";

// Under the checkout, as in sign-in-masks.test.ts: a box keeps /tmp its own, so a fixture HOME there is never the box's.
const checkoutUnderTmp = ["/tmp", "/var/tmp", realpathSync(tmpdir())].some((base) => realpathSync(process.cwd()).startsWith(`${base}/`));
const root = realpathSync(mkdtempSync(join(process.cwd(), ".dmz-test-credential-ratchet-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const put = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const hex = () => randomBytes(24).toString("hex");

/** Every test value, by where it was put: none may reach a bot process. */
const planted = new Map<string, string>();
const secret = (where: string) => {
  const value = `planted-${where.replace(/[^A-Za-z0-9]+/g, "-")}-${randomBytes(4).toString("hex")}`;
  planted.set(value, where);
  return value;
};

/** The server's own environment with a credential in every name a driver could forget to strip. */
const SERVER_ENV: Record<string, string> = Object.fromEntries([...new Set([
  ...WORKSPACE_CREDENTIAL_ENV, ...PROVIDER_CREDENTIAL_ENV, ...UNBROKERED_KEY_ENV, ...BROKERED_PROVIDERS.map((provider) => provider.keyEnv),
  "DMZ_PHONE_TOKEN", "DMZ_CODEX_AUTH_SECRET", "DMZ_CODEX_AUTH_SOCKET", "DMZ_SMTP_PASSWORD", "DMZ_INSTALLATION_CREDENTIAL",
  "CLAUDE_CODE_OAUTH_TOKEN", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "GITLAB_PAT", "openai_api_key",
])].map((name) => [name, secret(`env ${name}`)]));

const DRIVERS = BUILT_IN_DRIVERS.map((driver) => driver.driverKind);

/** config.json with a key for every provider, and an instance of every driver. */
const CONFIG = {
  anthropic: { key: secret("config anthropic") }, openai: { key: secret("config openai") }, openrouter: { key: secret("config openrouter") },
  openaiCompat: { key: secret("config openai-compat"), url: "https://compat.acme.test/v1" }, mistral: { key: secret("config mistral") },
  cerebras: { key: secret("config cerebras") }, minimax: { key: secret("config minimax") }, groq: { key: secret("config groq") },
  greenference: { key: secret("config greenference") }, modelgo: { key: secret("config modelgo") }, meta: { key: secret("config meta") },
  deepseek: { key: secret("config deepseek") }, xai: { key: secret("config xai") }, opencodeGo: { apiKey: secret("config opencode") },
  instances: Object.fromEntries(DRIVERS.map((kind) => [kind, { driver: kind, config: kind === "claudeAgent" ? { requireApiKey: true } : {} }])),
} as unknown as AppConfig;
const INSTANCES = instanceConfigs(CONFIG);
const instanceEnv = (kind: string): Record<string, string> => ({ ...INSTANCES[kind]?.environment });

/** The bearers the turn mints (server/index.ts mintInternalCapability: 24 random bytes in hex). */
const minted = { DMZ_COMMS_TOKEN: hex(), DMZ_CONTROL_TOKEN: hex(), DMZ_CONNECTOR_TOKEN: hex(), DMZ_MCP_TOKEN_COMPUTER: hex() };
const mintedBearer = (value: string) => Object.values(minted).includes(value);

/** A file put in a sign-in folder the server mode masks whole. */
const IN_FOLDER = "planted-credential";

/** Every engine's sign-in files at their places in `home`: the ENGINE_FOLDERS ones and the server mode's own list. */
function signInFiles(home: string): Array<{ drivers: readonly string[]; path: string }> {
  return [
    ...ENGINE_FOLDERS.flatMap((folder) => folder.shared.map((name) => ({ drivers: folder.drivers, path: join(home, folder.home, name) }))),
    ...SERVER_MODE_SIGN_INS.flatMap((engine) => (engine.files ?? [IN_FOLDER]).map((name) => ({ drivers: engine.drivers, path: join(home, engine.home, name) }))),
  ];
}

const bridge = { socat: null, bridgeScript: "/app/box-bridge.js", node: "/usr/local/bin/node" };

/** A server's HOME and data folder, with test values in every place, and every engine signed in but `except`. */
function server(name: string, except: readonly string[] = []) {
  const home = join(root, name), dataDir = join(home, ".dmzbot");
  const files: string[] = [];
  for (const file of [...PROTECTED_SERVER_FILES, "config.json.bak.20261214-000000", "identity.db-wal", "sessions.json.tmp", join("doctor-backups", "20261214", "config.json"), join(".backups", "company.tar"), join("people-connections", "github", `p_${"a".repeat(22)}`, "token.json"), join(CREDENTIAL_VAULT_FOLDER, "acme.json")]) {
    put(join(dataDir, file), secret(`data ${file}`));
    files.push(join(dataDir, file));
  }
  for (const { drivers, path } of signInFiles(home)) {
    if (drivers.some((driver) => except.includes(driver))) continue;
    put(path, `{"token":"${secret(`sign-in ${relative(home, path)}`)}"}`);
    files.push(path);
  }
  const cwd = join(dataDir, "task-workspaces", "bot-a", "thread-1");
  for (const folder of [cwd, join(dataDir, "workspaces", "bot-a"), join(dataDir, "box")]) mkdirSync(folder, { recursive: true });
  const setup = (mutate?: BoxMutation) => ({
    dataDir, home, codeRoots: [], engineRoots: [],
    bridges: [{ name: "egress", port: BOX_EGRESS_PORT, socket: join(dataDir, "box", "egress.sock") }, { name: "broker", port: BOX_BROKER_PORT, socket: join(dataDir, "box", "broker.sock") }],
    ...(mutate ? { mutate: new Set([mutate]) } : {}),
  });
  const broker = { port: BOX_BROKER_PORT, mintForProcess: () => ({ token: `dmz_t0_${hex()}` }), revoke: () => {} };
  const runner = (options: { serverMode: boolean; lookup?: boolean; mutate?: BoxMutation }) => {
    const made = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup: setup(options.mutate), denyEnv: new Set(WORKSPACE_CREDENTIAL_ENV), broker, serverMode: options.serverMode });
    if (options.lookup) made.trustTurnBearers(mintedBearer);
    return made;
  };
  /** The spawn of a turn: its bearers, and what the caller adds. */
  const request = (over: Partial<BoxRequest> & { env?: Record<string, string> }): BoxRequest => ({
    command: "engine", args: [], cwd, ...over, env: { PATH: "/usr/bin", HOME: home, ...minted, ...over.env },
  });
  return { home, dataDir, cwd, files, setup, runner, request };
}

/** What of the test values reached the process: in its environment, or in a file its box shows (at its own path, or
 * through a mount of a folder that holds it). `declared` are values the person gave an MCP server by command. */
function leaks(wrapped: Pick<WrappedSpawn, "env" | "plan">, files: readonly string[], declared: readonly string[] = []): string[] {
  const found: string[] = [];
  for (const [name, value] of Object.entries(wrapped.env)) {
    for (const [value_, where] of planted) if (value.includes(value_) && !declared.includes(value_)) found.push(`env ${name} has ${where}`);
  }
  for (const file of files) if (shown(wrapped.plan, file)) found.push(`file ${file}`);
  for (const [name, value] of Object.entries(wrapped.env)) {
    if (/^DMZ_(?:COMMS|CONTROL|CONNECTOR)_TOKEN$|^DMZ_MCP_TOKEN_/.test(name) && !mintedBearer(value)) found.push(`bearer ${name} not minted for the turn`);
  }
  return found;
}

function shown(plan: BoxPlan, file: string): boolean {
  if (visibleInBox(plan, file) !== "none") return true;
  return plan.mounts.some((mount) => (mount.kind === "bind" || mount.kind === "ro") && under(file, mount.source)
    && visibleInBox(plan, join(mount.target, relative(mount.source, file))) !== "none");
}

/** The spawn, or the refusal. */
function attempt(runner: BoxRunner, request: BoxRequest): { wrapped: WrappedSpawn } | { refused: CredentialRefusedError } {
  try {
    return { wrapped: runner.wrap(request) };
  } catch (error) {
    if (error instanceof CredentialRefusedError) return { refused: error };
    throw error;
  }
}

describe.skipIf(checkoutUnderTmp)("the credential ratchet: in server mode a bot process holds no credential but the broker's and its turn's", () => {
  const signedIn = server("every-engine-signed-in");

  it("every driver, with every engine signed in in HOME and keys everywhere: the process is refused, or gets none of them", () => {
    const outcomes: string[] = [];
    for (const kind of DRIVERS) {
      // As the driver builds it (its instance's environment), and as a driver that forgot to strip the server's.
      for (const env of [instanceEnv(kind), { ...SERVER_ENV, ...instanceEnv(kind) }]) {
        const request = signedIn.request({ engine: kind, env, allowEnv: spawnAllowEnv(instanceEnv(kind), env) });
        const result = attempt(signedIn.runner({ serverMode: true, lookup: true }), request);
        if ("refused" in result) { outcomes.push(`${kind}: refused`); continue; }
        expect(leaks(result.wrapped, signedIn.files), kind).toEqual([]);
        outcomes.push(`${kind}: clean`);
      }
    }
    expect(outcomes).toHaveLength(DRIVERS.length * 2);
    // Its own sign-in in HOME, and a key the broker does not cover: refused. An engine outside ENGINE_FOLDERS with no key:
    // started, its sign-in masked.
    expect(outcomes).toContain("claudeAgent: refused");
    expect(outcomes).toContain("groq: refused");
    expect(outcomes).toContain("qwenAgent: clean");
  });

  it("an accepted instance runs, with the broker's token in place of its key and the bearers its turn minted", () => {
    const claude = server("claude-by-key", ["claudeAgent"]);
    const wrapped = claude.runner({ serverMode: true, lookup: true }).wrap(claude.request({ engine: "claudeAgent", env: instanceEnv("claudeAgent"), allowEnv: spawnAllowEnv(instanceEnv("claudeAgent"), instanceEnv("claudeAgent")) }));
    expect(wrapped.env.ANTHROPIC_API_KEY).toMatch(/^dmz_t0_[0-9a-f]{48}$/);
    for (const [name, value] of Object.entries(minted)) expect(wrapped.env[name]).toBe(value);
    expect(leaks(wrapped, claude.files)).toEqual([]);

    const gemini = server("gemini-by-key", ["geminiAgent"]);
    const geminiEnv = { GEMINI_API_KEY: secret("instance gemini") };
    const boxed = gemini.runner({ serverMode: true }).wrap(gemini.request({ engine: "geminiAgent", env: geminiEnv, allowEnv: Object.keys(geminiEnv) }));
    expect(boxed.env.GEMINI_API_KEY).toMatch(/^dmz_t0_[0-9a-f]{48}$/);
    expect(leaks(boxed, gemini.files)).toEqual([]);

    // A shell step of a Skill Burger or a routine: no engine, the turn's bearers only.
    const step = signedIn.runner({ serverMode: true, lookup: true }).wrap(signedIn.request({}));
    expect(leaks(step, signedIn.files)).toEqual([]);
  });

  it("accepts the process's broker token in the proxy address, which tells the egress gate who connects (decisions.md#contratos-da-tarefa-15-da-05)", () => {
    const step = attempt(signedIn.runner({ serverMode: true, lookup: true }), signedIn.request({}));
    expect(step).toHaveProperty("wrapped");
    if (!("wrapped" in step)) return;
    for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"]) {
      expect(step.wrapped.env[name], name).toMatch(new RegExp(`^http://dmz:dmz_t0_[0-9a-f]{48}@127\\.0\\.0\\.1:${BOX_EGRESS_PORT}$`));
    }
    expect(leaks(step.wrapped, signedIn.files)).toEqual([]);
  });

  it("the turn's bearers pass only as the values minted for the turn, never another value under their names", () => {
    const run = (env: Record<string, string>, lookup: boolean) => attempt(signedIn.runner({ serverMode: true, lookup }), signedIn.request({ env }));
    const providerKey = SERVER_ENV.ANTHROPIC_API_KEY!;
    for (const name of Object.keys(minted)) {
      for (const lookup of [false, true]) expect(run({ [name]: providerKey }, lookup), `${name} with a provider's key`).toHaveProperty("refused");
      expect(run({ [name]: "ghp_" + "a".repeat(36) }, false), `${name} with a GitHub token`).toHaveProperty("refused");
      // A value in the minted format that this turn did not mint: refused where the server's lookup is wired (Task 16).
      expect(run({ [name]: hex() }, true), `${name} not minted`).toHaveProperty("refused");
      expect(run({ [name]: hex() }, false), `${name} in the minted format, no lookup`).toHaveProperty("wrapped");
    }
    const passed = run({}, true);
    expect(passed).toHaveProperty("wrapped");
    if ("wrapped" in passed) for (const [name, value] of Object.entries(minted)) expect(passed.wrapped.env[name]).toBe(value);
  });

  it("refuses the phone's token (Q202) and the Codex token bridge, whatever their value", () => {
    for (const name of ["DMZ_PHONE_TOKEN", "DMZ_CODEX_AUTH_SECRET", "DMZ_CODEX_AUTH_SOCKET"]) {
      const result = attempt(signedIn.runner({ serverMode: true, lookup: true }), signedIn.request({ env: { [name]: minted.DMZ_COMMS_TOKEN } }));
      expect(result, name).toHaveProperty("refused");
      if ("refused" in result) {
        expect(result.refused.reason).toBe("environment");
        expect(result.refused.subject).toBe(name);
        expect(result.refused.message).not.toContain(minted.DMZ_COMMS_TOKEN);
      }
    }
  });

  it("refuses a key the broker did not take, in any case and by any name, though the instance's declaration accepts it", () => {
    const claude = server("claude-and-a-stray-key", ["claudeAgent"]);
    const env = { ...instanceEnv("claudeAgent") };
    const cases: Array<[string, Partial<BoxRequest> & { env: Record<string, string> }]> = [
      ["XAI_API_KEY", { env: { ...env, XAI_API_KEY: SERVER_ENV.XAI_API_KEY! }, allowEnv: ["XAI_API_KEY"] }],
      ["openai_api_key", { env: { ...env, openai_api_key: SERVER_ENV.openai_api_key! }, allowEnv: ["openai_api_key"] }],
      ["GITLAB_PAT", { env: { ...env, GITLAB_PAT: SERVER_ENV.GITLAB_PAT! }, allowEnv: ["GITLAB_PAT"] }],
      ["CLAUDE_CODE_OAUTH_TOKEN", { env: { ...env, CLAUDE_CODE_OAUTH_TOKEN: SERVER_ENV.CLAUDE_CODE_OAUTH_TOKEN! } }],
      // On the host's network the broker is not there, and the key would stay raw.
      ["ANTHROPIC_API_KEY", { env, net: "shared" }],
    ];
    for (const [name, over] of cases) {
      const result = attempt(claude.runner({ serverMode: true, lookup: true }), claude.request({ engine: "claudeAgent", ...over }));
      expect(result, name).toHaveProperty("refused");
      if ("refused" in result) expect(result.refused.subject, name).toBe(name);
    }
  });

  it("accepts the environment the person declared for an MCP server by command, for that server only (Q204)", () => {
    const declared = secret("mcp server env");
    const env = { ACME_API_TOKEN: declared };
    const mcp = attempt(signedIn.runner({ serverMode: true }), signedIn.request({ env, allowEnv: ["ACME_API_TOKEN"], configured: true }));
    expect(mcp).toHaveProperty("wrapped");
    if ("wrapped" in mcp) {
      expect(mcp.wrapped.env.ACME_API_TOKEN).toBe(declared);
      expect(leaks(mcp.wrapped, signedIn.files, [declared])).toEqual([]);
    }
    // The same name vouched for an engine's spawn is a key the broker does not cover.
    expect(attempt(signedIn.runner({ serverMode: true }), signedIn.request({ env, allowEnv: ["ACME_API_TOKEN"] }))).toHaveProperty("refused");
  });

  it("refuses a plan that shows any engine's sign-in file, its own included, and the server mode's masks hide the others", () => {
    const fixture = server("plans-that-show-sign-ins");
    const setup = fixture.setup();
    for (const { drivers, path } of signInFiles(fixture.home)) {
      const request = fixture.request({ engine: drivers[0]! });
      const env = { PATH: "/usr/bin" };
      // Without the server mode's masks (a local plan), the box shows it: refused.
      const local = planBox(setup, request, signInMasks({ home: fixture.home, dataDir: fixture.dataDir, env: request.env, engine: request.engine }));
      expect(() => assertProcessPlanIsBrokered({ plan: local, env }, { home: fixture.home, dataDir: fixture.dataDir }), path).toThrow(CredentialRefusedError);
      // With them, only the spawn's own engine's file is still there, and it alone is refused.
      const masked = planBox(setup, request, signInMasks({ home: fixture.home, dataDir: fixture.dataDir, env: request.env, engine: request.engine, serverMode: true }));
      const others = signInFiles(fixture.home).filter((file) => !file.drivers.includes(drivers[0]!));
      for (const other of others) expect(shown(masked, other.path), `${other.path} in a ${drivers[0]} box`).toBe(false);
    }
  });

  it("no plan mounts identity.db, sessions.json, config.json, workspace-credentials.json, external-runtimes.json, external-agents.json or their backups, nor a folder that holds them", () => {
    const fixture = server("protected-files");
    const ctx = { home: fixture.home, dataDir: fixture.dataDir };
    const plan = planBox(fixture.setup(), fixture.request({}), signInMasks({ home: fixture.home, dataDir: fixture.dataDir, env: {}, serverMode: true }));
    const env = { PATH: "/usr/bin" };
    expect(() => assertProcessPlanIsBrokered({ plan, env }, ctx)).not.toThrow();
    const dataFiles = fixture.files.filter((file) => under(file, fixture.dataDir));
    expect(dataFiles.filter((file) => shown(plan, file))).toEqual([]);

    const mounted = (mounts: BoxPlan["mounts"]) => ({ ...plan, mounts: [...plan.mounts, ...mounts] });
    const mutations: Array<[string, BoxPlan]> = [
      ...dataFiles.map((file): [string, BoxPlan] => [`ro ${relative(fixture.dataDir, file)}`, mounted([{ kind: "ro", source: file, target: file }])]),
      ["the data folder", mounted([{ kind: "bind", source: fixture.dataDir, target: fixture.dataDir }])],
      ["HOME's parent", mounted([{ kind: "ro", source: dirname(fixture.home), target: dirname(fixture.home) }])],
      ["the data folder elsewhere", mounted([{ kind: "ro", source: fixture.dataDir, target: "/team-files" }])],
      ["a person's GitHub sign-in", mounted([{ kind: "ro", source: join(fixture.dataDir, "people-connections"), target: "/apps" }])],
      ["doctor-backups", mounted([{ kind: "ro", source: join(fixture.dataDir, "doctor-backups"), target: "/backups" }])],
      ["the providers folder", mounted([{ kind: "bind", source: join(fixture.dataDir, "providers"), target: join(fixture.dataDir, "providers") }])],
      ["the providers folder elsewhere", mounted([{ kind: "ro", source: join(fixture.dataDir, "providers"), target: "/engines" }])],
      ["one provider credential elsewhere", mounted([{ kind: "ro", source: join(fixture.dataDir, CREDENTIAL_VAULT_FOLDER, "acme.json"), target: "/key.json" }])],
    ];
    for (const [what, mutated] of mutations) {
      // The ratchet's own check sees it: a mutation that mounts a protected file makes this test fail.
      expect(dataFiles.some((file) => shown(mutated, file)), what).toBe(true);
      expect(() => assertProcessPlanIsBrokered({ plan: mutated, env }, ctx), what).toThrow(CredentialRefusedError);
    }
    // The box's own test mutation that binds the data folder is refused at creation.
    const result = attempt(fixture.runner({ serverMode: true, mutate: "bind-data" }), fixture.request({}));
    expect(result).toHaveProperty("refused");
    if ("refused" in result) expect(result.refused.reason).toBe("server-file");
  });

  it("an engine's own folder is shown from engine-accounts/, never from inside providers/", () => {
    const fixture = server("engine-folder-under-providers");
    const plan = planBox(fixture.setup(), fixture.request({}), signInMasks({ home: fixture.home, dataDir: fixture.dataDir, env: {}, serverMode: true }));
    const check = (folder: string) => () => assertProcessPlanIsBrokered({ plan: { ...plan, mounts: [...plan.mounts, { kind: "bind" as const, source: folder, target: folder }] }, env: { PATH: "/usr/bin" } }, { home: fixture.home, dataDir: fixture.dataDir });
    expect(check(join(fixture.dataDir, "engine-accounts", "claude-endpoint"))).not.toThrow();
    expect(check(join(fixture.dataDir, "providers", "claude-endpoint"))).toThrow(CredentialRefusedError);
  });

  it("a declared engine's key reaches no process: refused while raw, passing as the broker's token", () => {
    const fixture = server("declared-engine", ["customAcp"]), raw = secret("instance declared");
    const run = (value: string) => attempt(fixture.runner({ serverMode: true, lookup: true }), fixture.request({ engine: "customAcp", env: { ACME_API_KEY: value }, allowEnv: ["ACME_API_KEY"] }));
    const refused = run(raw);
    expect(refused).toHaveProperty("refused");
    if ("refused" in refused) expect(refused.refused.subject).toBe("ACME_API_KEY");
    const passed = run(`dmz_t0_${hex()}`);
    expect(passed).toHaveProperty("wrapped");
    if ("wrapped" in passed) expect(leaks(passed.wrapped, fixture.files)).toEqual([]);
  });

  it.each([true, false])("a declared engine gets dmz_t0_ in its keyEnv and the broker in its baseUrlEnv from BoxRunner, never the vault's key (server mode %s)", async (serverMode) => {
    const fixture = server(`declared-runner-${serverMode}`, ["customAcp"]), key = secret(`vault key ${serverMode}`);
    const declaration = { keyEnv: "ACME_API_KEY", header: "x-api-key", baseUrlEnv: "ACME_BASE_URL", baseUrl: "https://models.acme.example/v1" };
    const store = createProviderCredentialStore(fixture.dataDir);
    store.set("acme", key, declaration);
    const granted: Array<Record<string, BrokerGrant>> = [];
    const broker = { port: BOX_BROKER_PORT, mintForProcess: (input: { grants: Record<string, BrokerGrant> }) => { granted.push(input.grants); return { token: `dmz_t0_${hex()}` }; }, revoke: () => {} };
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup: fixture.setup(), denyEnv: new Set(WORKSPACE_CREDENTIAL_ENV), broker, serverMode });
    const wrapped = runner.wrap(fixture.request({ engine: "customAcp", declared: [{ ...declaration, name: "declared", current: (sentTo) => store.current("acme", sentTo) }] }));
    expect(wrapped.env.ACME_API_KEY).toBe(wrapped.token);
    expect(wrapped.env.ACME_BASE_URL).toBe(`http://127.0.0.1:${BOX_BROKER_PORT}/b/${wrapped.token}/declared`);
    expect(JSON.stringify([wrapped.args, wrapped.env])).not.toContain(key);
    if (serverMode) expect(leaks(wrapped, fixture.files)).toEqual([]);
    await expect(granted.at(-1)!.declared!.current!()).resolves.toBe(key);
  });

  it.each([WEBHOOK_KEY_FILE, "event-channels-key", "event-channels.db", "event-channels.db-wal", "work-lines.db", "work-lines.db-wal", "messengers-key", "messengers.db", "messengers.db-wal"])("refuses a plan that mounts %s, at its own place or elsewhere", (name) => {
    const fixture = server(`protected-${name}`), file = join(fixture.dataDir, name);
    put(file, secret(`data ${name}`));
    for (const target of [file, "/elsewhere"]) {
      const plan: BoxPlan = { ...planBox(fixture.setup(), fixture.request({})), mounts: [{ kind: "ro", source: file, target }] };
      expect(() => assertProcessPlanIsBrokered({ plan, env: {} }, { home: fixture.home, dataDir: fixture.dataDir }), target).toThrow(expect.objectContaining({ reason: "server-file", subject: name }));
    }
  });

  it("Claude's settings.json and settings.local.json keep a key: server mode masks them in HOME and in the folder CLAUDE_CONFIG_DIR names, and they refuse no instance", () => {
    const fixture = server("claude-settings", ["claudeAgent"]);
    const accounts = [join(fixture.dataDir, "engine-accounts", "claude-endpoint"), join(root, "claude-account-outside-home")];
    const settingsIn = (folder: string) => ["settings.json", "settings.local.json"].map((name) => join(folder, name));
    const inHome = settingsIn(join(fixture.home, ".claude"));
    for (const file of [...inHome, ...accounts.flatMap(settingsIn)]) put(file, JSON.stringify({ env: { ANTHROPIC_API_KEY: secret(`claude settings ${file}`) }, apiKeyHelper: "/usr/local/bin/acme-key" }));
    for (const account of [undefined, ...accounts]) {
      const files = [...inHome, ...(account ? settingsIn(account) : [])];
      const request = fixture.request({ engine: "claudeAgent", env: account ? { CLAUDE_CONFIG_DIR: account } : {} });
      const boxed = fixture.runner({ serverMode: true, lookup: true }).wrap(request);
      for (const file of files) expect(shown(boxed.plan, file), `server mode, ${file}`).toBe(false);
      expect(leaks(boxed, files)).toEqual([]);
      const local = fixture.runner({ serverMode: false }).wrap(request);
      for (const file of files) expect(shown(local.plan, file), `serverMode off, ${file}`).toBe(true);
    }
    // Only hidden: their presence refuses no Claude instance (Task 16's loginFilePresent).
    expect(signInFilePresent("claudeAgent", fixture.home)).toBe(false);
    // A plan that shows one anyway (a local plan, with no other sign-in in HOME) is refused at creation.
    const bare = server("claude-settings-only", DRIVERS);
    put(join(bare.home, ".claude", "settings.json"), "{}");
    const local = bare.runner({ serverMode: false }).wrap(bare.request({ engine: "claudeAgent" }));
    expect(() => assertProcessPlanIsBrokered({ plan: local.plan, env: {} }, { home: bare.home, dataDir: bare.dataDir })).toThrow(join(".claude", "settings.json"));
  });

  it("serverMode off (the box's own checks): no refusal, and the sign-ins outside ENGINE_FOLDERS stay as they were", () => {
    const local = signedIn.runner({ serverMode: false });
    const wrapped = local.wrap(signedIn.request({ env: { XAI_API_KEY: SERVER_ENV.XAI_API_KEY!, DMZ_PHONE_TOKEN: "phone" }, allowEnv: ["XAI_API_KEY"] }));
    expect(wrapped.env.XAI_API_KEY).toBe(SERVER_ENV.XAI_API_KEY);
    const outside = SERVER_MODE_SIGN_INS.flatMap((engine) => (engine.files ?? [IN_FOLDER]).map((name) => join(signedIn.home, engine.home, name)));
    for (const file of outside) expect(visibleInBox(wrapped.plan, file), file).toBe("rw");
  });
});
