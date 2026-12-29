// How an account comes to be: the owner's first setup, from the link `dmzbot owner create` printed, and the invitations
// an administrator sends.
import { domainToASCII } from "node:url";

import type { AcceptInviteRequest, Arrival, SetupRequest, SmtpResponse, SmtpSettingsInput } from "../../shared/identity/types.ts";
import { loadConfig } from "../config.ts";
import type { ArrivalRefusal, Arrivals } from "./arrivals.ts";
import { appendAudit } from "./audit.ts";
import { createAttempts, type Client, type IdentityContext, type Throttled } from "./attempts.ts";
import { createChallenge, verifyChallenge } from "./challenges.ts";
import { withTransaction } from "./db.ts";
import { deviceHash, deviceToken, ipPrefix, rememberDevice } from "./devices.ts";
import { proveEmail } from "./email-proofs.ts";
import { checkLink, consumeLink, issueLink, linkUrl, type Link } from "./links.ts";
import { maskEmail } from "./mail.ts";
import { renderMail } from "./mail-templates.ts";
import { mfaRequirement } from "./mfa-policy.ts";
import { hashPassword, PasswordQueueFull, passwordRefusal, type PasswordRefusal } from "./password.ts";
import { authorityOf, mayActOn, mayAssign } from "./delegation.ts";
import { createPerson, findPerson, getPerson, isOwner, normalizeEmail, refusalOn, setLanguage, type Person } from "./people.ts";
import { getProfile } from "./profiles.ts";
import { createSession, type NewSession } from "./sessions.ts";
import { describeSmtp, saveSmtp } from "./smtp-config.ts";
import { checkThrottle, recordFailure } from "./throttle.ts";

type Entered = { status: "done"; session: NewSession; deviceToken: string };
type Weak = { status: "password"; reason: PasswordRefusal };
type Busy = { status: "busy"; retryAfterSeconds: number };
type Link400 = { status: "link" };

/** The domain invitations are held to, in ASCII and lowercase, or null when any domain will do. */
export const inviteDomain = (db: IdentityContext["db"]): string | null =>
  (db.prepare("SELECT value FROM settings WHERE key = 'invite_domain'").get()?.value as string | undefined) ?? null;
export const asciiDomain = (domain: string): string => domainToASCII(domain.trim().toLowerCase());

export function createOnboarding(context: IdentityContext, env: NodeJS.ProcessEnv, arrivals: Pick<Arrivals, "check" | "keep">) {
  const { db, now, publicUrl, serverName, language, sendWaited, originThrottle, audit, failed } = createAttempts(context);

  const smtp = (): Pick<SmtpResponse, "configured" | "source" | "settings"> => describeSmtp(env, loadConfig().smtp);

  const setPassword = (personId: string, hash: string) =>
    db.prepare("INSERT INTO passwords (person_id, hash, changed_at) VALUES (?, ?, ?) ON CONFLICT(person_id) DO UPDATE SET hash = excluded.hash, changed_at = excluded.changed_at")
      .run(personId, hash, now());

  const weak = (password: string, email: string, name: string): Weak | null => {
    const reason = passwordRefusal(password, { email, name, serverName: serverName() });
    return reason ? { status: "password", reason } : null;
  };

  const hashed = async (password: string): Promise<string | Busy> => {
    try {
      return await hashPassword(password);
    } catch (error) {
      if (error instanceof PasswordQueueFull) return { status: "busy", retryAfterSeconds: error.retryAfterSeconds };
      throw error;
    }
  };

  const enter = (person: Person, client: Client, verified: boolean): Entered => {
    const token = deviceToken(client.deviceToken);
    const device = rememberDevice(db, { personId: person.id, token, userAgent: client.userAgent, origin: client.origin }, now());
    return { status: "done", session: createSession(db, { person, deviceId: device.id, verified, ipPrefix: device.ipPrefix }, now()), deviceToken: token };
  };

  /** The pending owner a setup token stands for. A dead token counts against who sent it. */
  const settingUp = (token: string, client: Client): Person | null => {
    const link = checkLink(db, token, "setup", now());
    const person = link ? getPerson(db, link.personId) : null;
    if (person && isOwner(person) && person.state === "invited") return person;
    recordFailure(db, { origin: client.origin }, now());
    return null;
  };

  /** A link an invitation still stands on: its maker, when a person, must still be active, still manage people and
   * still be able to give the profile. Read at the moment of use. */
  const invited = (link: Link | null): Person | null => {
    const person = link ? getPerson(db, link.personId) : null;
    if (!link || person?.state !== "invited" || isOwner(person)) return null;
    if (link.createdBy !== "cli") {
      const maker = authorityOf(db, link.createdBy);
      const profile = person.profileId ? getProfile(db, person.profileId) : null;
      if (getPerson(db, link.createdBy)?.state !== "active" || !profile) return null;
      if (!maker.unlimited && !maker.permissions.has("people.manage")) return null;
      if (!mayAssign(maker, profile)) return null;
    }
    return person;
  };

  /** Whoever holds an invitation link can create the account in the person's place, so the administrator gets it only
   * when the mail could not be sent. The address on the link is where it went, and only there: once the administrator
   * has it, opening it proves nothing about the mailbox. */
  const mailInvite = async (adminId: string, person: Person, client: Client) => {
    const admin = getPerson(db, adminId)!;
    const link = withTransaction(db, () => {
      audit("invite.sent", person.id, client, adminId);
      return issueLink(db, { kind: "invite", personId: person.id, createdBy: adminId, newEmail: person.email }, now());
    });
    const url = linkUrl(publicUrl, "invite", link.token);
    const sent = await sendWaited("invite", person, { link: url, other: admin.name || admin.email }, link.expiresAt);
    if (!sent) db.prepare("UPDATE links SET new_email = NULL WHERE id = ?").run(link.id);
    return { status: "done" as const, id: person.id, ...(sent ? {} : { link: url }) };
  };

  return {
    /** What a link is for, without using it up. */
    checkLink(token: string, client: Client) {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      for (const kind of ["setup", "invite", "reset", "unlock", "email-confirm"] as const) {
        const link = checkLink(db, token, kind, now());
        const person = link ? getPerson(db, link.personId) : null;
        if (link && person) return { status: "done" as const, kind, email: maskEmail(link.newEmail ?? person.email), serverName: serverName() };
      }
      recordFailure(db, { origin: client.origin }, now());
      return { status: "link" as const };
    },

    async setup(input: SetupRequest, client: Client): Promise<Throttled | Busy | Weak | Link400 | { status: "smtp"; email: string; smtp: ReturnType<typeof smtp> }> {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      const person = settingUp(input.token, client);
      if (!person) return { status: "link" };
      const refusal = weak(input.password, person.email, input.name);
      if (refusal) return refusal;
      const hash = await hashed(input.password);
      if (typeof hash !== "string") return hash;
      const saved = withTransaction(db, () => {
        if (!settingUp(input.token, client)) return false;
        setPassword(person.id, hash);
        db.prepare("UPDATE people SET name = ?, updated_at = ? WHERE id = ?").run(input.name, now(), person.id);
        if (input.language) setLanguage(db, person.id, input.language);
        audit("setup.password", person.id, client, person.id);
        return true;
      });
      return saved ? { status: "smtp", email: maskEmail(person.email), smtp: smtp() } : { status: "link" };
    },

    /** Saves the mail server, unless the environment names it, and proves it by mailing the owner a code. */
    async setupSmtp(input: { token: string; smtp?: SmtpSettingsInput }, client: Client): Promise<Throttled | Link400 | { status: "code"; email: string } | { status: "mail"; detail: string }> {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      const person = settingUp(input.token, client);
      if (!person || !db.prepare("SELECT 1 FROM passwords WHERE person_id = ?").get(person.id)) return { status: "link" };
      if (input.smtp && smtp().source !== "env") {
        saveSmtp(input.smtp);
        audit("smtp.changed", person.id, client, person.id);
      }
      const challenge = createChallenge(db, { personId: person.id, purpose: "setup", deviceHash: deviceHash(input.token) }, now());
      const message = renderMail("code", person.language || language?.(), { name: person.name, serverName: serverName(), code: challenge.code });
      const sent = await context.mail.send({ kind: "code", to: person.email, ...message, expiresAt: challenge.expiresAt });
      if (!sent.ok) return { status: "mail", detail: sent.error };
      withTransaction(db, () => audit("code.sent", person.id, client, person.id));
      return { status: "code", email: maskEmail(person.email) };
    },

    setupCode(input: { token: string; code: string }, client: Client): Throttled | Link400 | { status: "refused" | "expired" } | Entered {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      const person = settingUp(input.token, client);
      if (!person) return { status: "link" };
      if (!checkThrottle(db, { account: person.email, origin: client.origin }, now()).allowed) return { status: "refused" };
      const asked = db.prepare("SELECT id FROM challenges WHERE person_id = ? AND purpose = 'setup' AND used_at IS NULL").get(person.id);
      if (!asked) return { status: "expired" };
      const { answer, after } = withTransaction(db, () => {
        const answer = verifyChallenge(db, { id: String(asked.id), code: input.code, deviceHash: deviceHash(input.token), purpose: "setup" }, now());
        if (answer.status === "ok") {
          audit("code.accepted", person.id, client, person.id);
          proveEmail(db, person.id, "code", now());
        }
        const after = answer.status === "wrong" ? failed("code.refused", person.email, person, client) : undefined;
        return { answer, after };
      });
      after?.();
      if (answer.status === "gone") return { status: "expired" };
      if (answer.status === "wrong") return { status: "refused" };
      return withTransaction(db, () => {
        if (!consumeLink(db, input.token, "setup", now())) return { status: "link" as const };
        db.prepare("UPDATE people SET state = 'active', updated_at = ? WHERE id = ?").run(now(), person.id);
        audit("setup.done", person.id, client, person.id);
        return enter(getPerson(db, person.id)!, client, true);
      });
    },

    /** Inviting a pending address again renews its invitation, with the profile asked now. */
    async invite(adminId: string, input: { email: string; profileId: string; arrival?: Arrival | null }, client: Client): Promise<ArrivalRefusal | { status: "done"; id: string; link?: string } | { status: "email" | "domain" | "exists" | "grant" | "above" | "missing" }> {
      const email = normalizeEmail(input.email);
      if (!email) return { status: "email" };
      const domain = inviteDomain(db);
      if (domain && asciiDomain(email.slice(email.lastIndexOf("@") + 1)) !== domain) return { status: "domain" };
      const existing = findPerson(db, email);
      if (existing && (existing.state !== "invited" || isOwner(existing))) return { status: "exists" };
      const profile = getProfile(db, input.profileId);
      if (!profile) return { status: "missing" };
      if (!mayAssign(authorityOf(db, adminId), profile)) return { status: "grant" };
      // A pending person already holding more than the inviter cannot be handed to them again.
      if (existing && refusalOn(db, adminId, existing.id)) return { status: "above" };
      const refusal = input.arrival ? arrivals.check(adminId, input.arrival) : null;
      if (refusal) return refusal;
      const language = getPerson(db, adminId)!.language;
      const kept = (): Person => {
        if (!existing) return createPerson(db, { email, profileId: input.profileId, state: "invited", language }, adminId, now());
        db.prepare("UPDATE people SET profile_id = ?, language = ?, mfa_exception = 'follow', updated_at = ? WHERE id = ?").run(input.profileId, language, now(), existing.id);
        if (existing.profileId !== input.profileId) {
          appendAudit(db, { actor: adminId, event: "person.changed", target: existing.id, ipPrefix: ipPrefix(client.origin) ?? undefined, details: { profile: input.profileId } }, now());
        }
        return getPerson(db, existing.id)!;
      };
      const person = withTransaction(db, () => {
        const invited = kept();
        if (input.arrival !== undefined) arrivals.keep(adminId, invited.id, input.arrival);
        return invited;
      });
      return mailInvite(adminId, person, client);
    },

    async resendInvite(adminId: string, personId: string, client: Client): Promise<{ status: "done"; id: string; link?: string } | { status: "missing" | "owner" | "grant" }> {
      const person = getPerson(db, personId);
      if (person && isOwner(person)) return { status: "owner" };
      if (person?.state !== "invited") return { status: "missing" };
      const profile = person.profileId ? getProfile(db, person.profileId) : null;
      if (!profile || !mayAssign(authorityOf(db, adminId), profile)) return { status: "grant" };
      return mailInvite(adminId, person, client);
    },

    cancelInvite(adminId: string, personId: string, client: Client): { status: "done" | "missing" | "owner" | "above" } {
      return withTransaction(db, () => {
        const person = getPerson(db, personId);
        if (person && isOwner(person)) return { status: "owner" as const };
        if (person?.state !== "invited") return { status: "missing" as const };
        if (!mayActOn(authorityOf(db, adminId), personId, person.profileId ? getProfile(db, person.profileId) : null)) return { status: "above" as const };
        for (const table of ["links", "passwords", "challenges", "person_arrivals"]) db.prepare(`DELETE FROM ${table} WHERE person_id = ?`).run(personId);
        db.prepare("DELETE FROM people WHERE id = ?").run(personId);
        audit("invite.cancelled", personId, client, adminId);
        return { status: "done" as const };
      });
    },

    /** The link proves the address. Where the profile asks for a code, this first session runs on the shorter term. */
    async acceptInvite(input: AcceptInviteRequest, client: Client): Promise<Throttled | Busy | Weak | Link400 | (Entered & { personId: string })> {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      const person = invited(checkLink(db, input.token, "invite", now()));
      if (!person) {
        recordFailure(db, { origin: client.origin }, now());
        return { status: "link" };
      }
      const refusal = weak(input.password, person.email, input.name);
      if (refusal) return refusal;
      const hash = await hashed(input.password);
      if (typeof hash !== "string") return hash;
      return withTransaction(db, () => {
        const link = consumeLink(db, input.token, "invite", now()), current = invited(link);
        if (!link || !current) return { status: "link" as const };
        if (link.newEmail === current.email) proveEmail(db, current.id, "invite", now());
        setPassword(current.id, hash);
        db.prepare("UPDATE people SET name = ?, state = 'active', updated_at = ? WHERE id = ?").run(input.name, now(), current.id);
        if (input.language) setLanguage(db, current.id, input.language);
        audit("invite.accepted", current.id, client, current.id);
        const accepted = getPerson(db, current.id)!;
        return { ...enter(accepted, client, mfaRequirement(db, accepted).required), personId: accepted.id };
      });
    },
  };
}
