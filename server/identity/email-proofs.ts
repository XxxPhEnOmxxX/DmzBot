// Whose address was ever proven to be theirs: only someone who reads that mailbox can have had what was sent there. An
// account whose invitation the administrator handed over has none (2026-12-27-84).
import type { DatabaseSync } from "node:sqlite";

/** Call it only where what was used up had gone to the person's address as it stands now, and nowhere else. */
export function proveEmail(db: DatabaseSync, personId: string, how: "sign-in" | "invite" | "code", now: number): void {
  db.prepare(`INSERT INTO person_email_proofs (person_id, email, how, at) SELECT id, email, ?, ? FROM people WHERE id = ?
    ON CONFLICT(person_id) DO UPDATE SET email = excluded.email, how = excluded.how, at = excluded.at`).run(how, now, personId);
}

/** A proof is of one address: a new one is not proven by the old. */
export const emailProven = (db: DatabaseSync, personId: string): boolean =>
  db.prepare("SELECT 1 FROM person_email_proofs e JOIN people p ON p.id = e.person_id AND p.email = e.email WHERE p.id = ?").get(personId) !== undefined;
