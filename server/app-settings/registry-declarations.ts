// A declared provider set by asking: the `engines` setting's `declare` kind (ADR 0024, change 2026-12-14-27). It saves
// through the route Settings uses, so the same checks apply (an internal address included).
// Security invariants: no field takes a key, the key is never read back, and Undo restores an address, never a key.
import { z } from "zod";

import type { ProviderCredentialStatus, ProviderDeclaration } from "../../shared/provider-credential.ts";
import { declarationProblem, declaredProvider, usableDeclaration } from "../credential-declaration.ts";
import type { InstanceConfigMap } from "../contracts.ts";
import { userError } from "../user-errors.ts";
import { placePath } from "./places.ts";

/** A variable's name in upper snake case, with the ending that says what it holds: a pasted key matches neither. */
const keyName = z.string().regex(/^[A-Z][A-Z0-9]{0,30}(_[A-Z0-9]{1,30}){0,6}_(KEY|TOKEN)$/, "a variable name ending in _KEY or _TOKEN, never a key");
const addressName = z.string().regex(/^[A-Z][A-Z0-9]{0,30}(_[A-Z0-9]{1,30}){0,6}_(URL|BASE)$/, "a variable name ending in _URL or _BASE");
const KEY_LOOKING = /^(sk|pk|rk|ghp|gho|xai|gsk|AIza)[-_A-Za-z0-9]{8,}/;

export const declareChange = z.object({
  kind: z.literal("declare"), instanceId: z.string().regex(/^[\w.-]{1,120}$/),
  baseUrl: z.string().trim().min(1).max(2000).refine((text) => !/[?#@]/.test(text), "an address with no user, query or fragment: a key never goes in it"),
  keyEnv: keyName.optional(), baseUrlEnv: addressName.optional(),
  header: z.enum(["authorization", "x-api-key", "api-key", "x-goog-api-key"]).optional(),
  models: z.array(z.string().trim().min(1).max(200).refine((id) => !KEY_LOOKING.test(id), "model ids, never a key")).max(64).optional(),
  internal: z.boolean().optional(),
}).strict();
export type DeclareChange = z.infer<typeof declareChange>;
/** What Undo writes back: the declaration as it was, or none. */
export type DeclarationKeep = { kind: "declaration"; instanceId: string; declaration: ProviderDeclaration | null };

/** The names each engine reads, so the person does not have to know them; a custom agent has none of its own. */
const PRESETS: Readonly<Record<string, Partial<ProviderDeclaration>>> = {
  codex: { keyEnv: "DMZBOT_CODEX_API_KEY" },
  qwenAgent: { keyEnv: "DMZBOT_QWEN_API_KEY" },
  hermesAgent: { keyEnv: "DMZBOT_HERMES_API_KEY" },
  kimiAgent: { keyEnv: "KIMI_MODEL_API_KEY", baseUrlEnv: "KIMI_MODEL_BASE_URL" },
};

export const DECLARE_ALLOWED = '{"kind":"declare","instanceId","baseUrl","models"?,"keyEnv"?,"header"?,"baseUrlEnv"?,"internal"?} points an AI that takes a provider (Codex, Qwen, Hermes, Kimi, a custom agent) at one; a custom agent needs keyEnv and baseUrlEnv. Never a key: the person pastes it in Settings';

export interface DeclarationDeps {
  state(instanceId: string, declaration: ProviderDeclaration): ProviderCredentialStatus["state"];
  /** PUT or DELETE /api/instances/<id>/declaration, as Settings does; a refusal comes back as its text. */
  save(instanceId: string, declaration: ProviderDeclaration | null): Promise<string | null>;
}

const keyPlace = (name: string) => `${placePath("providers")} → ${name} → credential`;
const bare = (address: string) => { try { const url = new URL(address); return `${url.origin}${url.pathname}`; } catch { return "an address"; } };
/** Where the key goes: what a saved key is bound to. */
const destination = (one: ProviderDeclaration) => JSON.stringify([one.keyEnv, one.header, one.baseUrl, one.internal === true]);

export function declarationActions(instances: () => InstanceConfigMap, deps: DeclarationDeps) {
  const current = (instanceId: string) => declaredProvider(instances()[instanceId]);
  const merged = (change: DeclareChange): ProviderDeclaration => {
    const { kind: _kind, instanceId, ...asked } = change;
    return { header: "authorization", ...PRESETS[instances()[instanceId]!.driver], ...current(instanceId)?.declaration, ...asked } as ProviderDeclaration;
  };
  return {
    current: (change: DeclareChange): DeclarationKeep => ({ kind: "declaration", instanceId: change.instanceId, declaration: current(change.instanceId)?.declaration ?? null }),
    /** One AI's line in `get engines`; empty for one that takes no provider. */
    line(instanceId: string, name: string): string {
      const declared = current(instanceId);
      if (!declared) return "";
      const { declaration } = declared;
      if (!declaration) return " (takes a declared provider, none yet)";
      const state = deps.state(instanceId, declaration);
      const key = state === "configured" ? "key saved" : `key ${state}: the person pastes it in ${keyPlace(name)}`;
      return ` (provider ${bare(declaration.baseUrl)}${declaration.internal ? ", internal" : ""}; ${key})`;
    },
    describe(change: DeclareChange, name: string): { change: string } | { refusal: string } {
      const declared = current(change.instanceId);
      if (!declared) return { refusal: "That AI does not take a declared provider. get engines says which ones do." };
      const next = merged(change), driver = instances()[change.instanceId]!.driver;
      const problem = declarationProblem(driver, next);
      if (problem) return { refusal: userError(problem).error };
      if (!usableDeclaration(driver, next)) return { refusal: "This provider is incomplete for that engine: it needs an http(s) address, the variable names it reads (a custom agent: keyEnv and baseUrlEnv) and, for Codex, Qwen, Hermes and Kimi, the models." };
      const before = declared.declaration;
      const erased = before && destination(before) !== destination(next) && deps.state(change.instanceId, before) === "configured";
      return { change: `Point "${name}" at ${bare(next.baseUrl)}${next.internal ? " (internal)" : ""}. ${erased ? "The saved key is erased, since it was for another destination: paste" : "Paste"} its key in ${keyPlace(name)}.` };
    },
    write(change: DeclareChange | DeclarationKeep): Promise<string | null> {
      return deps.save(change.instanceId, change.kind === "declaration" ? change.declaration : merged(change));
    },
  };
}
