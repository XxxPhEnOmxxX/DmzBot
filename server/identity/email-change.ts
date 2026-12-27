// Changing one's own address: asked with a reauthentication, confirmed from the new address, told to the old one (Q58).
import { createAttempts, type Client, type IdentityContext, type Throttled } from "./attempts.ts";
import { withTransaction } from "./db.ts";
import { proveEmail } from "./email-proofs.ts";
import { consumeLink, issueLink, linkUrl } from "./links.ts";
import { findPerson, getPerson, normalizeEmail } from "./people.ts";
import { requireSensitive } from "./reauth.ts";
import { recordFailure } from "./throttle.ts";

/** Requests of one account in an hour, so nobody uses them to fill someone else's mailbox. */
const MAX_REQUESTS = 3;
const REQUEST_WINDOW_MS = 3_600_000;

export type EmailRequestResult =
  | { status: "done" | "limit" | "email" | "reauth_required" | "forbidden" }
  | { status: "blocked"; until: number };

export function createEmailChange(context: IdentityContext) {
  const { db, now, publicUrl, send, originThrottle, audit } = createAttempts(context);
  return {
    /** Answers alike when the address belongs to another account, so it cannot be asked who is registered. */
    request(sessionId: string, input: { email: string }, client: Client): EmailRequestResult {
      const allowed = requireSensitive(db, sessionId, "email.change", now());
      if (allowed.status !== "ok") return allowed;
      const email = normalizeEmail(input.email);
      if (!email) return { status: "email" };
      const person = getPerson(db, allowed.personId)!;
      // Counted before the address is looked at, taken or not, so the limit says nothing about who has an account.
      const counted = withTransaction(db, () => {
        const asked = Number(db.prepare("SELECT count(*) AS n FROM audit WHERE event = 'email.change-requested' AND target = ? AND at > ?")
          .get(person.id, now() - REQUEST_WINDOW_MS)!.n);
        if (asked >= MAX_REQUESTS) return false;
        audit("email.change-requested", person.id, client, person.id);
        return true;
      });
      if (!counted) return { status: "limit" };
      if (findPerson(db, email)) return { status: "done" };
      const link = issueLink(db, { kind: "email-confirm", personId: person.id, createdBy: person.id, newEmail: email }, now());
      send("email-confirm", person, { link: linkUrl(publicUrl, "email-confirm", link.token) }, link.expiresAt, email);
      return { status: "done" };
    },

    confirm(input: { token: string }, client: Client): Throttled | { status: "done" | "refused" } {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      const changed = withTransaction(db, () => {
        const link = consumeLink(db, input.token, "email-confirm", now());
        const person = link ? getPerson(db, link.personId) : null;
        // Read at the moment of use: another account may have taken the address since it was asked for.
        if (!link?.newEmail || person?.state !== "active" || findPerson(db, link.newEmail)) {
          recordFailure(db, { origin: client.origin }, now());
          return null;
        }
        db.prepare("UPDATE people SET email = ?, updated_at = ? WHERE id = ?").run(link.newEmail, now(), person.id);
        // What was mailed to the old address stops working.
        db.prepare("DELETE FROM links WHERE person_id = ? AND used_at IS NULL").run(person.id);
        db.prepare("DELETE FROM challenges WHERE person_id = ? AND used_at IS NULL").run(person.id);
        db.prepare("DELETE FROM messenger_codes WHERE person_id = ? AND used_at IS NULL AND kind IN ('invite', 'email')").run(person.id);
        proveEmail(db, person.id, "code", now());
        audit("email.changed", person.id, client, person.id);
        return { person, newEmail: link.newEmail };
      });
      if (!changed) return { status: "refused" };
      send("email-changed", changed.person, { other: changed.newEmail });
      return { status: "done" };
    },
  };
}
