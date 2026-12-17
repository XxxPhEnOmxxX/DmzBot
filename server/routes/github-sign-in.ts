// GitHub sign-in (server/github/sign-in.ts; shapes in shared/github-sign-in.ts). Whose sign-in a request reaches:
//   - in local mode, the server's one, for its owner or an admin (ownerOrAdmin): a client session gets 403;
//   - in server mode (`team`), the signed-in person's own (their person key), with connections.own
//     (identity/route-permissions.ts); the loopback and a session that names no person get 403, and no request ever
//     reaches another person's. Nothing new is taken where the server cannot keep it from the bots (`available`).
// No answer ever carries a token. Changes must come from this server's own page.
import { GITHUB_SIGN_IN_PATH } from "../../shared/github-sign-in.ts";
import { GithubSignInError, type GithubSignIn } from "../github/sign-in.ts";
import { personKey } from "../person-key.ts";
import { fromBrowser, isSameOrigin, ownerOrAdmin, type RequestAuth } from "../request-auth.ts";
import { sessionMember } from "./team-phone.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface GithubSignInRouteDeps {
  signIn: Pick<GithubSignIn, "status" | "start" | "cancel" | "saveToken" | "signOut">;
  /** Server mode: each person signs in for themselves. */
  team: boolean;
  /** Whether this server may hold a person's credential (server/personal-connections.ts); absent: it may. */
  available?(): boolean;
}

const ACTIONS = new Set(["start", "cancel", "token", "sign-out"]);
const TOKEN_BODY_MAX = 4 * 1024;

/** Whose sign-in this request may reach, or null. */
export function githubAudience(auth: RequestAuth, team: boolean): string | null {
  if (!team) return ownerOrAdmin(auth) ? "owner" : null;
  if (auth.kind !== "session") return null;
  if (auth.session.identityPerson && auth.session.userId) return personKey(auth.session);
  const member = sessionMember(auth.session);
  return member ? personKey({ id: "", email: member.member.email }) : null;
}

export function createGithubSignInRoutes(deps: GithubSignInRouteDeps): RouteHandler {
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    if (path !== GITHUB_SIGN_IN_PATH && !path.startsWith(`${GITHUB_SIGN_IN_PATH}/`)) return PASS;
    const action = path === GITHUB_SIGN_IN_PATH ? null : path.slice(GITHUB_SIGN_IN_PATH.length + 1);
    if (action !== null && !ACTIONS.has(action)) return json(res, 404, { error: "not found" });
    if (method !== (action === null ? "GET" : "POST")) return json(res, 405, { error: "method not allowed" });
    res.setHeader("cache-control", "no-store");
    const audience = githubAudience(auth, deps.team);
    const refusal = deps.team ? "Sign in as yourself to connect your own GitHub." : "Only the owner or an admin of this server can connect GitHub.";
    if (!audience) {
      return json(res, 403, { error: refusal });
    }
    if (action !== null && fromBrowser(req) && !isSameOrigin(req)) return json(res, 403, { error: "forbidden: cross-origin request" });
    if ((action === "start" || action === "token") && deps.available?.() === false) {
      return json(res, 409, { error: "Connecting your own GitHub needs the bot sandbox, which is off or failed its self-check on this server. Ask an administrator." });
    }
    try {
      switch (action) {
        case null: {
          const status = await deps.signIn.status(audience, { check: url.searchParams.get("check") === "1" });
          return json(res, 200, deps.team ? { ...status, personal: true, ...(deps.available?.() === false ? { unavailable: true } : {}) } : status);
        }
        case "start": return json(res, 200, await deps.signIn.start(audience));
        case "cancel": return json(res, 200, await deps.signIn.cancel(audience));
        case "sign-out": return json(res, 200, await deps.signIn.signOut(audience));
        default: {
          const body = await readBody(req, TOKEN_BODY_MAX).catch(() => null) as { token?: unknown } | null;
          if (typeof body?.token !== "string") return json(res, 400, { error: "Paste a GitHub token." });
          // Judged again: the permission may have gone while the body arrived, and the token is never saved elsewhere.
          if (githubAudience(auth, deps.team) !== audience) return json(res, 403, { error: refusal });
          return json(res, 200, await deps.signIn.saveToken(audience, body.token));
        }
      }
    } catch (error) {
      if (error instanceof GithubSignInError) return json(res, error.status, { error: error.message });
      // Never the error's text: it could hold what gh or GitHub said about the token.
      return json(res, 500, { error: "GitHub sign-in did not work this time. Try again." });
    }
  };
}
