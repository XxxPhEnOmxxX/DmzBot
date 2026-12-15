// session/new on a starved machine: OpenCode 1.19 on a 2 GB shared-CPU machine whose memory was held by a bot's commands
// took 26–46 s to answer it and then refused with its own `Internal error: Internal service failure (session/new,
// ServiceUnavailableError)`. A transient refusal on a live process is asked once more (after a pause while the machine is
// pressed); one that still fails keeps the engine's words, so a provider outage (a 429, "503 overloaded") is handled as
// ever and a backup AI still starts where one may. Our own limits stay as they are (session/new may take
// NEW_SESSION_TIMEOUT); a timeout is never asked again, which would double the wait.
import { clearStartFailure, noteStartFailure } from "../../engine-start-failures.ts";
import { machinePressure } from "../../machine-pressure.ts";
import { classifyError } from "../retry.ts";

/** Before asking again while the machine is pressed: room for what holds it to ease. */
export const BUSY_RETRY_PAUSE_MS = 10_000;

export interface BusyStartDeps {
  /** Why the machine is pressed now, null when it is not (machine-pressure.ts). */
  pressure: () => string | null;
  pause: (ms: number) => Promise<void>;
  now: () => number;
}

const defaults: BusyStartDeps = {
  pressure: () => machinePressure.reason(),
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: Date.now,
};

const text = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A refusal worth one more ask: transient, not a sign-in, not a timeout. */
function askAgain(error: unknown): boolean {
  if ((error as { acpSignInRequired?: unknown } | null)?.acpSignInRequired === true || /\btimed? out\b/i.test(text(error))) return false;
  return classifyError({ text: text(error) }).transient;
}

/** Why this start failed, for the health report's code (engine-start-failures.ts): the engine's or its provider's own
 * transient refusal (a 5xx, an overload, a timeout); a sign-in or anything else keeps its code as before. */
export function startFailureClass(error: unknown): "provider" | null {
  if (!(error instanceof Error) || (error as { acpSignInRequired?: unknown }).acpSignInRequired === true) return null;
  return classifyError({ text: error.message }).transient ? "provider" : null;
}

/** session/new, asked once more after a transient refusal while its process lives. `threadId`: the turn's thread, whose
 * failed row the health report codes by why the start failed (`startFailureClass`); one map write on a failed start only. */
export async function sessionNewRetried<T>(send: () => Promise<T>, alive: () => boolean, deps: BusyStartDeps = defaults, threadId?: string): Promise<T> {
  const atStart = deps.pressure();
  /** The pressure read at the start, else now: a machine pressed at any point of the start. */
  const during = () => atStart ?? deps.pressure();
  const failed = (error: unknown) => {
    if (threadId === undefined) return error;
    // A start that failed for another reason (a sign-in, a request problem) takes back an earlier start's note on the thread
    // (the backup AI's start after a provider refusal): its row keeps its own code.
    const why = startFailureClass(error);
    if (why) noteStartFailure(threadId, why, deps.now()); else clearStartFailure(threadId);
    return error;
  };
  try {
    return await send();
  } catch (first) {
    if (!askAgain(first) || !alive()) throw failed(first);
    const afterFirst = during();
    if (afterFirst !== null) await deps.pause(BUSY_RETRY_PAUSE_MS);
    if (!alive()) throw failed(first);
    try {
      return await send();
    } catch (second) {
      throw failed(second);
    }
  }
}
