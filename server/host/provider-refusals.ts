// Why an AI cannot run, in one place (change 2026-12-14-27): a sign-in the sandbox cannot protect, a declared provider
// without its key, or a key the provider answers 401 to. Each change of state is told once, kept across restarts.
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import { z } from "zod";

import { writeFileAtomic } from "../atomic.ts";
import { CREDENTIAL_DECLARATIONS, declaredProvider, serverModeRefusalOf } from "../credential-declaration.ts";
import type { ProviderDeclaration } from "../../shared/provider-credential.ts";

export type ProviderRefusalReason = "login" | "login-file" | "unprotected-key" | "undeclared" | "no-key" | "key-refused";

export interface ProviderRefusal {
  reason: ProviderRefusalReason;
  /** False only for a key that was just answered 401: the next turn still tries it. */
  blocks: boolean;
  /** For "login-file": the file to remove or rename, as `~/...`. */
  path?: string;
}

/** Turns in a row answered 401, with no success between them, after which the AI is no longer tried: one may be a
 * flicker and two a retry, a third says the provider refuses this key. Saving or removing the key starts again. */
export const KEY_REFUSALS_TO_STOP = 3;

/** The broker's word reaches the one place above through the drivers, which build the grants. In-process only. */
let listener: ((instanceId: string, status: number, threadId: string) => void) | undefined;
export const onProviderAnswer = (next: typeof listener): void => { listener = next; };
export const providerAnswered = (instanceId: string) => (status: number, threadId: string): void => listener?.(instanceId, status, threadId);

export interface ProviderRefusalsDeps {
  file: string;
  instances(): Readonly<Record<string, { driver: string; config?: unknown; environment?: Record<string, string> }>>;
  /** Whether bots run inside the sandbox, where a sign-in cannot be protected. */
  boxed(): boolean;
  loginFilePresent(driver: string): boolean;
  /** Where that file is, to say it; without it the refusal reads as any sign-in's. */
  loginFile?(driver: string): string | undefined;
  /** Whether the server holds this instance's subscription credential itself (credential-declaration.ts). */
  serverSubscription?(instance: { driver: string; instanceId: string; config?: unknown; environment?: Record<string, string> }): boolean;
  keyState(instanceId: string, declaration: ProviderDeclaration): "missing" | "configured" | "refused" | "expired";
  tell(instanceId: string, reason: ProviderRefusalReason): void;
}

const fileSchema = z.object({ strikes: z.record(z.string(), z.number()), told: z.record(z.string(), z.string()) });
const SERVER_MODE = { "subscription-login": "login", "unbrokered-key": "unprotected-key", undeclared: "undeclared" } as const;

export function createProviderRefusals(deps: ProviderRefusalsDeps) {
  let state: z.infer<typeof fileSchema> = { strikes: {}, told: {} };
  try {
    state = fileSchema.parse(JSON.parse(readFileSync(deps.file, "utf8")));
  } catch {
    // none yet, or unreadable: nothing was refused
  }
  /** The conversations whose turn under way already counted, so an engine's own retries count once. */
  const counted = new Map<string, Set<string>>();
  const save = () => {
    mkdirSync(dirname(deps.file), { recursive: true, mode: 0o700 });
    writeFileAtomic(deps.file, JSON.stringify(state), { mode: 0o600 });
  };
  const of = (instanceId: string): ProviderRefusal | null => {
    const all = deps.instances();
    const instance = Object.hasOwn(all, instanceId) ? all[instanceId] : undefined;
    if (!instance) return null;
    if (deps.boxed()) {
      const subject = { ...instance, instanceId, environment: instance.environment ?? {} };
      const context = { loginFilePresent: deps.loginFilePresent, ...(deps.serverSubscription ? { serverSubscription: deps.serverSubscription } : {}) };
      const refusal = serverModeRefusalOf(subject, context);
      // The declaration calls a Claude with only ANTHROPIC_API_KEY a sign-in, for it would use one it found: with none
      // to find, the key is what it runs on, through the broker.
      const onKey = refusal === "subscription-login" && !deps.loginFilePresent(instance.driver)
        && (CREDENTIAL_DECLARATIONS[instance.driver]?.brokered ?? []).some((name) => Boolean(instance.environment?.[name]));
      if (refusal && !onKey) {
        // The file is named where taking it away is what lets the AI run: a Claude takes a token once it is gone.
        const path = refusal === "subscription-login"
          && (instance.driver === "claudeAgent" || serverModeRefusalOf(subject, { ...context, loginFilePresent: () => false }) === null)
          ? deps.loginFile?.(instance.driver) : undefined;
        return path ? { reason: "login-file", blocks: true, path } : { reason: SERVER_MODE[refusal], blocks: true };
      }
    }
    const declaration = declaredProvider(instance)?.declaration;
    // A subscription the server holds is a credential it can see refused, as a declared provider's key is.
    if (!declaration && !deps.serverSubscription?.({ ...instance, instanceId, environment: instance.environment ?? {} })) return null;
    if (declaration && deps.keyState(instanceId, declaration) === "missing") return { reason: "no-key", blocks: true };
    const strikes = state.strikes[instanceId] ?? 0;
    return strikes ? { reason: "key-refused", blocks: strikes >= KEY_REFUSALS_TO_STOP } : null;
  };
  /** Tells the state the AI is in now, when it is not the one last told. */
  const report = (instanceId: string): void => {
    const reason = of(instanceId)?.reason;
    if (state.told[instanceId] === reason) return;
    if (reason) state.told[instanceId] = reason;
    else delete state.told[instanceId];
    save();
    if (reason) deps.tell(instanceId, reason);
  };
  const forget = (instanceId: string) => {
    counted.delete(instanceId);
    if (!(instanceId in state.strikes)) return;
    delete state.strikes[instanceId];
    save();
  };
  const drop = (instanceId: string) => {
    forget(instanceId);
    delete state.told[instanceId];
    save();
  };
  return {
    of,
    report,
    /** The broker's word for one request of a declared provider: only the status, never what came with it. */
    answered(instanceId: string, status: number, threadId: string): void {
      if (status >= 200 && status < 300) {
        forget(instanceId);
        report(instanceId);
        return;
      }
      if (status !== 401) return;
      const seen = counted.get(instanceId) ?? new Set<string>();
      if (seen.has(threadId)) return;
      counted.set(instanceId, seen.add(threadId));
      state.strikes[instanceId] = (state.strikes[instanceId] ?? 0) + 1;
      save();
      report(instanceId);
    },
    /** A turn starts in this conversation: its next 401 counts again. */
    turnStarted(threadId: string): void {
      for (const seen of counted.values()) seen.delete(threadId);
    },
    /** A destination declared with no key lost, or the instance removed: nothing to tell, and the count starts again. */
    declared: (instanceId: string) => drop(instanceId),
    forgotten: (instanceId: string) => drop(instanceId),
    /** Someone saved or removed the key. */
    credentialChanged(instanceId: string): void {
      forget(instanceId);
      report(instanceId);
    },
  };
}

export type ProviderRefusals = ReturnType<typeof createProviderRefusals>;
