// The identity routes that answer without a session (server/identity/route-permissions.ts). They run before the gate, so a
// stale cookie does not keep anyone from entering, recovering or accepting an invitation.
import type { IncomingMessage, ServerResponse } from "node:http";

import {
  acceptInviteRequestSchema, codeRequestSchema, completeRecoveryRequestSchema, linkRequestSchema, recoveryRequestSchema,
  resendRequestSchema, setupCodeRequestSchema, setupRequestSchema, setupSmtpRequestSchema, signInRequestSchema,
} from "../../shared/identity/types.ts";
import { json } from "../harness/http.ts";
import type { Client } from "../identity/attempts.ts";
import { DEVICE_COOKIE_MAX_AGE_SECONDS } from "../identity/devices.ts";
import { deviceCookie, PUBLIC_BODY_LIMIT, sessionCookie } from "../identity/http-guard.ts";
import type { PublicIdentityPost } from "../identity/route-permissions.ts";
import { parsed, refused } from "../identity/replies.ts";
import type { IdentityServices } from "../identity/service.ts";
import type { NewSession } from "../identity/sessions.ts";
import { SmtpConfigError } from "../identity/smtp-config.ts";

/** Sets the cookies of a new entry and says so. */
function entered(res: ServerResponse, result: { session: NewSession; deviceToken: string }): void {
  res.setHeader("set-cookie", [
    sessionCookie(result.session.token, Math.round((result.session.maxExpiresAt - Date.now()) / 1000)),
    deviceCookie(result.deviceToken, DEVICE_COOKIE_MAX_AGE_SECONDS),
  ]);
  json(res, 200, { status: "done" });
}

/** `arrived`: an invited person came in, told once they were answered; it never throws. */
export function createPublicIdentityRoutes(services: IdentityServices, changed: (reason: string) => void, arrived: (personId: string) => void) {
  const { signIn, onboarding, recovery, unlock, emailChange } = services;

  return async (req: IncomingMessage, res: ServerResponse, path: PublicIdentityPost, client: Client): Promise<void> => {
    const body = <T>(schema: Parameters<typeof parsed<T>>[2]) => parsed(req, res, schema, PUBLIC_BODY_LIMIT);
    switch (path) {
      case "/api/identity/sign-in": {
        const input = await body(signInRequestSchema);
        if (!input) return;
        const result = await signIn.signIn(input, client);
        if (refused(res, result, { refused: 401 })) return;
        if (result.status === "done") return entered(res, result);
        if (result.status !== "code") return;
        res.setHeader("set-cookie", deviceCookie(result.deviceToken, DEVICE_COOKIE_MAX_AGE_SECONDS));
        return json(res, 200, { status: "code", challengeId: result.challengeId, email: result.email });
      }
      case "/api/identity/sign-in/code": {
        const input = await body(codeRequestSchema);
        if (!input) return;
        const result = signIn.code(input, client);
        if (refused(res, result, { refused: 401 })) return;
        if (result.status === "done") entered(res, result);
        return;
      }
      case "/api/identity/sign-in/code/resend": {
        const input = await body(resendRequestSchema);
        if (!input) return;
        const result = await signIn.resend(input.challengeId, client);
        if (!refused(res, result)) json(res, 200, result);
        return;
      }
      case "/api/identity/links/check": {
        const input = await body(linkRequestSchema);
        if (!input) return;
        const result = onboarding.checkLink(input.token, client);
        if (!refused(res, result) && result.status === "done") json(res, 200, { kind: result.kind, email: result.email, serverName: result.serverName });
        return;
      }
      case "/api/identity/invites/accept": {
        const input = await body(acceptInviteRequestSchema);
        if (!input) return;
        const result = await onboarding.acceptInvite(input, client);
        if (refused(res, result) || result.status !== "done") return;
        entered(res, result);
        changed("people");
        return arrived(result.personId);
      }
      case "/api/identity/recovery": {
        const input = await body(recoveryRequestSchema);
        if (!input) return;
        const result = recovery.request(input, client);
        if (!refused(res, result)) json(res, 200, result);
        return;
      }
      case "/api/identity/recovery/complete": {
        const input = await body(completeRecoveryRequestSchema);
        if (!input) return;
        const result = await recovery.complete(input, client);
        if (refused(res, result, { refused: 400 })) return;
        json(res, 200, result);
        return changed("sessions");
      }
      case "/api/identity/unlock": {
        const input = await body(linkRequestSchema);
        if (!input) return;
        const result = unlock.unlock(input, client);
        if (refused(res, result, { refused: 400 })) return;
        json(res, 200, result);
        return changed("people");
      }
      case "/api/identity/email/confirm": {
        const input = await body(linkRequestSchema);
        if (!input) return;
        const result = emailChange.confirm(input, client);
        if (refused(res, result)) return;
        json(res, 200, result);
        return changed("people");
      }
      case "/api/identity/setup": {
        const input = await body(setupRequestSchema);
        if (!input) return;
        const result = await onboarding.setup(input, client);
        if (!refused(res, result)) json(res, 200, result);
        return;
      }
      case "/api/identity/setup/smtp": {
        const input = await body(setupSmtpRequestSchema);
        if (!input) return;
        try {
          const result = await onboarding.setupSmtp(input, client);
          if (!refused(res, result)) json(res, 200, result);
        } catch (error) {
          // Its messages name the field, never what was typed.
          if (!(error instanceof SmtpConfigError)) throw error;
          refused(res, { status: "invalid", detail: error.message });
        }
        return;
      }
      case "/api/identity/setup/code": {
        const input = await body(setupCodeRequestSchema);
        if (!input) return;
        const result = onboarding.setupCode(input, client);
        if (refused(res, result, { refused: 401 }) || result.status !== "done") return;
        entered(res, result);
        return changed("people");
      }
    }
  };
}
