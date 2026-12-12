// What the identity tests share: a temporary identity.db, a clock moved by hand and a mail queue that only records.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import type { Role } from "../../shared/identity/types.ts";
import { openIdentityDb } from "./db.ts";
import type { MailQueue, OutgoingMail } from "./mail.ts";
import { createPerson, type Person } from "./people.ts";

export function temporaryIdentity(): { db: DatabaseSync; close(): void } {
  const dir = mkdtempSync(join(tmpdir(), "dmz-identity-"));
  const db = openIdentityDb(dir);
  return { db, close: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

export function manualClock(start = 1_800_000_000_000): { now: () => number; advance(ms: number): void } {
  let at = start;
  return { now: () => at, advance: (ms) => { at += ms; } };
}

export function recordingMail(): MailQueue & { sent: OutgoingMail[] } {
  const sent: OutgoingMail[] = [];
  return {
    sent,
    send: async (mail) => { sent.push(mail); return { ok: true }; },
    status: () => ({ lastSentAt: null, lastError: null }),
  };
}

/** An active person, with the password hash given so a test pays for scrypt once. */
export function activePerson(db: DatabaseSync, email: string, role: Role, passwordHash = "unused"): Person {
  const person = createPerson(db, { email, role, state: "active" }, "cli");
  db.prepare("INSERT INTO passwords (person_id, hash, changed_at) VALUES (?, ?, 0)").run(person.id, passwordHash);
  return person;
}
