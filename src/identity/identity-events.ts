// The server's `identity` frame says someone's profile or permissions changed: read /me again, once for a burst of them,
// so the pages that follow `useCan` appear or go away without reloading the app.
import { reloadIdentity } from "./use-identity";

const BURST_MS = 50;
let pending: ReturnType<typeof setTimeout> | null = null;

export function onIdentityFrame(frame: { kind?: string; reason?: string }): void {
  if (frame.kind !== "identity" || pending) return;
  pending = setTimeout(() => { pending = null; void reloadIdentity({ keepServer: true }); }, BURST_MS);
}
