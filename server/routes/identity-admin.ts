// What an administrator does with people, profiles, the server's rules, its mail server and the audit. The gate keeps
// script tokens out; each action here reads the permission of the actor's profile as it is now, and asks for the
// reauthentication the catalogue of sensitive actions demands.
import type { Permission } from "../../shared/identity/permissions.ts";
import {
  auditFilterSchema, auditQuerySchema, inviteRequestSchema, personPatchSchema, policyPatchSchema, profileInputSchema, profilePatchSchema, smtpSettingsSchema,
} from "../../shared/identity/types.ts";
import type { SensitiveAction } from "../../shared/identity/sensitive-actions.ts";
import type { Client } from "../identity/attempts.ts";
import { isOwner } from "../identity/people.ts";
import { parsed, refused } from "../identity/replies.ts";
import type { IdentityServices } from "../identity/service.ts";
import { SmtpConfigError } from "../identity/smtp-config.ts";
import { PASS, type RouteContext, type RouteHandler } from "./pass.ts";

const INVITE = /^\/api\/identity\/invites\/([\w-]{1,64})(\/resend)?$/;
const PROFILE = /^\/api\/identity\/profiles\/([\w-]{1,64})$/;
const PERSON = /^\/api\/identity\/people\/([\w-]{1,64})(?:\/(require-password-change|reset-link|sign-out|unlock))?$/;

export function createAdminIdentityRoutes(
  services: IdentityServices,
  clientOf: (ctx: RouteContext) => Client,
  changed: (reason: string) => void,
): RouteHandler {
  const { administration, onboarding, recovery, unlock, sensitive, person, may } = services;

  return async (ctx) => {
    const { req, res, path, method, auth, json } = ctx;
    const ours = /^\/api\/identity\/(?:people|invites|profiles|policy|smtp|audit)(?:\/|$)/.test(path);
    if (!ours) return PASS;
    const actorId = auth.kind === "session" && !auth.session.token ? auth.session.userId! : null;
    const actor = actorId ? person(actorId) : null;
    if (auth.kind !== "session" || !actorId || !actor) return void refused(res, { status: "forbidden" });
    const client = clientOf(ctx);
    const route = `${method} ${path}`;
    /** False when the refusal was answered: the actor holds none of these now. */
    const holding = (...needed: Permission[]) => {
      if (needed.some((permission) => may(actorId, permission))) return true;
      refused(res, { status: "permission", permission: needed[0] });
      return false;
    };
    const area = path.split("/")[3];
    if (area === "people" || area === "invites") {
      if (!holding("people.manage")) return;
    } else if (area === "policy" || area === "smtp") {
      if (!holding("security.manage")) return;
    } else if (area === "audit") {
      if (!holding("audit.view")) return;
    } else if (area === "profiles") {
      if (!holding(...(method === "GET" ? (["people.manage", "profiles.manage"] as const) : (["profiles.manage"] as const)))) return;
    }
    /** False when the refusal was answered. */
    const allowed = (action: SensitiveAction) => !refused(res, sensitive(auth.session.id, action));

    if (route === "GET /api/identity/people") return json(res, 200, { people: administration.people(actorId) });
    if (route === "GET /api/identity/profiles") return json(res, 200, { profiles: administration.profiles(actorId) });
    if (route === "POST /api/identity/profiles") {
      if (!allowed("profile.create")) return;
      const input = await parsed(req, res, profileInputSchema);
      if (!input) return;
      const result = administration.createProfile(actorId, input, client);
      if (refused(res, result) || result.status !== "done") return;
      json(res, 200, { profile: result.profile });
      return changed("profiles");
    }
    const profile = PROFILE.exec(path);
    if (profile && method === "PATCH") {
      if (!allowed("profile.change")) return;
      const input = await parsed(req, res, profilePatchSchema);
      if (!input) return;
      const result = administration.changeProfile(actorId, profile[1]!, input, client);
      if (refused(res, result) || result.status !== "done") return;
      json(res, 200, { profile: result.profile });
      return changed("profiles");
    }
    if (profile && method === "DELETE") {
      if (!allowed("profile.delete")) return;
      const result = administration.deleteProfile(actorId, profile[1]!, client);
      if (refused(res, result)) return;
      json(res, 200, { ok: true });
      return changed("profiles");
    }
    if (route === "GET /api/identity/policy") return json(res, 200, administration.policy());
    if (route === "GET /api/identity/audit") {
      const query = auditQuerySchema.safeParse(Object.fromEntries(ctx.url.searchParams));
      if (!query.success) return void refused(res, { status: "invalid" });
      return json(res, 200, administration.audit(query.data));
    }
    if (route === "GET /api/identity/audit/people") return json(res, 200, { people: administration.auditPeople() });
    if (route === "POST /api/identity/audit/export") {
      const filter = await parsed(req, res, auditFilterSchema);
      if (!filter) return;
      const csv = administration.exportAudit(actorId, filter, client);
      res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="dmzbot-audit.csv"', "cache-control": "no-store" });
      return void res.end(csv);
    }
    if (route === "GET /api/identity/smtp") return json(res, 200, administration.smtp());

    if (route === "POST /api/identity/invites") {
      if (!allowed("person.invite")) return;
      const input = await parsed(req, res, inviteRequestSchema);
      if (!input) return;
      const result = onboarding.invite(actorId, { email: input.email, profileId: input.profileId }, client);
      if (refused(res, result) || result.status !== "done") return;
      json(res, 200, { id: result.id, link: result.link });
      return changed("people");
    }
    const invite = INVITE.exec(path);
    if (invite && method === "POST" && invite[2]) {
      if (!allowed("person.invite")) return;
      const result = onboarding.resendInvite(actorId, invite[1]!, client);
      if (refused(res, result) || result.status !== "done") return;
      json(res, 200, { id: result.id, link: result.link });
      return changed("people");
    }
    if (invite && method === "DELETE" && !invite[2]) {
      const result = onboarding.cancelInvite(actorId, invite[1]!, client);
      if (refused(res, result)) return;
      json(res, 200, { ok: true });
      return changed("people");
    }

    const target = PERSON.exec(path);
    if (target) {
      const [, id = "", action] = target;
      const about = person(id);
      if (!about) return void refused(res, { status: "missing" });
      // Security: no route of an administrator reaches the owner.
      const reachable = () => (isOwner(about) ? !refused(res, { status: "owner" }) : true);
      if (method === "PATCH" && !action) {
        if (!allowed("person.change") || !reachable()) return;
        const input = await parsed(req, res, personPatchSchema);
        if (!input) return;
        const result = administration.change(actorId, id, input, client);
        if (refused(res, result) || result.status !== "done") return;
        json(res, 200, { person: result.person });
        return changed("people");
      }
      if (method !== "POST" || !action) return PASS;
      if (action === "require-password-change") {
        if (!allowed("person.require-password-change") || !reachable()) return;
        const result = recovery.requirePasswordChange(actorId, id, client);
        if (refused(res, result)) return;
        json(res, 200, { ok: true });
        return changed("people");
      }
      if (action === "reset-link") {
        if (!allowed("person.reset-link") || !reachable()) return;
        const result = await recovery.adminReset(actorId, id, client);
        if (refused(res, result) || result.status !== "done") return;
        return json(res, 200, { link: result.link });
      }
      if (action === "sign-out") {
        if (!allowed("person.sign-out") || !reachable()) return;
        const result = administration.signOut(actorId, id, client);
        if (refused(res, result) || result.status !== "done") return;
        json(res, 200, { ok: true, ended: result.ended });
        return changed("sessions");
      }
      if (!reachable()) return;
      const unlocked = unlock.byAdmin(actorId, id, client);
      if (unlocked !== "done") return void refused(res, { status: unlocked });
      json(res, 200, { ok: true });
      return changed("people");
    }

    if (route === "PATCH /api/identity/policy") {
      if (!allowed("policy.change")) return;
      const input = await parsed(req, res, policyPatchSchema);
      if (!input) return;
      const result = administration.setPolicy(actorId, input, client);
      if (refused(res, result) || result.status !== "done") return;
      json(res, 200, result.policy);
      return changed("policy");
    }
    if (route === "PUT /api/identity/smtp") {
      if (!allowed("smtp.change")) return;
      const input = await parsed(req, res, smtpSettingsSchema);
      if (!input) return;
      let result: ReturnType<typeof administration.setSmtp>;
      try {
        result = administration.setSmtp(actorId, input, client);
      } catch (error) {
        // Its messages name the field, never what was typed.
        if (error instanceof SmtpConfigError) return void refused(res, { status: "invalid", detail: error.message });
        throw error;
      }
      if (refused(res, result) || result.status !== "done") return;
      json(res, 200, result.smtp);
      return changed("smtp");
    }
    if (route === "POST /api/identity/smtp/test") {
      const result = await administration.testSmtp(actorId);
      if (!refused(res, result)) json(res, 200, result);
      return;
    }
    return PASS;
  };
}
