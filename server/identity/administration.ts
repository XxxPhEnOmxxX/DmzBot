// What an administrator manages: the people, the server's rules and its mail server. The owner is out of reach of all
// of it. The caller has already asked for the reauthentication an action needs.
import type { AuditPage, AuditQuery, PersonInfo, PersonPatch, PolicyPatch, PolicyResponse, SmtpResponse, SmtpSettingsInput } from "../../shared/identity/types.ts";
import { loadConfig } from "../config.ts";
import { readAudit } from "./audit.ts";
import { createAttempts, type Client, type IdentityContext } from "./attempts.ts";
import { withTransaction } from "./db.ts";
import { ipPrefix } from "./devices.ts";
import { mfaForMembers } from "./mfa-policy.ts";
import { renderMail } from "./mail-templates.ts";
import { asciiDomain, inviteDomain } from "./onboarding.ts";
import { peopleWith } from "./delegation.ts";
import { changePerson, getPerson, isOwner, legacyRole, PeopleError, refusalOn, type PeopleRefusal } from "./people.ts";
import { endPersonSessions } from "./sessions.ts";
import { describeSmtp, saveSmtp } from "./smtp-config.ts";
import { checkThrottle } from "./throttle.ts";

export function createAdministration(context: IdentityContext, env: NodeJS.ProcessEnv) {
  const { db, now, serverName, send, audit } = createAttempts(context);

  const info = (id: string): PersonInfo => {
    const row = db.prepare(`SELECT id, email, name, profile_id AS profileId, state, mfa_exception AS mfaException, must_change_password AS mustChange, last_sign_in_at AS lastSignInAt
      FROM people WHERE id = ?`).get(id)!;
    const email = String(row.email);
    return {
      id, email, name: String(row.name),
      role: legacyRole({ profileId: row.profileId as string | null }), state: row.state as PersonInfo["state"], mfaException: row.mfaException as PersonInfo["mfaException"],
      // No real origin is "account-view", so only the account's own counter answers.
      locked: !checkThrottle(db, { account: email, origin: "account-view" }, now()).allowed,
      mustChangePassword: row.mustChange === 1,
      lastSignInAt: row.lastSignInAt === null ? null : Number(row.lastSignInAt),
    };
  };

  const policy = (): PolicyResponse => ({ mfaForMembers: mfaForMembers(db), inviteDomain: inviteDomain(db) });
  const smtp = (): SmtpResponse => ({ ...describeSmtp(env, loadConfig().smtp), ...context.mail.status() });

  const otherManagers = (actorId: string) => peopleWith(db, "security.manage", actorId);

  return {
    people: (): PersonInfo[] => db.prepare("SELECT id FROM people ORDER BY rowid").all().map((row) => info(String(row.id))),
    policy,
    smtp,

    /** One page of the audit, with the names of the people its lines mention. */
    audit(query: AuditQuery): AuditPage {
      const { events, nextBefore } = readAudit(db, query);
      const names = new Map<string, string | null>();
      const nameOf = (id: string | null): string | null => {
        if (id === null) return null;
        if (!names.has(id)) names.set(id, (db.prepare("SELECT name FROM people WHERE id = ?").get(id)?.name as string | undefined) ?? null);
        return names.get(id)!;
      };
      return { events: events.map((line) => ({ ...line, actorName: nameOf(line.actor), targetName: nameOf(line.target) })), nextBefore };
    },

    change(adminId: string, personId: string, patch: PersonPatch, client: Client): { status: "done"; person: PersonInfo } | { status: PeopleRefusal } {
      try {
        const { role, ...rest } = patch;
        // The factory profiles carry the ids of the old roles; the profile routes replace this in task 5.
        changePerson(db, adminId, personId, { ...rest, ...(role ? { profileId: role } : {}) }, now(), ipPrefix(client.origin) ?? undefined);
        return { status: "done", person: info(personId) };
      } catch (error) {
        if (error instanceof PeopleError) return { status: error.code };
        throw error;
      }
    },

    signOut(adminId: string, personId: string, client: Client): { status: "done"; ended: number } | { status: "missing" | "owner" | "above" | "self" } {
      return withTransaction(db, () => {
        const person = getPerson(db, personId);
        if (!person) return { status: "missing" as const };
        if (isOwner(person)) return { status: "owner" as const };
        const refusal = refusalOn(db, adminId, personId);
        if (refusal === "above" || refusal === "self") return { status: refusal };
        const ended = endPersonSessions(db, personId, "session_revoked", now());
        audit("sessions.ended", personId, client, adminId);
        return { status: "done" as const, ended };
      });
    },

    setPolicy(adminId: string, patch: PolicyPatch, client: Client): { status: "done"; policy: PolicyResponse } | { status: "domain" } {
      const domain = patch.inviteDomain ? asciiDomain(patch.inviteDomain) : null;
      if (patch.inviteDomain && (!domain || !domain.includes("."))) return { status: "domain" };
      const save = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
      withTransaction(db, () => {
        if (patch.mfaForMembers !== undefined) db.prepare("UPDATE profiles SET requires_code = ?, updated_at = ? WHERE id = 'member'").run(patch.mfaForMembers ? 1 : 0, now());
        if (patch.inviteDomain !== undefined) {
          if (domain) save.run("invite_domain", domain);
          else db.prepare("DELETE FROM settings WHERE key = 'invite_domain'").run();
        }
        audit("policy.changed", undefined, client, adminId);
      });
      return { status: "done", policy: policy() };
    },

    setSmtp(adminId: string, input: SmtpSettingsInput, client: Client): { status: "done"; smtp: SmtpResponse } | { status: "env" } {
      if (describeSmtp(env, loadConfig().smtp).source === "env") return { status: "env" };
      saveSmtp(input);
      audit("smtp.changed", undefined, client, adminId);
      const admin = getPerson(db, adminId)!;
      for (const other of otherManagers(adminId)) send("smtp-changed", other, { other: admin.email });
      return { status: "done", smtp: smtp() };
    },

    /** Mails the administrator, and says what the mail server answered. */
    async testSmtp(adminId: string): Promise<{ status: "done" } | { status: "mail"; detail: string }> {
      const admin = getPerson(db, adminId)!;
      const message = renderMail("smtp-changed", admin.language, { name: admin.name, serverName: serverName(), other: admin.email });
      const sent = await context.mail.send({ kind: "smtp-changed", to: admin.email, ...message });
      return sent.ok ? { status: "done" } : { status: "mail", detail: sent.error };
    },
  };
}
