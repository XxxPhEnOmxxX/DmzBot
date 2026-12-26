// What of a spawn's environment the broker takes over: each provider key becomes a per-process token, and the provider's
// base URL points at the broker, which adds the real key for the provider's fixed upstream. Pure, so tests can check the
// rewrite line by line; the box runtime mints the token and applies the result.
import { createHash } from "node:crypto";

import type { ProviderDeclaration } from "../credential-declaration.ts";
import type { BrokerGrant } from "./broker.ts";
import { brokerUrl } from "./broker.ts";
import { GITHUB_GRANT } from "../github/git-access.ts";

export interface BrokeredProvider {
  /** The grant name in the broker URL. */
  name: string;
  /** The key's environment name, replaced by the token. */
  keyEnv: string;
  /** The base URL's environment name, pointed at the broker. */
  baseUrlEnv: string;
  /** Where the real key goes. */
  header: "x-api-key" | "authorization" | "x-goog-api-key";
  /** The upstream when the environment names none. */
  defaultUpstream: string;
}

/** The providers whose CLIs take a base URL from the environment. A key with no such knob stays as it is, and the report
 * names it (`unbrokered`), so the gap is visible rather than silent. */
export const BROKERED_PROVIDERS: readonly BrokeredProvider[] = [
  { name: "anthropic", keyEnv: "ANTHROPIC_API_KEY", baseUrlEnv: "ANTHROPIC_BASE_URL", header: "x-api-key", defaultUpstream: "https://api.anthropic.com" },
  { name: "anthropic-token", keyEnv: "ANTHROPIC_AUTH_TOKEN", baseUrlEnv: "ANTHROPIC_BASE_URL", header: "authorization", defaultUpstream: "https://api.anthropic.com" },
  { name: "openai", keyEnv: "OPENAI_API_KEY", baseUrlEnv: "OPENAI_BASE_URL", header: "authorization", defaultUpstream: "https://api.openai.com/v1" },
  { name: "gemini", keyEnv: "GEMINI_API_KEY", baseUrlEnv: "GOOGLE_GEMINI_BASE_URL", header: "x-goog-api-key", defaultUpstream: "https://generativelanguage.googleapis.com" },
  { name: "google", keyEnv: "GOOGLE_API_KEY", baseUrlEnv: "GOOGLE_GEMINI_BASE_URL", header: "x-goog-api-key", defaultUpstream: "https://generativelanguage.googleapis.com" },
];

/** Keys the box would otherwise carry raw: named in the report when present. */
export const UNBROKERED_KEY_ENV: readonly string[] = [
  "XAI_API_KEY", "MISTRAL_API_KEY", "CEREBRAS_API_KEY", "GROQ_API_KEY", "GREENFERENCE_API_KEY", "MODELGO_API_KEY", "META_API_KEY", "MINIMAX_API_KEY", "KIMI_API_KEY", "MOONSHOT_API_KEY",
  "CURSOR_API_KEY", "CURSOR_AUTH_TOKEN", "FACTORY_API_KEY", "CLINE_API_KEY", "OPENCODE_API_KEY", "OPENROUTER_API_KEY",
  "QODER_PERSONAL_ACCESS_TOKEN", "DEEPSEEK_API_KEY", "COMMAND_CODE_API_KEY", "KIRO_API_KEY", "WINDSURF_API_KEY", "COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN",
  "DMZBOT_CODEX_API_KEY", "DMZBOT_COMPANY_API_KEY", "DMZBOT_CHATGPT_TOKEN",
];

export interface BrokerRewrite {
  /** The environment with tokens in place of keys and base URLs pointed at the broker. */
  env: Record<string, string>;
  /** What the token may reach, by grant name. Empty when nothing was rewritten. */
  grants: Record<string, BrokerGrant>;
  /** Keys left raw because their CLI has no base-URL setting. */
  unbrokered: string[];
}

/** A key's value that already is a broker token (a re-wrap, a self-check) is left alone. */
const isToken = (value: string) => value.startsWith("dmz_t0_");

/** Looks like an address the broker can forward to: http(s), no credentials in it. */
export function usableUpstream(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  try {
    const url = new URL(value);
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password) return value.replace(/\/+$/, "");
  } catch {}
  return fallback;
}

/**
 * The rewrite for one spawn: `token` is the per-process token the caller minted (the grants here are what it gets), and
 * `port` the broker's port inside the box. Nothing changes for an environment that holds no brokered key.
 */
export function brokerRewrite(env: Record<string, string>, token: string, port: number): BrokerRewrite {
  const out = { ...env };
  const grants: Record<string, BrokerGrant> = {};
  // Keys that share a base URL (ANTHROPIC_API_KEY + ANTHROPIC_AUTH_TOKEN, GEMINI_ + GOOGLE_API_KEY) share its grant: the
  // later one adds its header there (an endpoint may answer only one of them) and is replaced too, never left raw.
  const routed: Record<string, string> = {};
  for (const provider of BROKERED_PROVIDERS) {
    // Trimmed: a pasted key's trailing newline cannot go in a header (the broker would refuse it), and is no part of the key.
    const key = out[provider.keyEnv]?.trim();
    if (!key || isToken(key)) continue;
    const shared = routed[provider.baseUrlEnv];
    if (shared) {
      grants[shared]!.headers[provider.header] ??= provider.header === "authorization" ? `Bearer ${key}` : key;
      out[provider.keyEnv] = token;
      continue;
    }
    const upstream = usableUpstream(out[provider.baseUrlEnv], provider.defaultUpstream);
    // A base URL that already points at this broker (a re-wrap) keeps its grant's upstream unknown: refuse by leaving the key.
    if (/^http:\/\/127\.0\.0\.1:\d+\/b\//.test(upstream)) continue;
    const value = provider.header === "authorization" ? `Bearer ${key}` : key;
    grants[provider.name] = { upstream, headers: { [provider.header]: value } };
    out[provider.keyEnv] = token;
    out[provider.baseUrlEnv] = brokerUrl(port, token, provider.name);
    routed[provider.baseUrlEnv] = provider.name;
  }
  const unbrokered = UNBROKERED_KEY_ENV.filter((name) => out[name] && !isToken(out[name]!));
  return { env: out, grants, unbrokered };
}

/** A declared provider one spawn uses (ADR 0024): its declaration, the grant's name and where its key is asked. */
export interface DeclaredCredential extends ProviderDeclaration {
  /** The grant in the broker URL. An engine that reads its address from a file writes brokerHeaderUrl(port, name). */
  name: string;
  /** The key saved for `sentTo`, the destination the grant sends to (provider-credential-store.ts `current`). */
  current(sentTo: ProviderDeclaration): Promise<string | null>;
  /** The provider's status for one request (broker.ts `answered`). */
  answered?(status: number, threadId: string): void;
}

/** A declared provider's grant name, in the broker's address and in an engine's settings: one per instance, since
 * instances of one engine may share a settings file. */
export const declaredGrantName = (instanceId: string) => `declared-${createHash("sha256").update(instanceId).digest("hex").slice(0, 8)}`;

const internalTarget = (url: URL) => ({ host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port) || (url.protocol === "https:" ? 443 : 80) });

/**
 * The rewrite for a spawn's declared providers: the token under each key's name and, where the engine reads its address
 * from the environment, the broker under the address's name. The key itself is never here: the broker asks for it.
 */
export function declaredRewrite(env: Record<string, string>, declared: readonly DeclaredCredential[], token: string, port: number): { env: Record<string, string>; grants: Record<string, BrokerGrant> } {
  const out = { ...env };
  const grants: Record<string, BrokerGrant> = {};
  const taken = new Set([...BROKERED_PROVIDERS.map((provider) => provider.name), GITHUB_GRANT]);
  for (const one of declared) {
    if (taken.has(one.name)) throw new Error(`The broker already has a grant named ${one.name.slice(0, 40)}.`);
    taken.add(one.name);
    const upstream = usableUpstream(one.baseUrl, "");
    if (!upstream) throw new Error(`The address declared for ${one.keyEnv} is not one the broker can use.`);
    const { name: _name, current, answered, ...sentTo } = one;
    grants[one.name] = { upstream, headers: {}, header: one.header.toLowerCase(), current: () => current(sentTo), ...(answered ? { answered } : {}), ...(one.internal ? { internal: internalTarget(new URL(upstream)) } : {}) };
    out[one.keyEnv] = token;
    if (one.baseUrlEnv) out[one.baseUrlEnv] = brokerUrl(port, token, one.name);
  }
  return { env: out, grants };
}
