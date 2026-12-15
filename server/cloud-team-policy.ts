// What is left of a Team Cloud's rules: the paths the remote-access limit refuses (managed-policy.ts).
import { CLI_LOGIN_PATH } from "../shared/cli-login.ts";
import { TEAM_PHONE_PAIRING_PATH } from "./routes/team-phone.ts";

/** The POST paths the remote-access limit refuses. On a Team Cloud the Admin-signed pairing is how every member's app, and
 * the Admin itself, reach it, so refusing `/api/auth/pair` would lock the whole team out: there, only what a member's own
 * code opens counts as remote access (the sessions of those codes end when the limit lands: `closeMemberPhones`). */
export function remoteAccessPaths(team: boolean): readonly string[] {
  return team ? ["/api/auth/pairing", TEAM_PHONE_PAIRING_PATH, CLI_LOGIN_PATH] : ["/api/auth/pair", "/api/pair", "/api/auth/pairing", "/api/auth/email/start", "/api/auth/email/verify", "/api/auth/email/app-verify", "/pair/extension", "/api/auth/member-code", CLI_LOGIN_PATH];
}
