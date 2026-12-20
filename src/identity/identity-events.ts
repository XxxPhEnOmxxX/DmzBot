// The server's `identity` frame says someone's profile or permissions changed: read /me again, once for a burst of them,
// so the pages that follow `useCan` appear or go away without reloading the app.
import { currentIdentity, reloadIdentity } from "./use-identity";

const BURST_MS = 50;
let pending: ReturnType<typeof setTimeout> | null = null;

export function onIdentityFrame(frame: { kind?: string; reason?: string }): void {
  if (frame.kind === "identity") readAgain();
}

/** The stream came back without resuming: the server ends the stream of whoever's profile changed before it can send
 * them the frame, so what they may do is read again here. */
export function onIdentityStreamRestart(): void {
  const identity = currentIdentity();
  if (identity.status === "server" || identity.failed) readAgain();
}

function readAgain(): void {
  if (pending) return;
  pending = setTimeout(() => { pending = null; void reloadIdentity(); }, BURST_MS);
}
