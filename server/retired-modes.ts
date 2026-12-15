// Modes DmzBot no longer runs: a DMZ Cloud home and a workspace hosted by the portal. A server configured for one refuses to
// start and names what to remove from its environment.

export const CLOUD_HOME_KEYS = ["DMZ_CLOUD_ROLE", "DMZ_CLOUD_MACHINE_ID", "DMZ_CLOUD_ADMIN_URL", "DMZ_CLOUD_BOOTSTRAP_SECRET"] as const;
const HOSTED_WORKSPACE_KEYS = ["DMZ_ADMIN_URL", "DMZ_ADMIN_WORKSPACE", "DMZ_ADMIN_MEMBERSHIP"] as const;
const HOSTED_MODEL_KEYS = ["DMZ_HOSTED_MODELS", "DMZ_HOSTED_MODEL_TOKEN"] as const;

export const CLOUD_MODE_REFUSAL = `Cloud mode is not available in DmzBot. Remove ${CLOUD_HOME_KEYS.join(", ")} from the server's environment, then start it again.`;
const HOSTED_WORKSPACE_REFUSAL = "hosted workspaces are not available in DmzBot. Remove DMZ_ADMIN_URL, DMZ_ADMIN_WORKSPACE and DMZ_ADMIN_MEMBERSHIP from the server's environment, then start it again.";

const anySet = (env: NodeJS.ProcessEnv, keys: readonly string[]) => keys.some((key) => env[key] !== undefined);

export function cloudHomeConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return anySet(env, CLOUD_HOME_KEYS);
}

export function hostedWorkspaceConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return anySet(env, HOSTED_WORKSPACE_KEYS);
}

/** Why this environment can't start a server, if it names a retired mode. */
export function retiredModeRefusal(env: NodeJS.ProcessEnv): string | undefined {
  if (cloudHomeConfigured(env)) return CLOUD_MODE_REFUSAL;
  if (hostedWorkspaceConfigured(env) || anySet(env, HOSTED_MODEL_KEYS)) return HOSTED_WORKSPACE_REFUSAL;
  return undefined;
}
