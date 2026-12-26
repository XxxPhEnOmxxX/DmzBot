// Claude by its subscription token (ADR 0017): the value of `claude setup-token`, pasted by who manages providers, is
// kept in the server's vault like any provider key. A bot's process gets the broker's token in CLAUDE_CODE_OAUTH_TOKEN
// and the broker's address, and the broker asks the vault at each request, so a replaced or removed token holds from the
// next one. Security: the instance then runs on a folder of its own, which holds no sign-in file, and its token is only
// ever handed over by the sandbox's broker.
import { mkdirSync } from "node:fs";

import { declaredGrantName, type DeclaredCredential } from "../bot-box/broker-env.ts";
import { botBox } from "../bot-box/box.ts";
import { SandboxNeededError } from "../bot-box/brokered-spawn.ts";
import { DATA_DIR } from "../config.ts";
import { providerAnswered } from "../host/provider-refusals.ts";
import { engineAccountDir } from "../engine-accounts.ts";
import { createProviderCredentialStore } from "../provider-credential-store.ts";
import type { ProviderDeclaration } from "../../shared/provider-credential.ts";

/** Where the token goes and as what: what the vault binds it to, so it reaches nothing else. */
export const CLAUDE_TOKEN_DESTINATION: ProviderDeclaration = { keyEnv: "CLAUDE_CODE_OAUTH_TOKEN", header: "authorization", baseUrlEnv: "ANTHROPIC_BASE_URL", baseUrl: "https://api.anthropic.com" };

/** A Claude that signs in by subscription: a key, an endpoint, the organization's models and Bedrock have their own way. */
export function takesClaudeToken(instance: { driver: string; config?: unknown; environment?: Record<string, string | undefined> }): boolean {
  if (instance.driver !== "claudeAgent" || instance.environment?.ANTHROPIC_API_KEY || instance.environment?.ANTHROPIC_AUTH_TOKEN) return false;
  const config = (instance.config ?? {}) as { requireApiKey?: unknown; managed?: unknown; bedrock?: unknown; endpointModels?: unknown };
  return config.requireApiKey !== true && config.managed !== true && config.bedrock !== true && config.endpointModels === undefined;
}

export interface ClaudeTokenRoute {
  /** The folder the instance runs on while a token is saved; null without one. */
  configDir(): string | null;
  /** What a spawn's box is asked to serve; empty without a token. Throws where no sandbox runs to hand it over. */
  box(): { declared?: DeclaredCredential[] };
}

export function claudeTokenRoute(instanceId: string, config: unknown, environment: Record<string, string | undefined>): ClaudeTokenRoute {
  const store = createProviderCredentialStore(DATA_DIR);
  const saved = () => takesClaudeToken({ driver: "claudeAgent", config, environment }) && store.state(instanceId, CLAUDE_TOKEN_DESTINATION) === "configured";
  return {
    configDir: () => (saved() ? engineAccountDir(DATA_DIR, instanceId) : null),
    box: () => {
      if (!saved()) return {};
      if (!botBox.enabled()) throw new SandboxNeededError();
      // The box binds the folder the process is named, and a background call runs in no engine home that would make it.
      mkdirSync(engineAccountDir(DATA_DIR, instanceId), { recursive: true, mode: 0o700 });
      return { declared: [{ ...CLAUDE_TOKEN_DESTINATION, name: declaredGrantName(instanceId), current: (sentTo) => store.current(instanceId, sentTo), answered: providerAnswered(instanceId) }] };
    },
  };
}

/** Whether the server holds this instance's subscription token (credential-declaration.ts serverSubscription). */
export function claudeTokenHeld(instance: { driver: string; instanceId: string; config?: unknown; environment?: Record<string, string | undefined> }, dataDir: string = DATA_DIR): boolean {
  return takesClaudeToken(instance) && createProviderCredentialStore(dataDir).state(instance.instanceId, CLAUDE_TOKEN_DESTINATION) === "configured";
}
