// The paths the remote-access limit refuses (managed-policy.ts).
import { CLI_LOGIN_PATH } from "../shared/cli-login.ts";

/** The POST paths the remote-access limit refuses: every way a new device or sign-in opens a session here. */
export function remoteAccessPaths(): readonly string[] {
  return ["/api/auth/pair", "/api/pair", "/api/auth/pairing", "/api/auth/email/start", "/api/auth/email/verify", "/api/auth/email/app-verify", "/pair/extension", "/api/auth/member-code", CLI_LOGIN_PATH];
}
