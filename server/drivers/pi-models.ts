// pi's model list, model selection and the environment every pi process starts with.

import { PROVIDER_CREDENTIAL_ENV, stripCredentialEnv, stripWorkspaceCredentialEnv } from "../config.ts";
import { augmentedPath } from "../env-path.ts";
import { execCliBoxed, killCliTree, spawnCli } from "../procs.ts";
import type { EffortLevel, ModelCatalog } from "../contracts.ts";
import { readPiDefaultModel } from "./pi-agent-dir.ts";
import { piCatalogFromFrame } from "./pi-catalog.ts";
import { decodePiFrame, PiRpcChunks, piLineReader } from "./pi-rpc.ts";

export const PI_DRIVER_KIND = "piAgent";
const DRIVER_KIND = PI_DRIVER_KIND;
export const PI_EFFORT_LEVELS = ["none", "low", "medium", "high", "xhigh", "max"] as const;
const PI_ARGS = ["--mode", "rpc", "--no-session"]; // catalog probes only: do not write a session file
const PI_MODEL_UPDATE_ARGS = ["update", "--models", "--no-approve"];
/** omp's RPC transport caps a frame at 1 MiB and chunks bigger ones only after the client
 *  negotiates protocol 2. Vanilla pi has no handshake frame to wait for. */
export const PI_NEGOTIATE_FRAME = { id: "negotiate", type: "negotiate_protocol", protocolVersion: 2 };

export function piThinkingLevel(effort: EffortLevel): (typeof PI_EFFORT_LEVELS)[number] | "off" {
  return effort === "none" ? "off" : effort === "ultra" ? "max" : effort;
}

export function splitPiModel(id: string): { provider: string; modelId: string } | null {
  if (!id.includes("/")) return null;
  const [provider, ...rest] = id.split("/");
  if (!provider || !rest.length) return null;
  return { provider, modelId: rest.join("/") };
}

/** Security: Pi loads its extensions from its agent folder on every start, so while the bot box is on its model list runs in
 * the box, as a bot's turn does. `allowEnv`: the keys the instance's own settings put in `env`. */
export async function fetchPiModels(
  cli: string,
  env: Record<string, string | undefined>,
  allowEnv: readonly string[] = [],
): Promise<ModelCatalog> {
  const child = spawnCli(cli, PI_ARGS, { stdio: ["pipe", "pipe", "pipe"], env, box: { allowEnv, engine: DRIVER_KIND } });
  return new Promise((resolve) => {
    let done = false;
    const fallbackDefault = readPiDefaultModel(env);
    const finish = (catalog: ModelCatalog) => {
      if (done) return;
      done = true;
      try {
        killCliTree(child);
      } catch {}
      resolve(catalog);
    };
    const timer = setTimeout(() => finish({ default: "", options: [] }), 15_000);
    timer.unref?.();
    const chunks = new PiRpcChunks();
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", piLineReader((line) => {
      const frame = decodePiFrame(line, chunks);
      if (frame?.command !== "get_available_models") return false;
      clearTimeout(timer);
      finish(piCatalogFromFrame(frame, fallbackDefault) ?? { default: fallbackDefault, options: [] });
      return true;
    }));
    child.on("error", () => finish({ default: "", options: [] }));
    child.on("close", () => finish({ default: "", options: [] }));
    try {
      child.stdin.write(`${JSON.stringify(PI_NEGOTIATE_FRAME)}\n`);
      child.stdin.write(JSON.stringify({ id: "catalog", type: "get_available_models" }) + "\n");
    } catch {
      finish({ default: "", options: [] });
    }
  });
}

export async function updatePiModelCatalog(
  cli: string,
  env: Record<string, string | undefined>,
  allowEnv: readonly string[] = [],
): Promise<boolean> {
  return new Promise((resolve) => {
    execCliBoxed(cli, PI_MODEL_UPDATE_ARGS, { env, timeout: 60_000, maxBuffer: 1024 * 1024, box: { allowEnv, engine: DRIVER_KIND } }, (error) => resolve(!error));
  });
}

export function piEnvironment(source: Record<string, string | undefined>): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...source, PATH: augmentedPath() };
  // pi reads provider keys from its env: an inherited key would flip billing, and workspace
  // credentials are the harness's secrets.
  stripWorkspaceCredentialEnv(env);
  stripCredentialEnv(env, PROVIDER_CREDENTIAL_ENV);
  return env;
}
