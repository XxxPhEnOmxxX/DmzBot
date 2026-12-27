// Setting a new password: by the e-mailed link (members only, Q58), by an administrator's link, or by the person
// themself. Every change of password drops what was opened with the old one.
import { createAttempts, inTurn, type Busy, type Client, type IdentityContext, type Throttled } from "./attempts.ts";
import { withTransaction } from "./db.ts";
import { checkLink, consumeLink, issueLink, linkUrl, type Link } from "./links.ts";
import { hashPassword, PasswordQueueFull, passwordRefusal, verifyPassword, type PasswordRefusal } from "./password.ts";
import { authorityOf, peopleWith } from "./delegation.ts";
import { findPerson, getPerson, holdsAdministrative, isOwner, refusalOn, revokeScriptTokens, type Person } from "./people.ts";
import { blockSensitive, requireSensitive } from "./reauth.ts";
import { endPersonSessions } from "./sessions.ts";
import { checkThrottle, recordFailure, recordSuccess } from "./throttle.ts";

/** Messages to one account in an hour, so nobody fills someone else's mailbox. */
const MAX_REQUESTS = 3;
const REQUEST_WINDOW_MS = 3_600_000;
const MAX_QUEUED = 100;

type Rules = { status: "password"; reason: PasswordRefusal };
export type CompleteResult = { status: "done" | "refused" } | Rules | Throttled | Busy;
export type ChangeResult =
  | { status: "done" | "refused" | "reauth_required" | "forbidden" }
  | { status: "blocked"; until: number }
  | Rules | Throttled | Busy;

export function createRecovery(context: IdentityContext) {
  const { db, now, publicUrl, serverName, send, sendWaited, originThrottle, audit, failed } = createAttempts(context);
  let queue: Promise<void> = Promise.resolve();
  let queued = 0;

  /** Whose link this is, when it still may set a password: the profile and state are read at the moment of use. */
  const holder = (link: Link | null): Person | null => {
    const person = link ? getPerson(db, link.personId) : null;
    if (!link || person?.state !== "active") return null;
    // The link a person asks for by e-mail exists only for who holds no administrative permission; the others come from
    // the command line or from someone who may still act on them.
    if (link.createdBy === "system" && holdsAdministrative(db, person.profileId)) return null;
    if (link.createdBy !== "system" && link.createdBy !== "cli") {
      const maker = getPerson(db, link.createdBy);
      if (isOwner(person) || maker?.state !== "active" || refusalOn(db, link.createdBy, person.id)) return null;
      const by = authorityOf(db, link.createdBy);
      if (!by.unlimited && !by.permissions.has("people.manage")) return null;
    }
    return person;
  };

  const rules = (password: string, person: Person): Rules | null => {
    const reason = passwordRefusal(password, { email: person.email, name: person.name, serverName: serverName() });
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

  /** Stores the password and drops the codes and reset links asked for before it. Inside the caller's transaction. */
  const store = (personId: string, hash: string) => {
    db.prepare("INSERT INTO passwords (person_id, hash, changed_at) VALUES (?, ?, ?) ON CONFLICT(person_id) DO UPDATE SET hash = excluded.hash, changed_at = excluded.changed_at")
      .run(personId, hash, now());
    db.prepare("UPDATE people SET must_change_password = 0, updated_at = ? WHERE id = ?").run(now(), personId);
    db.prepare("DELETE FROM challenges WHERE person_id = ? AND used_at IS NULL").run(personId);
    db.prepare("DELETE FROM links WHERE person_id = ? AND kind = 'reset' AND used_at IS NULL").run(personId);
  };

  const forgotten = (email: string, client: Client) => {
    const person = findPerson(db, email);
    if (person?.state !== "active") return;
    const answer = withTransaction(db, () => {
      const sent = Number(db.prepare("SELECT count(*) AS n FROM audit WHERE event = 'password.forgotten' AND target = ? AND at > ?")
        .get(person.id, now() - REQUEST_WINDOW_MS)!.n);
      if (sent >= MAX_REQUESTS) return null;
      audit("password.forgotten", person.id, client);
      return { link: !holdsAdministrative(db, person.profileId) ? issueLink(db, { kind: "reset", personId: person.id, createdBy: "system" }, now()) : null };
    });
    if (!answer) return;
    if (answer.link) send("password-reset", person, { link: linkUrl(publicUrl, "reset", answer.link.token) }, answer.link.expiresAt);
    else send("admin-reset-notice", person, {});
  };

  return {
    /** The same answer for every address, before anything is looked up, so neither words nor time tell who has an account. */
    request(input: { email: string }, client: Client): { status: "sent" } | Throttled {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      recordFailure(db, { origin: client.origin }, now());
      if (queued < MAX_QUEUED) {
        queued += 1;
        queue = queue.then(() => new Promise<void>((resume) => setImmediate(resume)))
          .then(() => forgotten(input.email, client))
          .catch((error: unknown) => console.error("[identity] a recovery request failed:", error instanceof Error ? error.message : error))
          .finally(() => { queued -= 1; });
      }
      return { status: "sent" };
    },

    /** Resolves when the requests so far are handled. */
    idle: (): Promise<void> => queue,

    async complete(input: { token: string; password: string }, client: Client): Promise<CompleteResult> {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      const person = holder(checkLink(db, input.token, "reset", now()));
      if (!person) {
        recordFailure(db, { origin: client.origin }, now());
        return { status: "refused" };
      }
      const refusal = rules(input.password, person);
      if (refusal) return refusal;
      const hash = await hashed(input.password);
      if (typeof hash !== "string") return hash;
      const admins = withTransaction(db, () => {
        const current = holder(consumeLink(db, input.token, "reset", now()));
        if (!current) return null;
        store(current.id, hash);
        endPersonSessions(db, current.id, "session_revoked", now());
        revokeScriptTokens(db, current.id, now());
        // A change of address asked for before the recovery may not be the person's.
        db.prepare("DELETE FROM links WHERE person_id = ? AND used_at IS NULL").run(current.id);
        blockSensitive(db, current.id, now());
        recordSuccess(db, { account: current.email, origin: client.origin });
        audit("password.reset", current.id, client, current.id);
        return peopleWith(db, "people.manage", current.id);
      });
      if (!admins) return { status: "refused" };
      send("password-changed", person, {});
      for (const admin of admins) send("reset-done", admin, { other: person.email });
      return { status: "done" };
    },

    async change(sessionId: string, input: { currentPassword: string; newPassword: string }, client: Client): Promise<ChangeResult> {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      const allowed = requireSensitive(db, sessionId, "password.change", now());
      if (allowed.status !== "ok") return allowed;
      const person = getPerson(db, allowed.personId)!;
      return await inTurn(person.email, async (): Promise<ChangeResult> => {
        if (!checkThrottle(db, { account: person.email, origin: client.origin }, now()).allowed) return { status: "refused" };
        const stored = db.prepare("SELECT hash FROM passwords WHERE person_id = ?").get(person.id)?.hash as string | undefined;
        let matches: boolean;
        try {
          matches = stored !== undefined && await verifyPassword(input.currentPassword, stored);
        } catch (error) {
          if (error instanceof PasswordQueueFull) return { status: "busy", retryAfterSeconds: error.retryAfterSeconds };
          throw error;
        }
        if (!matches) {
          failed("password.refused", person.email, person, client)();
          return { status: "refused" };
        }
        const refusal = rules(input.newPassword, person);
        if (refusal) return refusal;
        const hash = await hashed(input.newPassword);
        if (typeof hash !== "string") return hash;
        const changed = withTransaction(db, () => {
          // Read again: the session may have ended while the passwords were being hashed.
          if (requireSensitive(db, sessionId, "password.change", now()).status !== "ok") return false;
          store(person.id, hash);
          endPersonSessions(db, person.id, "session_revoked", now(), sessionId);
          audit("password.changed", person.id, client, person.id);
          return true;
        });
        if (!changed) return { status: "refused" };
        send("password-changed", person, {});
        return { status: "done" };
      }) ?? { status: "refused" };
    },

    /** An admin's link for someone else's new password, mailed to the person. Whoever holds it can set the password, so
     * the admin gets it only when the mail could not be sent. */
    async adminReset(adminId: string, personId: string, client: Client): Promise<{ status: "done"; link?: string } | { status: "refused" | "above" }> {
      const person = getPerson(db, personId);
      // Never one's own: an open session would set a password without knowing the current one.
      if (person?.state !== "active" || isOwner(person) || personId === adminId) return { status: "refused" };
      if (refusalOn(db, adminId, personId)) return { status: "above" };
      const link = withTransaction(db, () => {
        audit("password.reset-link", person.id, client, adminId);
        return issueLink(db, { kind: "reset", personId: person.id, createdBy: adminId }, now());
      });
      const url = linkUrl(publicUrl, "reset", link.token);
      const sent = await sendWaited("password-reset", person, { link: url }, link.expiresAt);
      return sent ? { status: "done" } : { status: "done", link: url };
    },

    /** The person must set a new password at their next entry, and their sessions and script tokens end now (Q11). */
    requirePasswordChange(adminId: string, personId: string, client: Client): { status: "done" | "refused" | "above" } {
      const person = getPerson(db, personId);
      if (person?.state !== "active" || isOwner(person) || personId === adminId) return { status: "refused" };
      if (refusalOn(db, adminId, personId)) return { status: "above" };
      withTransaction(db, () => {
        db.prepare("UPDATE people SET must_change_password = 1, updated_at = ? WHERE id = ?").run(now(), personId);
        endPersonSessions(db, personId, "session_revoked", now());
        revokeScriptTokens(db, personId, now());
        db.prepare("DELETE FROM challenges WHERE person_id = ? AND used_at IS NULL").run(personId);
        audit("password.change-required", personId, client, adminId);
      });
      return { status: "done" };
    },
  };
}
