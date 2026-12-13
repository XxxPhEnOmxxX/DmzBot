// Which permission each field of a settings change takes (ADR 0010; spec 2026-12-13-autorizacao). Exhaustive by the type:
// a field added to the settings schema does not compile until it has an owner here. Server mode only; the local mode's
// admin scope stands for all of them.
import type { Permission } from "../shared/identity/permissions.ts";
import type { ConfigPatch } from "./config.ts";
import { botFieldsNeedTrust } from "./identity/trust-fields.ts";

const PROVIDERS = "providers.manage" as const, CONNECTORS = "connectors.manage" as const, USAGE = "usage.manage" as const, SERVER = "server.manage" as const;

/** The four administrative areas of the settings: holding all of them is seeing what the admin sees. Lives here, not in
 * index.ts, so a config frame broadcast while the server starts can read it. */
export const CONFIG_AREAS: readonly Permission[] = [PROVIDERS, CONNECTORS, USAGE, SERVER];

export const CONFIG_PERMISSIONS: Record<keyof ConfigPatch, Permission> = {
  // Provider keys, addresses and the defaults that follow from them.
  anthropic: PROVIDERS, openai: PROVIDERS, openrouter: PROVIDERS, openaiCompat: PROVIDERS, xai: PROVIDERS, mistral: PROVIDERS,
  minimax: PROVIDERS, cerebras: PROVIDERS, groq: PROVIDERS, greenference: PROVIDERS, modelgo: PROVIDERS, meta: PROVIDERS,
  deepseek: PROVIDERS, opencodeGo: PROVIDERS, defaultModelSelection: PROVIDERS, automaticRecovery: PROVIDERS, cacheKeepWarm: PROVIDERS,
  tts: PROVIDERS, decider: PROVIDERS, live: PROVIDERS, imageGen: PROVIDERS, videoGen: PROVIDERS, threadTitles: PROVIDERS,
  // Connected apps and servers.
  composio: CONNECTORS, mcp: CONNECTORS, postiz: CONNECTORS,
  // Spending.
  budgets: USAGE, usageCaps: USAGE, billing: USAGE,
  // Everything else.
  signIn: SERVER, newBotDefaults: SERVER, newBots: SERVER, treg: SERVER, everyBotRules: SERVER, profile: SERVER, language: SERVER,
  computerName: SERVER, rooms: SERVER, context: SERVER, memory: SERVER, threads: SERVER, burst: SERVER, decisions: SERVER,
  loopGuard: SERVER, safetyFloor: SERVER, privacy: SERVER, teammateSkills: SERVER, maxTurnToolCalls: SERVER, vpsIdle: SERVER,
  localVm: SERVER, features: SERVER, onboarding: SERVER, browserEngine: SERVER, browserProfiles: SERVER, vps: SERVER,
  vpsServers: SERVER, box: SERVER,
};

/** The permissions a settings change takes: one per area it touches, and `bots.trust` when the New bot defaults it saves
 * carry a field that decides how far a bot reaches. A field not listed above is the server's (`server.manage`). */
export function configPatchPermissions(patch: Partial<ConfigPatch>): Permission[] {
  const needed = new Set<Permission>();
  for (const key of Object.keys(patch) as Array<keyof ConfigPatch>) {
    if (patch[key] === undefined) continue;
    needed.add(CONFIG_PERMISSIONS[key] ?? SERVER);
  }
  const profile = (patch.newBotDefaults as { profile?: Record<string, unknown> } | undefined)?.profile;
  if (profile && botFieldsNeedTrust(profile)) needed.add("bots.trust");
  return [...needed];
}
