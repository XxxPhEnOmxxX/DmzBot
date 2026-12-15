// Server mode starts only where every bot process runs in the box and gets no credential but the broker's token (ADR
// 0012, section 3): Linux, a box the detection turns on and whose self-check passes, the box `required`, and a broker
// that opens. The start asks this before it opens the port and stops on the first condition that fails.
import { readServerMode } from "../identity/server-mode.ts";
import { boxWanted, type BoxDetection } from "./detect.ts";

export type ServerModeBoxRefusalCode = "platform" | "detection" | "not-required" | "broker";

export interface ServerModeBoxRefusal {
  code: ServerModeBoxRefusalCode;
  /** In the operator's words: why, and what to do. SECURITY: fixed text, never a path or a tool's own error. */
  message: string;
}

export interface ServerModeBoxOptions {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  argv: readonly string[];
  detect(): BoxDetection;
  /** The box's self-check, run before the port opens; true when every must-pass check passed. */
  selfTest(): Promise<boolean>;
  /** Opens the credential broker; the refusal closes it again. */
  openBroker(): Promise<{ close(): Promise<void> }>;
}

/** The installer's flag for a server without the box (deploy/install.sh). */
const NO_SANDBOX_FLAG = "--no-sandbox";

const MESSAGES = {
  platform: "Server mode runs only on Linux, where each bot works inside the bot box. Run the server on a Linux machine, or remove DMZ_MODE to run in local mode.",
  noBwrap: "Server mode needs the bot box, and this machine has no bubblewrap (bwrap). Install bubblewrap and start again.",
  usernsRefused: "Server mode needs the bot box, and this machine refuses the unprivileged user namespaces it uses. Allow them for this server and start again.",
  detection: "Server mode needs the bot box, and it could not start here. Run the bot box check, fix what it reports, and start again.",
  selfTest: "Server mode needs the bot box, and its self-check failed. Run the bot box check, fix what it reports, and start again.",
  switchedOff: "Server mode always runs bots inside the bot box, and DMZ_BOT_BOX switches it off. Remove DMZ_BOT_BOX=0 (or off) and start again.",
  noSandbox: "Server mode always runs bots inside the bot box, and --no-sandbox leaves it out. Remove --no-sandbox and start again.",
  broker: "Server mode needs the credential broker, and it could not open. Start again, and if it still fails, run the bot box check and fix what it reports.",
} as const;

function detectionMessage(detection: BoxDetection): string {
  if (detection.reason === "no-bwrap") return MESSAGES.noBwrap;
  if (detection.reason === "userns-refused") return MESSAGES.usernsRefused;
  return MESSAGES.detection;
}

/** The env the box gets in server mode: DMZ_BOT_BOX=required, unless the operator switched it off (which the start then
 * refuses). Local mode gets its env back as it is. */
export function serverModeBoxEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (!readServerMode(env) || boxWanted(env) === "off") return env;
  return { ...env, DMZ_BOT_BOX: "required" };
}

/** The first of the four conditions that fails, in the spec's order; null when server mode may start. Local mode asks
 * nothing and gets null. */
export async function serverModeBoxRefusal(opts: ServerModeBoxOptions): Promise<ServerModeBoxRefusal | null> {
  if (!readServerMode(opts.env)) return null;
  if (opts.platform !== "linux") return { code: "platform", message: MESSAGES.platform };

  const detection = opts.detect();
  // DMZ_BOT_BOX=0 turns the detection off: what fails is the third condition, the operator's switch, not the machine.
  if (detection.reason === "switched-off") return { code: "not-required", message: MESSAGES.switchedOff };
  if (detection.box === "off" || !detection.tools) return { code: "detection", message: detectionMessage(detection) };
  let selfTestPassed = false;
  try {
    selfTestPassed = await opts.selfTest();
  } catch {
    selfTestPassed = false;
  }
  if (!selfTestPassed) return { code: "detection", message: MESSAGES.selfTest };

  if (boxWanted(serverModeBoxEnv(opts.env)) !== "required") return { code: "not-required", message: MESSAGES.switchedOff };
  if (opts.argv.includes(NO_SANDBOX_FLAG)) return { code: "not-required", message: MESSAGES.noSandbox };

  let broker: { close(): Promise<void> };
  try {
    broker = await opts.openBroker();
  } catch {
    return { code: "broker", message: MESSAGES.broker };
  }
  await broker.close().catch(() => {});
  return null;
}
