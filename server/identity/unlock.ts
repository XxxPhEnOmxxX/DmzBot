// Opening a locked account before its 15 minutes are up, without touching the password (M8): by the mailed link or by
// an administrator.
import type { DatabaseSync } from "node:sqlite";

import { createAttempts, type Client, type IdentityContext, type Throttled } from "./attempts.ts";
import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { ipPrefix } from "./devices.ts";
import { consumeLink } from "./links.ts";
import { getPerson, type Person } from "./people.ts";
import { recordFailure, recordSuccess } from "./throttle.ts";

/** Forgets the account's failures. Inside the caller's transaction. */
function open(db: DatabaseSync, actor: string, person: Person, client: Client, now: number): void {
  recordSuccess(db, { account: person.email, origin: client.origin });
  db.prepare("DELETE FROM links WHERE person_id = ? AND kind = 'unlock' AND used_at IS NULL").run(person.id);
  appendAudit(db, { actor, event: "account.unlocked", target: person.id, ipPrefix: ipPrefix(client.origin) ?? undefined }, now);
}

export function adminUnlock(db: DatabaseSync, adminId: string, personId: string, client: Client, now: number = Date.now()): boolean {
  return withTransaction(db, () => {
    const person = getPerson(db, personId);
    if (person?.state !== "active") return false;
    open(db, adminId, person, client, now);
    return true;
  });
}

export function createUnlock(context: IdentityContext) {
  const { db, now, originThrottle } = createAttempts(context);
  return {
    unlock(input: { token: string }, client: Client): Throttled | { status: "done" | "refused" } {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      return withTransaction(db, () => {
        const link = consumeLink(db, input.token, "unlock", now());
        const person = link ? getPerson(db, link.personId) : null;
        if (person?.state !== "active") {
          recordFailure(db, { origin: client.origin }, now());
          return { status: "refused" as const };
        }
        open(db, person.id, person, client, now());
        return { status: "done" as const };
      });
    },
  };
}
