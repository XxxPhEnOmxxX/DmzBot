// The refusal at process creation (ADR 0012, section 3; Q116 with Q204). In server mode a bot process starts only when
// what its box holds is no credential but a broker token (dmz_t0_), the bearers minted for its turn and the environment
// the person declared for an MCP server by command, and when its box shows no engine's sign-in file and none of the
// server's own files. Security: this holds whatever the driver's declaration (credential-declaration.ts) says, so a
// declaration that is wrong still starts nothing that holds a key.
import { statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import { CREDENTIAL_VAULT_FOLDER, isCredentialEnvName } from "../credential-declaration.ts";
import { ENGINE_FOLDERS } from "../engine-homes/layout.ts";
import { under, visibleInBox, type BoxPlan } from "./plan.ts";
import { CLAUDE_SETTINGS_FILES, serverModeSignIns } from "./sign-in-masks.ts";

/** The server's own files in its data folder that no box may show: who may sign in and as whom, the settings with their
 * keys, the workspace's credentials, the external runtimes' tokens and registrations, and the webhooks', event channels' and messengers' keys and data. */
export const PROTECTED_SERVER_FILES = ["identity.db", "sessions.json", "config.json", "workspace-credentials.json", "external-runtimes.json", "external-agents.json",
  "webhook-key", "event-channels-key", "event-channels.db", "work-lines.db", "messengers-key", "messengers.db"] as const;
/** Folders of the data folder that no box may show: copies of the files above (the doctor's backups and the company
 * backups) and each person's own connections (team-connections.ts). */
/** The server's records of its providers, their keys among them: no box shows it, from above or from inside. The
 * engines' own folders are apart from it (engine-accounts.ts). */
export const SERVER_RECORDS_FOLDER = "providers";
export const PROTECTED_SERVER_FOLDERS = ["doctor-backups", ".backups", "people-connections"] as const;
/** A protected file, or a copy beside it: a dated backup (config.json.bak.<time>), a journal (-wal, -shm), a temporary. */
const PROTECTED_ENTRY = new RegExp(`^(?:${PROTECTED_SERVER_FILES.map((name) => name.replaceAll(".", "\\.")).join("|")})(?:[.-].*)?$`);

/** The bearers a turn mints for its processes (server/index.ts mintInternalCapability), and the MCP servers' family. */
export const TURN_BEARER_ENV: readonly string[] = ["DMZ_COMMS_TOKEN", "DMZ_CONTROL_TOKEN", "DMZ_CONNECTOR_TOKEN"];
export const TURN_BEARER_PREFIX = "DMZ_MCP_TOKEN_";
/** Never in server mode: the phone's token (the phone is off, Q202) and the Codex token bridge (refused). */
export const REFUSED_SERVER_MODE_ENV: readonly string[] = ["DMZ_PHONE_TOKEN", "DMZ_CODEX_AUTH_SECRET", "DMZ_CODEX_AUTH_SOCKET"];
/** A turn's bearer as minted: 24 random bytes in hex. */
const MINTED_BEARER = /^[0-9a-f]{48}$/;
const BROKER_TOKEN = /^dmz_t0_[0-9a-f]{48}$/;

export const isTurnBearerName = (name: string) => TURN_BEARER_ENV.includes(name) || name.startsWith(TURN_BEARER_PREFIX);

export type CredentialRefusalReason = "environment" | "sign-in-file" | "server-file" | "protocol-key";

const WHAT: Record<Exclude<CredentialRefusalReason, "protocol-key">, string> = {
  environment: "its environment would hold a credential that is not the credential broker's",
  "sign-in-file": "its box would show an engine's sign-in file",
  "server-file": "its box would show one of the server's own files",
};

/** A bot process refused because it would hold a credential. `subject` names the variable or the file, never a value. */
export class CredentialRefusedError extends Error {
  override name = "CredentialRefusedError";
  readonly code = "ECREDENTIALREFUSED";
  readonly reason: CredentialRefusalReason;
  readonly subject: string;
  constructor(reason: CredentialRefusalReason, subject: string) {
    super(reason === "protocol-key"
      // The person reads this one in the conversation: what to expect, with no variable or path.
      ? "This provider does not work on this isolated server until the server protects its key, so it was not started. Use another provider."
      : `In server mode a bot gets no credential but the broker's, and this bot's process was not started: ${WHAT[reason]} (${subject}).`);
    this.reason = reason;
    this.subject = subject;
  }
}

/** A declared provider's process asked for where no sandbox runs: its key is only ever handed over by the broker. */
export class SandboxNeededError extends Error {
  override name = "SandboxNeededError";
  readonly code = "ESANDBOXNEEDED";
  constructor() {
    super("This AI's provider key is only handed over inside the bots' sandbox, which is not running on this server, so the turn was not started. Turn the sandbox on (install bubblewrap, or remove DMZ_BOT_BOX=0), or choose another AI for this bot.");
  }
}

export interface BrokeredSpawnContext {
  /** The server's HOME, where the engines keep their sign-ins. */
  home: string;
  dataDir: string;
  /** Names the person declared for an MCP server by command (BoxRequest.configured), which its process keeps. */
  configuredEnv?: readonly string[];
  /** Whether the server minted this value for a live turn (Task 16 wires it); without it, the minted format is enough. */
  mintedBearer?(value: string): boolean;
}

export interface BrokeredSpawnFiles { isFile(path: string): boolean; isDirectory(path: string): boolean }

const files: BrokeredSpawnFiles = {
  isFile: (path) => { try { return statSync(path).isFile(); } catch { return false; } },
  isDirectory: (path) => { try { return statSync(path).isDirectory(); } catch { return false; } },
};

/** Whether the box shows `path`: at its own place, or through a mount of a folder that holds it, placed elsewhere. */
function shown(plan: BoxPlan, path: string): boolean {
  if (visibleInBox(plan, path) !== "none") return true;
  return plan.mounts.some((mount) => (mount.kind === "bind" || mount.kind === "ro") && under(path, resolve(mount.source))
    && visibleInBox(plan, join(mount.target, relative(resolve(mount.source), path))) !== "none");
}

/** Every engine's sign-in files the spawn could reach, at their places in HOME and in a folder its environment names, with
 * Claude's settings (a key in their env block or apiKeyHelper); and the sign-in folders server mode masks whole. */
function signInCandidates(home: string, env: Record<string, string>): { files: string[]; folders: string[] } {
  const paths = new Set<string>();
  // An engine home (the spawn's HOME) keeps copies of the sign-ins beside the server's own.
  const homes = [home, ...(env.HOME && isAbsolute(env.HOME) ? [resolve(env.HOME)] : [])];
  for (const folder of ENGINE_FOLDERS) {
    const named = folder.env ? env[folder.env] : undefined;
    for (const base of [...homes.map((at) => join(at, folder.home)), ...(named && isAbsolute(named) ? [resolve(named)] : [])]) {
      for (const name of folder.shared) paths.add(join(base, name));
    }
  }
  const claude = env.CLAUDE_CONFIG_DIR && isAbsolute(env.CLAUDE_CONFIG_DIR) ? [resolve(env.CLAUDE_CONFIG_DIR)] : [];
  for (const dir of [join(home, ".claude"), ...claude]) for (const name of CLAUDE_SETTINGS_FILES) paths.add(join(dir, name));
  const outside = serverModeSignIns(home);
  for (const path of outside.files) paths.add(path);
  return { files: [...paths], folders: outside.folders };
}

/** Throws CredentialRefusedError when the process would hold a credential. Only in server mode, where every bot process
 * passes here (BoxRunner.wrap). */
export function assertProcessPlanIsBrokered(spawn: { plan: BoxPlan; env: Record<string, string>; keyByProtocol?: boolean }, ctx: BrokeredSpawnContext, fs: BrokeredSpawnFiles = files): void {
  if (spawn.keyByProtocol) throw new CredentialRefusedError("protocol-key", "authenticate");
  for (const [name, value] of Object.entries(spawn.env)) {
    if (!value) continue;
    if (REFUSED_SERVER_MODE_ENV.includes(name.toUpperCase())) throw new CredentialRefusedError("environment", name);
    if (isTurnBearerName(name)) {
      if (!MINTED_BEARER.test(value) || ctx.mintedBearer?.(value) === false) throw new CredentialRefusedError("environment", name);
      continue;
    }
    if (ctx.configuredEnv?.includes(name) || !isCredentialEnvName(name) || BROKER_TOKEN.test(value.trim())) continue;
    throw new CredentialRefusedError("environment", name);
  }
  const home = resolve(ctx.home), dataDir = resolve(ctx.dataDir);
  const candidates = signInCandidates(home, spawn.env);
  for (const path of candidates.files) {
    if (fs.isFile(path) && shown(spawn.plan, path)) throw new CredentialRefusedError("sign-in-file", under(path, home) ? relative(home, path) : path);
  }
  for (const path of candidates.folders) {
    if (fs.isDirectory(path) && shown(spawn.plan, path)) throw new CredentialRefusedError("sign-in-file", relative(home, path));
  }
  const vault = join(dataDir, CREDENTIAL_VAULT_FOLDER), providers = join(dataDir, SERVER_RECORDS_FOLDER);
  for (const name of [...PROTECTED_SERVER_FILES, ...PROTECTED_SERVER_FOLDERS, CREDENTIAL_VAULT_FOLDER, SERVER_RECORDS_FOLDER]) {
    if (shown(spawn.plan, join(dataDir, name))) throw new CredentialRefusedError("server-file", name);
  }
  // A copy mounted on its own: a dated backup, a journal, a file in a backups folder.
  for (const mount of spawn.plan.mounts) {
    if ((mount.kind !== "bind" && mount.kind !== "ro") || !under(resolve(mount.source), dataDir)) continue;
    const entry = relative(dataDir, resolve(mount.source)).split(sep)[0]!;
    const inVault = under(resolve(mount.source), vault);
    const inRecords = under(resolve(mount.source), providers);
    if ((inRecords || PROTECTED_ENTRY.test(entry) || (PROTECTED_SERVER_FOLDERS as readonly string[]).includes(entry)) && visibleInBox(spawn.plan, mount.target) !== "none") {
      throw new CredentialRefusedError("server-file", inVault ? CREDENTIAL_VAULT_FOLDER : entry);
    }
  }
}
