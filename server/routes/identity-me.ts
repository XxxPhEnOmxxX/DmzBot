// A signed-in person's own account: who they are, their name, reauthentication, password, address, devices and script tokens. In
// server mode these also answer /api/auth/session and /api/auth/logout for a browser session.
import {
  changeEmailRequestSchema, changeLanguageRequestSchema, changeNameRequestSchema, changePasswordRequestSchema, codeRequestSchema, createTokenRequestSchema, reauthRequestSchema,
} from "../../shared/identity/types.ts";
import type { Client } from "../identity/attempts.ts";
import { clearedSessionCookie } from "../identity/http-guard.ts";
import { parsed, refused } from "../identity/replies.ts";
import type { IdentityServices } from "../identity/service.ts";
import { PASS, type RouteContext, type RouteHandler } from "./pass.ts";

const DEVICE = /^\/api\/identity\/me\/devices\/([\w-]{1,64})$/;
const TOKEN = /^\/api\/identity\/me\/tokens\/([\w-]{1,64})$/;

export function createMyIdentityRoutes(
  services: IdentityServices,
  clientOf: (ctx: RouteContext) => Client,
  changed: (reason: string) => void,
  environmentId: string,
): RouteHandler {
  const { account, reauth, recovery, emailChange, scriptTokens, person } = services;

  return async (ctx) => {
    const { req, res, path, method, auth, json } = ctx;
    const own = path === "/api/auth/session" || path === "/api/auth/logout";
    const identity = path === "/api/identity/me" || path.startsWith("/api/identity/me/") || path === "/api/identity/reauth" || path === "/api/identity/reauth/code";
    if (!own && !identity) return PASS;
    if (auth.kind !== "session" || auth.session.token) {
      // A script token and this machine's services are not a person at the keyboard.
      if (own) return PASS;
      return void refused(res, { status: "forbidden" });
    }
    const sessionId = auth.session.id;
    const personId = auth.session.userId!;
    const client = clientOf(ctx);
    const route = `${method} ${path}`;

    if (route === "GET /api/auth/session") {
      const me = person(personId)!;
      return json(res, 200, {
        kind: "session", id: sessionId, label: auth.session.label, expiresAt: auth.session.expiresAt, via: auth.via,
        environmentId, email: me.email, language: me.language, person: { id: me.id, email: me.email, name: me.name, profile: account.me(personId, sessionId).person.profile },
      });
    }
    if (route === "POST /api/auth/logout") {
      account.signOut(personId, sessionId, client);
      res.setHeader("set-cookie", clearedSessionCookie());
      json(res, 200, { ok: true });
      return changed("sessions");
    }
    if (route === "GET /api/identity/me") return json(res, 200, account.me(personId, sessionId));

    if (route === "POST /api/identity/me/name") {
      const input = await parsed(req, res, changeNameRequestSchema);
      if (!input) return;
      account.rename(personId, input.name, client);
      json(res, 200, account.me(personId, sessionId));
      return changed("people");
    }

    if (route === "POST /api/identity/me/language") {
      const input = await parsed(req, res, changeLanguageRequestSchema);
      if (!input) return;
      account.chooseLanguage(personId, input.language);
      json(res, 200, account.me(personId, sessionId));
      return changed("people");
    }

    if (route === "POST /api/identity/reauth") {
      const input = await parsed(req, res, reauthRequestSchema);
      if (!input) return;
      const result = await reauth.password(sessionId, input.password, client);
      // Not 401: the session stands, and a client must not take it for ended.
      if (!refused(res, result)) json(res, 200, result);
      return;
    }
    if (route === "POST /api/identity/reauth/code") {
      const input = await parsed(req, res, codeRequestSchema);
      if (!input) return;
      const result = reauth.code(sessionId, input, client);
      if (!refused(res, result)) json(res, 200, result);
      return;
    }
    if (route === "POST /api/identity/me/password") {
      const input = await parsed(req, res, changePasswordRequestSchema);
      if (!input) return;
      const result = await recovery.change(sessionId, input, client);
      if (refused(res, result)) return;
      json(res, 200, result);
      return changed("sessions");
    }
    if (route === "POST /api/identity/me/email") {
      const input = await parsed(req, res, changeEmailRequestSchema);
      if (!input) return;
      const result = emailChange.request(sessionId, input, client);
      // Not "done": the address has not changed yet.
      if (!refused(res, result)) json(res, 200, { status: "sent" });
      return;
    }

    if (route === "GET /api/identity/me/devices") return json(res, 200, { devices: account.devices(personId, sessionId) });
    if (route === "POST /api/identity/me/devices/sign-out-others") {
      const ended = account.signOutOthers(personId, sessionId, client);
      json(res, 200, { ended });
      return changed("sessions");
    }
    const device = method === "DELETE" ? DEVICE.exec(path) : null;
    if (device) {
      if (!account.endDevice(personId, device[1]!, client)) return void refused(res, { status: "missing" });
      json(res, 200, { ok: true });
      return changed("sessions");
    }

    if (route === "GET /api/identity/me/tokens") return json(res, 200, { tokens: scriptTokens.list(personId) });
    if (route === "POST /api/identity/me/tokens") {
      const input = await parsed(req, res, createTokenRequestSchema);
      if (!input) return;
      const result = scriptTokens.create(sessionId, input, client);
      if (refused(res, result) || result.status !== "done") return;
      json(res, 200, { token: result.token, info: result.info });
      return changed("tokens");
    }
    const token = method === "DELETE" ? TOKEN.exec(path) : null;
    if (token) {
      if (!scriptTokens.revoke(personId, token[1]!, client)) return void refused(res, { status: "missing" });
      json(res, 200, { ok: true });
      return changed("tokens");
    }
    return PASS;
  };
}
