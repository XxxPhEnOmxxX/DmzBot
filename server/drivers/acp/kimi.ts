// Kimi Code 2.5.3 ignores the global -m option when opening an ACP session;
// its model config option selects both subscription and configured API providers.
import { readdirSync, readFileSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import type { ModelCatalog } from "../../contracts.ts";
import type { DeviceSignIn, DeviceSignInState } from "../device-auth.ts";
import type { AcpSupport } from "./core.ts";
import { declarableAcpDriver } from "./declared.ts";
import { classifyKimiError, describeKimiAccountError, kimiSignInExpired } from "./kimi-expired.ts";
import { watchKimiPromptTokens } from "./kimi-usage.ts";
import { selectAdvertisedMode } from "./session-modes.ts";
import { currentEngineCatalog } from "../../model-manifest/manifest.ts";
import { ENGINE_MODEL_ID } from "../../model-manifest/schema.ts";

const SLUG = ENGINE_MODEL_ID.kimi;

function kimiDataRoot(env: Record<string, string | undefined>): string {
  return env.KIMI_CODE_HOME || join(env.HOME || env.USERPROFILE || homedir(), ".kimi-code");
}

/** kimi-code 2.4.1 (resolveKimiTokenStorageName) keeps a kimi.com login in credentials/kimi-code.json and a kimi.ai
 * one, the region it picks outside China, in credentials/kimi-code-env-<hash>.json. */
const KIMI_TOKEN_FILE = /^kimi-code(?:-env-[0-9a-f]+)?\.json$/;

/** kimi-code 2.4.1 (revokedTombstone) keeps a sign-in the provider refused as a file with both tokens empty, and reads an
 * unparseable file as no sign-in. */
function kimiTokenHeld(path: string): boolean {
  try {
    const token: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!token || typeof token !== "object") return false;
    const { access_token: access, refresh_token: refresh } = token as Record<string, unknown>;
    return !(access === "" && refresh === "");
  } catch {
    return false;
  }
}

/** Whether kimi-code marked the stored sign-in refused (its revokedTombstone) and holds no other: never a sign-in that
 * was simply never made. */
export function kimiSignInRefused(env: Record<string, string | undefined>): boolean {
  const credentials = join(kimiDataRoot(env), "credentials");
  let names: string[];
  try {
    names = readdirSync(credentials).filter((name) => KIMI_TOKEN_FILE.test(name));
  } catch {
    return false;
  }
  const refused = (name: string) => {
    try {
      const token = JSON.parse(readFileSync(join(credentials, name), "utf8")) as Record<string, unknown> | null;
      return token?.access_token === "" && token?.refresh_token === "";
    } catch {
      return false;
    }
  };
  return names.some(refused) && !names.some((name) => kimiTokenHeld(join(credentials, name)));
}

/** Reads the child's own data root (a custom HOME or KIMI_CODE_HOME), never the server user's. */
function kimiSignedIn(env: Record<string, string | undefined>): boolean {
  const credentials = join(kimiDataRoot(env), "credentials");
  try {
    return readdirSync(credentials).some((name) => KIMI_TOKEN_FILE.test(name) && kimiTokenHeld(join(credentials, name)));
  } catch {
    return false;
  }
}

/** The sign-out probe: a credential folder that cannot be read is `unknown`, so sign-out refuses instead of
 * reporting a removal that never happened. `kimiSignedIn` keeps its boolean contract for turn gating. */
function kimiSignInState(env: Record<string, string | undefined>): DeviceSignInState {
  const credentials = join(kimiDataRoot(env), "credentials");
  let names: string[];
  try {
    names = readdirSync(credentials);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "signed-out" : "unknown";
  }
  return names.some((name) => KIMI_TOKEN_FILE.test(name) && kimiTokenHeld(join(credentials, name))) ? "signed-in" : "signed-out";
}

/** Kimi Code 2.4.1 ships no logout command, so sign-out removes the credential files the login created — the same
 * cleanup the sign-out flow confirms afterwards. */
function kimiRemoveCredentials(env: Record<string, string | undefined>): void {
  const credentials = join(kimiDataRoot(env), "credentials");
  for (const name of readdirSync(credentials)) {
    if (KIMI_TOKEN_FILE.test(name)) unlinkSync(join(credentials, name));
  }
}

/** Never the CLI's own words, which may carry tokens (kimi-code 2.4.1 ends with "Login failed: …" or "Login cancelled: …",
 * and after 900s with "Login failed: Device authorization timed out"). */
function kimiLoginFailure(output: string): string {
  if (/expired|timed out/i.test(output)) return "The Kimi sign-in code expired. Start sign-in again for a new code.";
  if (/denied|login cancelled/i.test(output)) return "Kimi sign-in was declined in the browser. Start sign-in again to try once more.";
  return "Kimi sign-in did not finish. Check the server's connection, then try again.";
}

/** `kimi login`, Kimi Code's device-code login (kimi-code 2.4.1). Kimi has no status or logout command, so the
 * stored credential files are both the sign-in check and what sign-out removes. */
export const KIMI_DEVICE_SIGN_IN: DeviceSignIn = {
  provider: "kimi",
  product: "Kimi",
  account: "Kimi Code",
  homeEnv: "KIMI_CODE_HOME",
  homeDir: ".kimi-code",
  loginArgs: ["login"],
  install: "Install it with Moonshot's installer (https://code.kimi.com), or from Settings when this server has npm, then try again.",
  failure: kimiLoginFailure,
  signedIn: kimiSignedIn,
  signInState: kimiSignInState,
  removeCredentials: kimiRemoveCredentials,
};

/** Env keys Kimi 0.36+ reads to synthesize an in-memory default model. */
const KIMI_MODEL_ENV = [
  "KIMI_MODEL_NAME",
  "KIMI_MODEL_API_KEY",
  "KIMI_MODEL_BASE_URL",
  "KIMI_MODEL_PROVIDER_TYPE",
  "KIMI_MODEL_DISPLAY_NAME",
] as const;

/** Drop leftover shell `KIMI_MODEL_*` so they cannot steal a cloud turn. */
function stripKimiModelEnv(env: Record<string, string | undefined>): void {
  for (const key of KIMI_MODEL_ENV) delete env[key];
}

function readKimiModelCatalog(env: Record<string, string | undefined>): ModelCatalog {
  const fixed = currentEngineCatalog("kimi");
  const dataRoot = kimiDataRoot(env);
  let text = "";
  try {
    text = readFileSync(join(dataRoot, "config.toml"), "utf8");
  } catch {
    return fixed;
  }
  const options = fixed.options.map((o) => ({ ...o }));
  const seen = new Set(options.map((o) => o.id));
  let current: { slug: string; name?: string } | null = null;
  const flush = () => {
    if (!current || !SLUG.test(current.slug) || seen.has(current.slug)) {
      current = null;
      return;
    }
    seen.add(current.slug);
    options.push({ id: current.slug, label: current.name || current.slug, custom: true });
    current = null;
  };
  for (const line of text.split(/\r?\n/)) {
    const stripped = line.trim();
    if ((stripped.startsWith("[model.") || stripped.startsWith("[models.")) && stripped.endsWith("]")) {
      flush();
      let inner = stripped.replace(/^\[models?\./, "").slice(0, -1);
      if (inner.startsWith('"') && inner.endsWith('"')) inner = inner.slice(1, -1);
      current = { slug: inner };
      continue;
    }
    if (stripped.startsWith("[")) {
      flush();
      continue;
    }
    if (!stripped || stripped.startsWith("#") || !stripped.includes("=")) continue;
    const eq = stripped.indexOf("=");
    const key = stripped.slice(0, eq).trim();
    let value = stripped.slice(eq + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    if (current && (key === "name" || key === "label") && value) current.name = value;
  }
  flush();
  return { default: fixed.default, options };
}

const support: AcpSupport = {
  driverKind: "kimiAgent",
  displayName: "Kimi",
  // The CLI's own catalog aliases (~/.kimi-code/config.toml; `kimi provider list` reports the same four).
  get models() { return currentEngineCatalog("kimi"); },
  resolveModels: async (env) => readKimiModelCatalog(env),
  defaultCli: "kimi",
  nativeSource: "kimi.acp",
  loginNote: "Kimi is not signed in to your Kimi Code account — choose Sign in to Kimi in engine setup",

  install: {
    command: {
      darwin: "curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash",
      linux: "curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash",
      win32: "irm https://code.kimi.com/kimi-code/install.ps1 | iex",
    },
    npmPackage: "@moonshot-ai/kimi-code",
    docsUrl: "https://moonshotai.github.io/kimi-code/en/guides/getting-started.html",
    signInCommand: "kimi login",
  },
  deviceSignIn: KIMI_DEVICE_SIGN_IN,

  // -m is a global commander option and must precede `acp` (0.29.1).
  selectModel: { configId: "model" },
  spawnArgs: (_config, turn) => {
    const model = turn.model;
    return [...(model ? ["-m", model] : []), "acp"];
  },

  // A leaked Moonshot/Kimi API key must not flip billing to pay-as-you-go.
  transformEnv: (env) => {
    delete env.MOONSHOT_API_KEY;
    delete env.KIMI_API_KEY;
    stripKimiModelEnv(env);
  },

  // The only authMethod is {id:"login", type:"terminal"}, a device-code flow ACP cannot drive.
  pickAuthMethod: () => null,
  authFailure: "continue",
  isAuthenticated: kimiSignedIn,
  // A refused refresh leaves the turn with no reply: say the sign-in expired. Settings reads the same stored sign-in, which
  // kimi-code marks refused, so it shows Kimi signed out too.
  classifyError: classifyKimiError,
  describeAccountError: describeKimiAccountError,
  accountErrorText: (code) => code === "invalid_credentials" ? kimiSignInExpired().text : undefined,
  // A turn on a local model (KIMI_MODEL_BASE_URL, applyKimiLocalModelEnv) never uses the sign-in.
  signInLost: (env) => !env.KIMI_MODEL_BASE_URL && kimiSignInRefused(env) ? kimiSignInExpired() : null,

  // kimi-code 2.4.1 runs a session in the `default_permission_mode` of ~/.kimi-code/config.toml ("yolo" or "auto" run
  // shell commands without a permission request) while session/new and session/load still report currentModeId
  // "default", so the mode is sent on every session, never only when the reported one differs. Every DMZ level maps to a
  // mode that asks; DMZ answers the requests itself.
  async configureSession({ request, sessionId, config, turn, sessionModes }) {
    const modeId = (sessionModes && selectAdvertisedMode(sessionModes.availableModes, turn.approvalMode, config.fullAuto)) ?? "default";
    try {
      await request("session/set_mode", { sessionId, modeId });
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      // Only a Kimi without session/set_mode (-32601) keeps its own mode. Any other rejection fails the turn before the
      // prompt, so Ask never silently runs in a config.toml yolo/auto mode.
      if (code === -32601) return;
      throw new Error(`Kimi rejected mode "${modeId}" via session/set_mode: ${(error as Error).message}`);
    }
  },

  buildPromptText: (turn) => (turn.system ? `${turn.system}\n\n${turn.text}` : turn.text),
  // The prompt result has no usage; Kimi's own log of this session has the tokens each model call used (kimi-usage.ts).
  promptTokens: (env, sessionId) => watchKimiPromptTokens(kimiDataRoot(env), sessionId),
};

export const KimiAgentDriver = declarableAcpDriver(support, {
  // Kimi takes the model from the environment, and `-m` or a selection in the session would override it.
  support: { spawnArgs: () => ["acp"], selectModel: undefined },
  turnEnv: (env, model, provider) => {
    env.KIMI_MODEL_NAME = model;
    env.KIMI_MODEL_PROVIDER_TYPE = provider.header === "x-api-key" ? "anthropic" : "openai";
    env.KIMI_MODEL_DISPLAY_NAME = model;
  },
});
