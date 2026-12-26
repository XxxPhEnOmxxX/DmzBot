// Qwen Code (`qwen --acp`), custom-only: live local hosts are written into ~/.qwen/settings.json modelProviders.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

import type { ModelCatalog } from "../../contracts.ts";
import { qualifiedModelLabel } from "../../contracts.ts";
import { harnessHome } from "../../env-path.ts";
import { parseQwenLogLine } from "./quiet-status.ts";
import type { AcpSupport } from "./core.ts";
import { declarableAcpDriver, type DeclaredProvider } from "./declared.ts";

const EMPTY: ModelCatalog = { default: "", options: [] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

type QwenRoute = { id: string; model: string; label: string; provider: string; protocol: string; baseUrl?: string; envKey?: string };
const PROTOCOLS = new Set(["openai", "anthropic", "gemini", "vertex-ai"]);

function readQwenRoutes(env: Record<string, string | undefined>): QwenRoute[] {
  let settings: unknown;
  try {
    settings = JSON.parse(readFileSync(join(harnessHome("qwen", env), "settings.json"), "utf8")) as unknown;
  } catch {
    return [];
  }
  if (!isRecord(settings) || !isRecord(settings.modelProviders)) return [];

  const routes: QwenRoute[] = [];
  const seen = new Set<string>();
  const mappings = isRecord(settings.providerProtocol) ? settings.providerProtocol : {};
  for (const [provider, rows] of Object.entries(settings.modelProviders)) {
    const protocol = Object.hasOwn(mappings, provider) ? mappings[provider] : provider;
    if (typeof protocol !== "string" || !PROTOCOLS.has(protocol) || !Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!isRecord(row) || typeof row.id !== "string") continue;
      const model = row.id;
      if (!model.trim()) continue;
      if (row.baseUrl !== undefined && typeof row.baseUrl !== "string") continue;
      const baseUrl = typeof row.baseUrl === "string" && row.baseUrl ? row.baseUrl : undefined;
      if (baseUrl) {
        try { new URL(baseUrl); }
        catch { throw new Error("A Qwen model has an invalid endpoint. Fix its baseUrl in Qwen settings and refresh models."); }
      }
      const identity = JSON.stringify([protocol, model, baseUrl ?? null]);
      if (seen.has(identity)) continue;
      seen.add(identity);
      if (row.imageOnly === true || row.voiceOnly === true || row.fastOnly === true) continue;
      routes.push({ id: `${model}(${protocol})`, model, provider, protocol, baseUrl,
        label: typeof row.name === "string" && row.name ? row.name : model,
        envKey: typeof row.envKey === "string" ? row.envKey : undefined });
    }
  }
  // Qwen's ACP route identity, from QwenLM/qwen-code acpModelUtils.ts
  // (Copyright 2025 Qwen Team, Apache-2.0). Never publish endpoints or env keys.
  const counts = new Map<string, number>();
  for (const route of routes) counts.set(route.id, (counts.get(route.id) ?? 0) + 1);
  for (const route of routes) {
    if (counts.get(route.id) === 1) continue;
    const endpoint = route.baseUrl ?? (route.protocol === "openai" ? "https://api.openai.com/v1" : "");
    let publicEndpoint: string | null = null;
    if (endpoint) {
      try {
        const url = new URL(endpoint);
        url.username = ""; url.password = ""; url.search = ""; url.hash = "";
        publicEndpoint = url.href;
      } catch { throw new Error("A Qwen model has an invalid endpoint. Fix its baseUrl in Qwen settings and refresh models."); }
    }
    const identity = [route.id, route.label, route.envKey ?? null, route.baseUrl === undefined, publicEndpoint];
    route.id = `qwen-route:v1:${createHash("sha256").update(JSON.stringify(identity)).digest("base64url").slice(0, 16)}`;
  }
  if (new Set(routes.map((route) => route.id)).size !== routes.length) {
    throw new Error("Qwen has indistinguishable model routes. Give them distinct names, envKey values, or public endpoints in Qwen settings.");
  }
  return routes;
}

/** Public metadata only. Use Qwen's provider-qualified ACP selectors, not raw model IDs. */
export function readQwenModelCatalog(env: Record<string, string | undefined> = process.env): ModelCatalog {
  const options = readQwenRoutes(env).map(({ id, model, label, provider }) => ({
    id,
    label: qualifiedModelLabel(model, label, {
      redundantWhen: (id, name) => name.toLocaleLowerCase().endsWith(id.toLocaleLowerCase()),
    }),
    custom: true as const, provider,
  }));
  return { default: options[0]?.id ?? "", options };
}

async function resolveModels(env: Record<string, string | undefined>): Promise<ModelCatalog> {
  return readQwenModelCatalog(env);
}

export function resolveQwenTurnModel(model: string | undefined, env: Record<string, string | undefined>): string | undefined {
  if (!model) return model;
  const routes = readQwenRoutes(env);
  if (routes.some((route) => route.id === model)) return model;
  const matches = routes.filter((route) => route.model === model);
  if (matches.length > 1) throw new Error("This Qwen model has multiple providers. Refresh models and select the intended provider again.");
  if (!matches.length) throw new Error("This Qwen model is no longer configured. Refresh models and select it again.");
  return matches[0].id;
}

/** Where Qwen Code 0.24 writes a session's debug log: `<runtime dir>/debug/<session id>.txt`,
 * the runtime dir being QWEN_RUNTIME_DIR, else QWEN_HOME, else ~/.qwen. */
export function qwenDebugLogPath(env: Record<string, string | undefined>, sessionId: string): string | null {
  const off = ["", "0", "false", "off", "no"].includes((env.QWEN_DEBUG_LOG_FILE ?? "").trim().toLowerCase());
  if (off || !/^[\w-]{1,128}$/.test(sessionId)) return null;
  const base = env.QWEN_RUNTIME_DIR || env.QWEN_HOME || harnessHome("qwen", env);
  return join(base, "debug", `${sessionId}.txt`);
}

/** Qwen Code's approval ladder (qwen --help, 0.24): `--approval-mode default` asks, `auto-edit` approves
 * edits, `auto` runs Qwen's LLM classifier, `--yolo` approves everything. Ask sends `default` explicitly:
 * Qwen Code 0.24+ with no flag and no `tools.approvalMode` setting starts in `auto`, where actions its
 * classifier allows never raise a request. */
export function qwenApprovalArgs(fullAuto: boolean, approvalMode: string | undefined): string[] {
  if (fullAuto) return ["--yolo"];
  if (approvalMode === "auto") return ["--approval-mode", "auto"];
  if (approvalMode === "edits") return ["--approval-mode", "auto-edit"];
  return ["--approval-mode", "default"];
}

const support: AcpSupport = {
  driverKind: "qwenAgent",
  displayName: "Qwen",
  access: "custom",
  models: EMPTY,
  resolveModels,
  resolveTurnModel: resolveQwenTurnModel,
  defaultCli: "qwen",
  nativeSource: "qwen.acp",
  loginNote: "Qwen Code CLI is not installed",
  install: {
    command: {
      darwin: "curl -fsSL https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.sh | bash",
      linux: "curl -fsSL https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.sh | bash",
      win32: "irm https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.ps1 | iex",
    },
    docsUrl: "https://qwenlm.github.io/qwen-code-docs/en/users/overview/",
  },
  // A raw -m changes the model only within the saved provider; ACP switches and confirms the whole route.
  spawnArgs: (config, turn) => ["--acp", ...qwenApprovalArgs(config.fullAuto, turn.approvalMode)],
  // Qwen's live session/load returns its cached MCP clients, ignoring fresh credentials.
  restartOnMcpChange: true,
  selectModel: { configId: "model" },
  pickAuthMethod: () => null,
  authFailure: "continue",
  isAuthenticated: () => true,
  buildPromptText: (turn) => (turn.system ? `${turn.system}\n\n${turn.text}` : turn.text),
  // Qwen says nothing over ACP while it retries or compresses, but its debug log does.
  transformEnv: (env) => {
    if (env.QWEN_DEBUG_LOG_FILE === undefined) env.QWEN_DEBUG_LOG_FILE = "1";
  },
  statusLog: { path: qwenDebugLogPath, parse: parseQwenLogLine },
};

/** A declared provider's rows in Qwen's settings, the broker's address and the key's variable, never a key; returns
 * Qwen's own selector for `model`. */
function writeQwenDeclared(model: string, env: Record<string, string | undefined>, provider: DeclaredProvider): string {
  const dir = harnessHome("qwen", env);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "settings.json");
  let settings: Record<string, unknown> = {};
  try {
    const read: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (isRecord(read)) settings = read;
  } catch {}
  const providers = isRecord(settings.modelProviders) ? { ...settings.modelProviders } : {};
  const others = (Array.isArray(providers.openai) ? providers.openai : []).filter((row) => !isRecord(row) || row.baseUrl !== provider.url);
  providers.openai = [...others, ...provider.models.map((id) => ({ id, name: id, baseUrl: provider.url, envKey: provider.keyEnv }))];
  writeFileSync(path, `${JSON.stringify({ ...settings, modelProviders: providers }, null, 2)}\n`, { mode: 0o600 });
  const route = readQwenRoutes(env).find((row) => row.protocol === "openai" && row.model === model && row.baseUrl === provider.url);
  if (!route) throw new Error("Qwen could not configure the declared provider. Check Qwen's settings file.");
  return route.id;
}

export const QwenAgentDriver = declarableAcpDriver(support, { turnModel: writeQwenDeclared });
