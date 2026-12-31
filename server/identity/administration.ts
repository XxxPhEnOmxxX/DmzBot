// What an administrator manages: the people, the server's rules and its mail server. The owner is out of reach of all
// of it. The caller has already asked for the reauthentication an action needs.
import { personKeyOf } from "../person-key.ts";
import type { AuditPage, AuditQuery, PersonInfo, PersonPatch, PolicyPatch, PolicyResponse, ProfileInfo, ProfileInputRequest, ProfilePatchRequest, SmtpResponse, SmtpSettingsInput } from "../../shared/identity/types.ts";
import { loadConfig } from "../config.ts";
import { appendAudit, readAudit, type AuditEntry } from "./audit.ts";
import { createAttempts, type Client, type IdentityContext } from "./attempts.ts";
import { withTransaction } from "./db.ts";
import { ipPrefix } from "./devices.ts";
import { renderMail } from "./mail-templates.ts";
import { asciiDomain, inviteDomain } from "./onboarding.ts";
import { authorityOf, mayActOn, mayAssign, mayEdit, peopleWith } from "./delegation.ts";
import { changePerson, getPerson, isOwner, PeopleError, refusalOn, revokeScriptTokens, type PeopleRefusal } from "./people.ts";
import { changeProfile, createProfile, deleteProfile, getProfile, listProfiles, ProfileError, type ProfileRefusal } from "./profiles.ts";
import { endPersonSessions } from "./sessions.ts";
import { describeSmtp, saveSmtp } from "./smtp-config.ts";
import { checkThrottle } from "./throttle.ts";

export function createAdministration(context: IdentityContext, env: NodeJS.ProcessEnv) {
  const { db, now, serverName, language, send, audit } = createAttempts(context);

  const info = (id: string, viewer: string): PersonInfo => {
    const row = db.prepare(`SELECT id, email, name, profile_id AS profileId, state, mfa_exception AS mfaException, must_change_password AS mustChange, last_sign_in_at AS lastSignInAt
      FROM people WHERE id = ?`).get(id)!;
    const email = String(row.email);
    return {
      id, email, name: String(row.name),
      profile: profileRef(row.profileId as string | null), manageable: viewer === "cli" || mayActOn(authorityOf(db, viewer), id, row.profileId ? getProfile(db, row.profileId as string) : null),
      state: row.state as PersonInfo["state"], mfaException: row.mfaException as PersonInfo["mfaException"],
      // No real origin is "account-view", so only the account's own counter answers.
      locked: !checkThrottle(db, { account: email, origin: "account-view" }, now()).allowed,
      mustChangePassword: row.mustChange === 1,
      lastSignInAt: row.lastSignInAt === null ? null : Number(row.lastSignInAt),
    };
  };

  const inviteUntil = (id: string): number | undefined => {
    const until = db.prepare("SELECT max(expires_at) AS until FROM links WHERE person_id = ? AND kind = 'invite' AND used_at IS NULL").get(id)!.until;
    return until === null ? undefined : Number(until);
  };

  const profileRef = (profileId: string | null): PersonInfo["profile"] => {
    const profile = profileId ? getProfile(db, profileId) : null;
    return profile ? { id: profile.id, kind: profile.kind, name: profile.name } : null;
  };
  const policy = (): PolicyResponse => ({ inviteDomain: inviteDomain(db) });
  const listeners = new Set<(personIds: string[]) => void>();
  const personListeners = new Set<(personIds: string[]) => void>();
  const holders = (profileId: string): string[] => db.prepare("SELECT id FROM people WHERE profile_id = ?").all(profileId).map((row) => String(row.id));
  const profileInfo = (profile: ReturnType<typeof getProfile> & {}, people: number, viewer: string): ProfileInfo => {
    const by = authorityOf(db, viewer);
    return {
      id: profile.id, kind: profile.kind, name: profile.name, requiresCode: profile.requiresCode, permissions: [...profile.permissions],
      people, updatedAt: profile.updatedAt,
      editable: profile.kind !== "owner" && mayEdit(by, profile, profile.permissions), assignable: mayAssign(by, profile),
    };
  };
  const profileOutcome = <T>(run: () => T): { status: "done"; value: T } | { status: ProfileRefusal; count?: number } => {
    try {
      return { status: "done", value: run() };
    } catch (error) {
      if (error instanceof ProfileError) return { status: error.code, ...(error.count !== undefined ? { count: error.count } : {}) };
      throw error;
    }
  };
  const smtp = (): SmtpResponse => ({ ...describeSmtp(env, loadConfig().smtp), ...context.mail.status() });

  const otherManagers = (actorId: string) => peopleWith(db, "security.manage", actorId);

  return {
    people: (viewer: string): PersonInfo[] => db.prepare("SELECT id FROM people ORDER BY rowid").all().map((row) => {
      const person = info(String(row.id), viewer), until = person.state === "invited" ? inviteUntil(person.id) : undefined;
      return { ...person, key: personKeyOf(person.id), ...(until !== undefined && { inviteUntil: until }) };
    }),

    /** The profiles to give, edit or read; the Owner's is not among them. */
    profiles: (viewer: string): ProfileInfo[] => listProfiles(db).filter((profile) => profile.kind !== "owner").map((profile) => profileInfo(profile, profile.people, viewer)),

    createProfile(actor: string, input: ProfileInputRequest, client: Client) {
      const result = profileOutcome(() => createProfile(db, actor, { ...input, permissions: input.permissions }, now(), ipPrefix(client.origin) ?? undefined));
      return result.status === "done" ? { status: "done" as const, profile: profileInfo(result.value, 0, actor) } : result;
    },

    changeProfile(actor: string, id: string, input: ProfilePatchRequest, client: Client) {
      const result = profileOutcome(() => changeProfile(db, actor, id, input, now(), ipPrefix(client.origin) ?? undefined));
      if (result.status !== "done") return result;
      for (const listener of listeners) listener(holders(id));
      return { status: "done" as const, profile: profileInfo(result.value, holders(id).length, actor) };
    },

    deleteProfile(actor: string, id: string, client: Client) {
      const result = profileOutcome(() => deleteProfile(db, actor, id, now(), ipPrefix(client.origin) ?? undefined));
      return result.status === "done" ? { status: "done" as const } : result;
    },

    /** A line for something that happened outside identity.db, such as a paused routine. */
    recordAudit(entry: AuditEntry): void {
      withTransaction(db, () => appendAudit(db, entry, now()));
    },

    /** Told when an administrator changes a person: their profile, or whether they are active. */
    onPersonChanged(listener: (personIds: string[]) => void): () => void {
      personListeners.add(listener);
      return () => personListeners.delete(listener);
    },

    /** Told, with the people on it, when a profile's permissions or code rule changed. */
    onPermissionsChanged(listener: (personIds: string[]) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** Who the audit filter offers: id and name only. */
    auditPeople: (): { id: string; name: string }[] => db.prepare("SELECT id, name, email FROM people ORDER BY rowid").all()
      .map((row) => ({ id: String(row.id), name: String(row.name) || String(row.email) })),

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
        changePerson(db, adminId, personId, patch, now(), ipPrefix(client.origin) ?? undefined);
        for (const listener of personListeners) listener([personId]);
        return { status: "done", person: info(personId, adminId) };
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
        revokeScriptTokens(db, personId, now());
        audit("sessions.ended", personId, client, adminId);
        return { status: "done" as const, ended };
      });
    },

    setPolicy(adminId: string, patch: PolicyPatch, client: Client): { status: "done"; policy: PolicyResponse } | { status: "domain" } {
      const domain = patch.inviteDomain ? asciiDomain(patch.inviteDomain) : null;
      if (patch.inviteDomain && (!domain || !domain.includes("."))) return { status: "domain" };
      const save = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
      withTransaction(db, () => {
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
      const message = renderMail("smtp-changed", admin.language || language?.(), { name: admin.name, serverName: serverName(), other: admin.email });
      const sent = await context.mail.send({ kind: "smtp-changed", to: admin.email, ...message });
      return sent.ok ? { status: "done" } : { status: "mail", detail: sent.error };
    },
  };
}
