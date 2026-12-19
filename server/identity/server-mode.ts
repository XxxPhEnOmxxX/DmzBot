// A company's server: people sign in with their own account (ADR 0005). It is the only way the server runs; this file holds
// what a start must have. No imports: request-auth.ts, which the CLI loads too, reads this file.

/** The cookie that holds a signed-in browser's session. */
export const IDENTITY_SESSION_COOKIE = "__Host-dmz_session";
export const IDENTITY_DEVICE_COOKIE = "__Host-dmz_device";

const isHttps = (value: string | undefined): boolean => URL.parse(value?.trim() ?? "")?.protocol === "https:";

/** Why this server may not start, in the words the operator reads; null when it may. `DMZ_MODE` is accepted only as
 * "server" (the compose files write it) or unset; the variables of the retired local and desktop modes refuse by name. */
export function startRefusal(env: NodeJS.ProcessEnv): string | null {
  const mode = env.DMZ_MODE?.trim();
  if (mode && mode !== "server") return `DMZ_MODE accepts only "server". Set DMZ_MODE=server and start again.`;
  if (env.DMZ_DESKTOP_PARENT !== undefined) return "the server cannot run inside the desktop app. Remove DMZ_DESKTOP_PARENT.";
  if (env.DMZ_LOOPBACK_TRUST !== undefined) return "a request from this machine is never trusted without a session. Remove DMZ_LOOPBACK_TRUST.";
  if (!isHttps(env.DMZ_PUBLIC_URL)) return "the server needs DMZ_PUBLIC_URL with the https:// address people use. Set it and start again.";
  return null;
}
