// DMZ_MODE=server: a company's install, where people sign in with their own account (ADR 0005). Unset, the server runs in
// local mode and nothing here changes it. No imports: request-auth.ts, which the CLI loads too, reads this file.

/** The cookie that holds a signed-in browser's session. */
export const IDENTITY_SESSION_COOKIE = "__Host-dmz_session";
export const IDENTITY_DEVICE_COOKIE = "__Host-dmz_device";

export function readServerMode(env: NodeJS.ProcessEnv): boolean {
  return env.DMZ_MODE?.trim() === "server";
}

const isHttps = (value: string | undefined): boolean => URL.parse(value?.trim() ?? "")?.protocol === "https:";

/** Why this server may not start, in the words the operator reads; null when it may. */
export function serverModeRefusal(env: NodeJS.ProcessEnv): string | null {
  const mode = env.DMZ_MODE?.trim();
  if (!mode) return null;
  if (mode !== "server") return `DMZ_MODE accepts only "server". Set DMZ_MODE=server, or remove it to run in local mode.`;
  if (env.DMZ_DESKTOP_PARENT === "1") return "server mode cannot run inside the desktop app. Remove DMZ_DESKTOP_PARENT, or remove DMZ_MODE.";
  if (env.DMZ_LOOPBACK_TRUST?.trim().toLowerCase() === "owner") {
    return "in server mode a request from this machine is never the owner. Remove DMZ_LOOPBACK_TRUST=owner.";
  }
  if (!isHttps(env.DMZ_PUBLIC_URL)) return "server mode needs DMZ_PUBLIC_URL with the https:// address people use. Set it and start again.";
  return null;
}
