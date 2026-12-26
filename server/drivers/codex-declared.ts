// A Codex with an address of its own (ADR 0024 §1): the direct endpoint, the organization's models and a declared
// provider. In the bots' sandbox the process gets the broker's address and, in the key's variable, the broker's token;
// the broker asks for the key at each request. Without a sandbox the first two run as they always did, on their own
// address with the key in that variable (until change 2026-12-14-27 F12 removes it), and a declared provider does not run.

import { declaredGrantName, type DeclaredCredential } from "../bot-box/broker-env.ts";
import { brokerHeaderUrl } from "../bot-box/broker.ts";
import { BOX_BROKER_PORT, botBox } from "../bot-box/box.ts";
import { SandboxNeededError } from "../bot-box/brokered-spawn.ts";
import { DATA_DIR } from "../config.ts";
import { usableDeclaration } from "../credential-declaration.ts";
import { providerAnswered } from "../host/provider-refusals.ts";
import { createProviderCredentialStore } from "../provider-credential-store.ts";
import type { ProviderDeclaration } from "../../shared/provider-credential.ts";
import { assertProviderReleased } from "./declared-release.ts";
import { endpointCodexArgs, managedCodexArgs, type CodexEndpointConfig } from "./codex-endpoint-config.ts";
import { engineAccountDir } from "../engine-accounts.ts";

interface RoutedConfig { endpoint?: CodexEndpointConfig; managed?: CodexEndpointConfig; declaration?: ProviderDeclaration }

/** The decoded config of an instance declared with its provider: an endpoint like any other, its key in the vault. An
 * unusable declaration refuses the instance rather than leaving it to run on Codex's own sign-in. */
export function declaredCodexConfig(value: unknown): { declaration: ProviderDeclaration; endpoint: CodexEndpointConfig } {
  const declaration = usableDeclaration("codex", value);
  if (!declaration) throw new Error("config.declaration is incomplete: it needs the key's variable, the authorization header, the address and its models.");
  return { declaration, endpoint: { url: declaration.baseUrl.replace(/\/+$/, ""), models: declaration.models! } };
}

/** A declared instance keeps its sessions in a folder of its own, as an added endpoint does. */
export function codexEnvironment(instanceId: string, config: RoutedConfig, environment: Record<string, string>): Record<string, string> {
  return config.declaration ? { CODEX_HOME: engineAccountDir(DATA_DIR, instanceId), ...environment } : environment;
}

/** What one spawn is told: Codex's settings for the address, and the provider the box's broker is to serve. */
export interface CodexLaunchRoute { args: string[]; declared?: DeclaredCredential[] }

export interface CodexRouteOfItsOwn {
  keyEnv: string;
  hasKey(): boolean;
  /** Takes the key out of the environment of a process that reaches the provider through the broker. */
  clearKey(env: Record<string, string | undefined>): void;
  launch(): CodexLaunchRoute;
  /** Refuses before a turn starts what could only be refused at its spawn, which a turn does not wait for. */
  assertRunnable(): void;
}

/** Null for a Codex on a sign-in: nothing about it changes. */
export function codexRouteOf(instanceId: string, config: RoutedConfig, environment: Record<string, string>): CodexRouteOfItsOwn | null {
  const { endpoint, managed, declaration } = config;
  const routed = endpoint ?? managed;
  if (!routed) return null;
  const keyEnv = declaration?.keyEnv ?? (endpoint ? "DMZBOT_CODEX_API_KEY" : "DMZBOT_COMPANY_API_KEY");
  const store = createProviderCredentialStore(DATA_DIR);
  const sealed = declaration !== undefined;
  const brokered = () => sealed || botBox.enabled();
  const name = declaredGrantName(instanceId);
  const credential: DeclaredCredential = declaration
    ? { ...declaration, name, current: (sentTo) => store.current(instanceId, sentTo), answered: providerAnswered(instanceId) }
    // The key stays where the server already keeps it: in the instance's own environment.
    : { keyEnv, header: "authorization", baseUrl: routed.url, name, current: async () => environment[keyEnv] || null };
  const args = (url: string) => (managed ? managedCodexArgs({ ...managed, url }) : endpointCodexArgs({ ...routed, url }, keyEnv));
  return {
    keyEnv,
    hasKey: () => (declaration ? store.state(instanceId, declaration) === "configured" : Boolean(environment[keyEnv])),
    clearKey: (env) => { if (brokered()) delete env[keyEnv]; },
    // Security: a declared provider's key is only ever handed over by the sandbox's broker.
    assertRunnable: () => {
      if (sealed && !botBox.enabled()) throw new SandboxNeededError();
      assertProviderReleased(declaration);
    },
    launch: () => {
      assertProviderReleased(declaration);
      return brokered() ? { args: args(brokerHeaderUrl(BOX_BROKER_PORT, name)), declared: [credential] } : { args: args(routed.url) };
    },
  };
}
