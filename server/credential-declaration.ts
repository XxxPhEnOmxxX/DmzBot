// How each driver's instances sign in (ADR 0012, section 3; the 2026-12-13-05 inventory, part A, and Q180 to Q187). In
// server mode a bot process may hold no credential but a broker token: the server refuses an instance whose key the
// broker does not cover, or that signs in by subscription, and every driver must say which it is, so a new one is
// refused until it does. The class is the whole instance's, and the worst of what it holds decides (Q184).
import { join } from "node:path";

import type { ProviderDeclaration } from "../shared/provider-credential.ts";
import { BROKERED_PROVIDERS, UNBROKERED_KEY_ENV } from "./bot-box/broker-env.ts";

/**
 * - `none`: nothing to sign in with (OpenCode's free models, Ollama without a key);
 * - `server-held-key`: a provider by API whose key the server sends in its own requests, never to a bot process (Q186);
 * - `brokered-key`: a key the broker covers, which the bot process gets only as a broker token;
 * - `brokered-subscription`: a subscription whose credential the server holds and renews; the bot process gets only a
 *   broker token (ADR 0017);
 * - `unbrokered-key`: a key the broker does not cover (no base URL, sent by the ACP `authenticate`, kept in the engine's
 *   own files, or not proven to go through the broker);
 * - `subscription-login`: a sign-in kept in a login file or token (Claude, Codex and the ChatGPT plan, and others).
 */
export type CredentialDeclaration = "none" | "server-held-key" | "brokered-key" | "brokered-subscription" | "unbrokered-key" | "subscription-login";

export type ServerModeRefusal = "unbrokered-key" | "subscription-login" | "undeclared";

export interface CredentialInstance {
  driver: string;
  instanceId: string;
  /** The instance's decoded or raw config (InstanceConfig.config). */
  config?: unknown;
  /** The environment the instance's processes start with (InstanceConfig.environment, with the keys the server adds from
   * config.json). Pass `{}` for one that has none: without it the instance gets the worst class its driver admits. */
  environment?: Record<string, string>;
}

export type { ProviderDeclaration };

/** Where the server keeps provider credentials, below its data folder. No box may show it (brokered-spawn.ts). */
export const CREDENTIAL_VAULT_FOLDER = join("providers", ".credentials");

export interface ServerModeRefusalContext {
  /** Whether a sign-in file of this driver's engine is in the server's HOME, where a box would show it. Not asked
   * without it. */
  loginFilePresent?(driver: string): boolean;
  /** Whether the server holds this instance's subscription credential itself. Without it, a subscription is refused. */
  serverSubscription?(instance: CredentialInstance): boolean;
}

const RANK: Record<CredentialDeclaration, number> = { none: 0, "server-held-key": 1, "brokered-key": 2, "brokered-subscription": 3, "unbrokered-key": 4, "subscription-login": 5 };

function worst(...classes: CredentialDeclaration[]): CredentialDeclaration {
  return classes.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), "none");
}

type Config = Record<string, unknown>;
type Env = Record<string, string>;

interface DriverDeclaration {
  /** Runs in the server's own process: a key it has goes into a request the server makes. */
  inServer?: true;
  /** The provider keys this engine's CLI is proven to send through the broker (a base URL it honours). */
  brokered?: readonly string[];
  /** Admits a provider declaration; `addressInFile` when the engine reads the address from a file, not a variable. */
  declarable?: { addressInFile?: true; needsModels?: true; names?: { keyEnv: string; baseUrlEnv: string; refusal: "serverError.provider.kimiNames" }; bearerOnly?: true };
  /** Whether a subscription of this instance may be one the server holds (Claude's token, the ChatGPT plan). */
  holdable?(config: Config): boolean;
  /** The worst class the driver admits: what an instance gets when its environment is unknown. */
  worst: CredentialDeclaration;
  /** The class by the instance's settings and keys, before the environment's keys are weighed. */
  base(config: Config, env: Env): CredentialDeclaration;
}

const has = (env: Env, name: string) => Boolean(env[name]?.trim()) && !isBrokerToken(env[name]!);
const isBrokerToken = (value: string) => value.trim().startsWith("dmz_t0_");

/** A sign-in that is no key: a subscription's token, and the Codex token bridge. */
const SUBSCRIPTION_ENV = new Set(["CLAUDE_CODE_OAUTH_TOKEN", "DMZBOT_CHATGPT_TOKEN", "DMZ_CODEX_AUTH_SECRET", "DMZ_CODEX_AUTH_SOCKET"]);
/** Settings that switch an engine to a sign-in the broker does not cover, though their names are no key's. */
const UNCOVERED_SWITCH_ENV = new Set(["AWS_PROFILE", "AWS_ACCESS_KEY_ID", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "GOOGLE_GENAI_USE_VERTEXAI", "GOOGLE_APPLICATION_CREDENTIALS"]);
const KEY_ENV = new Set([...UNBROKERED_KEY_ENV, ...BROKERED_PROVIDERS.map((provider) => provider.keyEnv)]);
/** The usual endings of a credential's name, in upper case. PAT and AUTH only as a whole word, so PATH, OPENAI_COMPAT and
 * GIT_AUTHOR_NAME are no credential. */
const KEY_NAME = /(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?|_KEY_ID|KEY_?FILE|(?:^|_)PAT|(?:^|_)O?AUTH)$/;

/** Whether an environment name holds a credential, in any case: a process reads `openai_api_key` as readily as the
 * upper-case name. The credential ratchet uses the same test. */
export function isCredentialEnvName(name: string): boolean {
  const upper = name.toUpperCase();
  return SUBSCRIPTION_ENV.has(upper) || KEY_ENV.has(upper) || UNCOVERED_SWITCH_ENV.has(upper) || KEY_NAME.test(upper);
}

/** The worst class the instance's environment holds, for an engine whose CLI is proven to use the broker for `brokered`. */
function environmentClass(env: Env, brokered: readonly string[]): CredentialDeclaration {
  let found: CredentialDeclaration = "none";
  for (const name of Object.keys(env)) {
    if (!has(env, name)) continue;
    if (SUBSCRIPTION_ENV.has(name.toUpperCase())) found = worst(found, "subscription-login");
    // Exact name only: the broker rewrites the name the CLI reads, and the same key under another case stays raw.
    else if (brokered.includes(name)) found = worst(found, "brokered-key");
    else if (isCredentialEnvName(name)) found = worst(found, "unbrokered-key");
  }
  return found;
}

const always = (declaration: CredentialDeclaration): DriverDeclaration => ({ worst: declaration, base: () => declaration });
/** A provider by API: its key, if any, stays in the server (Q186). */
const serverHeld: DriverDeclaration = { inServer: true, worst: "server-held-key", base: () => "server-held-key" };
/** An engine that takes a key of its own (named in `keys`) or else its own sign-in. */
const keyOrLogin = (...keys: string[]): DriverDeclaration => ({
  worst: "subscription-login",
  base: (_config, env) => (keys.some((key) => has(env, key)) ? "unbrokered-key" : "subscription-login"),
});
/** An engine whose instance carries keys of several providers and a login file: no key, no credential (Q184). */
const manyKeys: DriverDeclaration = { worst: "subscription-login", base: () => "none" };

/** One line per driver in server/drivers/builtIn.ts, by its driverKind. */
export const CREDENTIAL_DECLARATIONS: Readonly<Record<string, DriverDeclaration>> = {
  claudeAgent: {
    holdable: () => true,
    brokered: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"],
    worst: "subscription-login",
    // Bedrock is refused (Q180); a key, an endpoint and the organization's models go through the broker.
    base: (config) => (config.bedrock === true ? "unbrokered-key"
      : config.requireApiKey === true || config.managed === true || Array.isArray(config.endpointModels) ? "brokered-key"
        : "subscription-login"),
  },
  // Refused unless declared or held by the server: its own sign-in (which may also keep a key), the ChatGPT plan by the
  // token bridge or a device code, and another provider in config.toml (Q182), whose key the broker covers only through
  // a declaration. The direct endpoint and the organization's models go through the broker.
  codex: {
    declarable: { addressInFile: true, needsModels: true, bearerOnly: true },
    // The keys of the direct endpoint and of the organization's models (codex-declared.ts).
    brokered: ["DMZBOT_CODEX_API_KEY", "DMZBOT_COMPANY_API_KEY"],
    holdable: (config) => config.authMode === "chatgpt-plan",
    worst: "subscription-login",
    base: (config) => (config.endpoint !== undefined || config.managed !== undefined) && config.authMode === undefined ? "brokered-key" : "subscription-login",
  },
  grokAgent: always("subscription-login"),
  grokBuild: always("unbrokered-key"),
  geminiAgent: {
    brokered: ["GEMINI_API_KEY"],
    worst: "subscription-login",
    // GOOGLE_API_KEY is the Vertex method (Q183), weighed with the environment's keys.
    base: (_config, env) => (has(env, "GEMINI_API_KEY") || has(env, "GOOGLE_API_KEY") ? "none" : "subscription-login"),
  },
  kimiAgent: { ...always("subscription-login"), declarable: { needsModels: true, names: { keyEnv: "KIMI_MODEL_API_KEY", baseUrlEnv: "KIMI_MODEL_BASE_URL", refusal: "serverError.provider.kimiNames" } } },
  droidAgent: keyOrLogin("FACTORY_API_KEY"),
  opencodeGo: manyKeys,
  qwenAgent: { ...always("unbrokered-key"), declarable: { addressInFile: true, needsModels: true } },
  hermesAgent: { ...always("unbrokered-key"), declarable: { addressInFile: true, needsModels: true } },
  clineAgent: keyOrLogin("CLINE_API_KEY"),
  copilotAgent: keyOrLogin("COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"),
  commandCodeAgent: keyOrLogin("COMMAND_CODE_API_KEY"),
  // Its login and the key `mcode provider set-minimax-key` saves both stay in its own files.
  minimaxCodeAgent: always("subscription-login"),
  qoderAgent: keyOrLogin("QODER_PERSONAL_ACCESS_TOKEN"),
  kiroAgent: keyOrLogin("KIRO_API_KEY"),
  // The key also goes by the ACP authenticate, as Grok Build's does.
  devinAgent: keyOrLogin("WINDSURF_API_KEY"),
  ompAgent: manyKeys,
  mistralVibeAgent: keyOrLogin("MISTRAL_API_KEY"),
  customAcp: { ...always("unbrokered-key"), declarable: {} },
  piAgent: manyKeys,
  "openai-compat": {
    inServer: true,
    worst: "server-held-key",
    base: (config, env) => (typeof config.apiKeyEnv === "string" || Object.keys(env).some((name) => isCredentialEnvName(name) && has(env, name)) ? "server-held-key" : "none"),
  },
  antigravityAgent: always("subscription-login"),
  minimax: serverHeld,
  mistral: serverHeld,
  cerebras: serverHeld,
  groq: serverHeld,
  greenference: serverHeld,
  modelgo: serverHeld,
  meta: serverHeld,
  grok: serverHeld,
  // The key in the engine's own ~/.dsh, or DEEPSEEK_API_KEY.
  deepseekAgent: always("unbrokered-key"),
  museCode: keyOrLogin("META_API_KEY"),
};

const asConfig = (config: unknown): Config => (config && typeof config === "object" && !Array.isArray(config) ? config as Config : {});

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEADER_NAME = /^[a-z0-9][a-z0-9-]*$/;
/** A model's id as it goes into an engine's settings file. */
const MODEL_ID = /^[\w.:/@-]{1,200}$/;

const isAddress = (value: unknown) => {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password;
  } catch { return false; }
};

/** Why a declaration would be saved and never work on this engine, as the line that says so, or null. */
export function declarationProblem(driver: string, value: unknown): "serverError.provider.kimiNames" | "serverError.provider.codexHeader" | null {
  const declarable = Object.hasOwn(CREDENTIAL_DECLARATIONS, driver) ? CREDENTIAL_DECLARATIONS[driver]!.declarable : undefined;
  if (!declarable) return null;
  const { keyEnv, header, baseUrlEnv } = asConfig(value);
  if (declarable.bearerOnly && header !== "authorization") return "serverError.provider.codexHeader";
  const { names } = declarable;
  return names && (keyEnv !== names.keyEnv || baseUrlEnv !== names.baseUrlEnv) ? names.refusal : null;
}

/** The declaration when it is one the broker can serve for this driver, or null. */
export function usableDeclaration(driver: string, value: unknown): ProviderDeclaration | null {
  const declarable = Object.hasOwn(CREDENTIAL_DECLARATIONS, driver) ? CREDENTIAL_DECLARATIONS[driver]!.declarable : undefined;
  if (!declarable || declarationProblem(driver, value)) return null;
  const addressInFile = declarable.addressInFile === true;
  const { keyEnv, header, baseUrlEnv, baseUrl, internal, models } = asConfig(value);
  // Security: the key's variable must be one the spawn refusal knows as a credential, and no switch to another sign-in.
  if (typeof keyEnv !== "string" || !ENV_NAME.test(keyEnv) || !isCredentialEnvName(keyEnv)
    || SUBSCRIPTION_ENV.has(keyEnv.toUpperCase()) || UNCOVERED_SWITCH_ENV.has(keyEnv.toUpperCase())) return null;
  if (typeof header !== "string" || !HEADER_NAME.test(header) || !isAddress(baseUrl)) return null;
  if (baseUrlEnv === undefined ? !addressInFile : typeof baseUrlEnv !== "string" || !ENV_NAME.test(baseUrlEnv) || isCredentialEnvName(baseUrlEnv)) return null;
  if (internal !== undefined && typeof internal !== "boolean") return null;
  if (models === undefined ? declarable.needsModels : !Array.isArray(models) || !models.length || !models.every((id) => typeof id === "string" && MODEL_ID.test(id))) return null;
  return value as ProviderDeclaration;
}

/** A Codex with an endpoint or the organization's models already says where its key goes: it takes no declaration. */
export function hasOwnAddress(instance: { driver: string; config?: unknown }): boolean {
  const config = asConfig(instance.config);
  return instance.driver === "codex" && (config.endpoint !== undefined || config.managed !== undefined);
}

/** For an instance that takes a declaration, the usable one it has (or none yet); null when it takes none. */
export function declaredProvider(instance: { driver: string; config?: unknown } | undefined): { declaration: ProviderDeclaration | undefined } | null {
  if (!instance || !Object.hasOwn(CREDENTIAL_DECLARATIONS, instance.driver) || !CREDENTIAL_DECLARATIONS[instance.driver]!.declarable) return null;
  const config = asConfig(instance.config);
  if (config.authMode !== undefined || hasOwnAddress(instance)) return null;
  return { declaration: usableDeclaration(instance.driver, config.declaration) ?? undefined };
}

/** The instance's class, or null when its driver declares none. */
export function declarationOf(instance: CredentialInstance, ctx: ServerModeRefusalContext = {}): CredentialDeclaration | null {
  const declared = Object.hasOwn(CREDENTIAL_DECLARATIONS, instance.driver) ? CREDENTIAL_DECLARATIONS[instance.driver]! : null;
  if (!declared) return null;
  if (!instance.environment) return declared.worst;
  const env = instance.environment, config = asConfig(instance.config);
  let base = declared.base(config, env), brokered = declared.brokered ?? [];
  // A Codex instance in a sign-in mode of its own takes no declaration.
  if (declared.declarable && config.declaration !== undefined && config.authMode === undefined) {
    const usable = usableDeclaration(instance.driver, config.declaration);
    base = usable ? "brokered-key" : "unbrokered-key";
    if (usable) brokered = [...brokered, usable.keyEnv];
  }
  if (base === "subscription-login" && declared.holdable?.(config) && ctx.serverSubscription?.(instance)) base = "brokered-subscription";
  return declared.inServer ? base : worst(base, environmentClass(env, brokered));
}

/** Why server mode refuses to use the instance, or null when it may. The caller asks only in server mode. */
export function serverModeRefusalOf(instance: CredentialInstance, ctx: ServerModeRefusalContext = {}): ServerModeRefusal | null {
  const declaration = declarationOf(instance, ctx);
  if (declaration === null) return "undeclared";
  if (declaration === "unbrokered-key" || declaration === "subscription-login") return declaration;
  // An engine's sign-in file in HOME would be readable in its box beside the key: the instance is refused for it.
  if (!CREDENTIAL_DECLARATIONS[instance.driver]!.inServer && ctx.loginFilePresent?.(instance.driver)) return "subscription-login";
  return null;
}
