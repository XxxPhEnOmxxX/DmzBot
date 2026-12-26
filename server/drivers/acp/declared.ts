// An ACP engine whose instance declares its provider (ADR 0024 §1): the engine gets the broker's token and address,
// never the key, which the box's broker asks the vault for at each request. Without a declaration the engine is as it
// was.
import { declaredGrantName, type DeclaredCredential } from "../../bot-box/broker-env.ts";
import { brokerHeaderUrl } from "../../bot-box/broker.ts";
import { BOX_BROKER_PORT } from "../../bot-box/box.ts";
import { DATA_DIR } from "../../config.ts";
import type { DriverCreateInput, ModelCatalog, ProviderDriver } from "../../contracts.ts";
import { usableDeclaration } from "../../credential-declaration.ts";
import { engineHomes } from "../../engine-homes/engine-homes.ts";
import { providerAnswered } from "../../host/provider-refusals.ts";
import { createProviderCredentialStore } from "../../provider-credential-store.ts";
import type { ProviderDeclaration } from "../../../shared/provider-credential.ts";
import { assertProviderReleased } from "../declared-release.ts";
import { createAcpDriver, type AcpConfig, type AcpSupport } from "./core.ts";

/** What an engine writes about its declared provider: never the key. */
export interface DeclaredProvider {
  name: string;
  /** The broker's address for an engine that reads it from a file, its token going in the key's header. */
  url: string;
  keyEnv: string;
  header: string;
  models: readonly string[];
}

/** An engine's own part of running a declared provider. */
export interface DeclaredEngine {
  /** Writes the engine's settings for the turn's model and returns the id the engine selects it by. */
  turnModel?(model: string, env: Record<string, string | undefined>, provider: DeclaredProvider): string;
  /** For an engine that takes the model from its environment. */
  turnEnv?(env: Record<string, string | undefined>, model: string, provider: DeclaredProvider): void;
  /** What else differs from the engine as it was. */
  support?: Partial<AcpSupport>;
}

/** The decoded config with its declaration. An unusable one refuses the instance rather than leaving it to run on the
 * engine's own sign-in. */
export function keepDeclaration(decoded: AcpConfig, driverKind: string, raw: unknown): AcpConfig {
  const value = (raw as { declaration?: unknown } | null | undefined)?.declaration;
  if (value === undefined) return decoded;
  const declaration = usableDeclaration(driverKind, value);
  if (!declaration) throw new Error("config.declaration is incomplete: it needs the key's variable, the header, the address and, on this engine, its models.");
  decoded.declaration = declaration;
  return decoded;
}

/** `support` as it runs for this instance: itself without a declaration. */
export function declaredSupport(support: AcpSupport, input: DriverCreateInput<AcpConfig>, engine: DeclaredEngine = {}): AcpSupport {
  const declaration: ProviderDeclaration | undefined = input.config.declaration;
  if (!declaration) return support;
  const { instanceId } = input;
  const store = createProviderCredentialStore(DATA_DIR);
  const name = declaredGrantName(instanceId);
  const credential: DeclaredCredential = { ...declaration, name, current: (sentTo) => store.current(instanceId, sentTo), answered: providerAnswered(instanceId) };
  const provider: DeclaredProvider = { name, url: brokerHeaderUrl(BOX_BROKER_PORT, name), keyEnv: declaration.keyEnv, header: declaration.header, models: declaration.models ?? [] };
  const [first] = provider.models;
  const catalog: ModelCatalog | null = first ? { default: first, options: provider.models.map((id) => ({ id, label: id, custom: true as const })) } : null;
  const declaredModel = (model: string | undefined) => {
    if (model && !provider.models.includes(model)) throw new Error("This model is not one the declared provider serves. Choose another model for this bot.");
    return model ?? first!;
  };
  const running: AcpSupport = {
    ...support,
    ...(catalog ? {
      models: catalog,
      resolveModels: () => catalog,
      resolveTurnModel: (model: string | undefined, env: Record<string, string | undefined>) => {
        const chosen = declaredModel(model);
        return engine.turnModel?.(chosen, engineHomes.envFor(env), provider) ?? chosen;
      },
      applyTurnEnv: (env: Record<string, string | undefined>, ctx: { model?: string }) => engine.turnEnv?.(env, ctx.model ?? first!, provider),
    } : {}),
    ...engine.support,
    declared: [credential],
    // Security: a key or an address already under these names, from anywhere, gives way to the broker's.
    transformEnv: (env, config, id, instanceEnvironment) => {
      support.transformEnv?.(env, config, id, instanceEnvironment);
      delete env[declaration.keyEnv];
      if (declaration.baseUrlEnv) delete env[declaration.baseUrlEnv];
    },
    // The engine's own account and sign-in have no part here.
    pickAuthMethod: () => null,
    authFailure: "continue",
    requireAuthenticationBeforeSpawn: true,
    isAuthenticated: () => store.state(instanceId, declaration) === "configured",
    loginNote: "No key is saved for this provider. Add it in Settings → AI → Providers.",
    deviceSignIn: undefined,
    browserSignIn: undefined,
    install: support.install && { ...support.install, signInCommand: undefined },
    classifyError: undefined,
    describeAccountError: undefined,
    accountErrorText: undefined,
    signInLost: undefined,
  };
  if (!declaration.internal) return running;
  const turnModel = running.resolveTurnModel;
  return {
    ...running,
    resolveTurnModel: (model, env, models) => {
      assertProviderReleased(declaration);
      return turnModel?.(model, env, models);
    },
  };
}

/** An ACP driver whose instances may declare their provider. */
export function declarableAcpDriver(support: AcpSupport, engine: DeclaredEngine = {}): ProviderDriver<AcpConfig> {
  const base = createAcpDriver(support);
  return {
    ...base,
    decodeConfig: (raw) => keepDeclaration(base.decodeConfig(raw), support.driverKind, raw),
    create: (input) => {
      const declared = declaredSupport(support, input, engine);
      return (declared === support ? base : createAcpDriver(declared)).create(input);
    },
  };
}
