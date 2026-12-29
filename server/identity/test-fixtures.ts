// What the identity tests share: a temporary identity.db, a clock moved by hand and a mail queue that only records.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { createArrivals } from "./arrivals.ts";
import { openIdentityDb, SCHEMA_V1 } from "./db.ts";
import type { MailQueue, OutgoingMail } from "./mail.ts";
import { createMessengers } from "./messengers.ts";
import { mfaRequirement } from "./mfa-policy.ts";
import { createOrg } from "./org.ts";
import { createPerson, type Person } from "./people.ts";
import { createSession } from "./sessions.ts";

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
    sendAwaited: async (mail) => { sent.push(mail); return true; },
    status: () => ({ lastSentAt: null, lastError: null }),
  };
}

/** An active person, with the password hash given so a test pays for scrypt once. */
export function activePerson(db: DatabaseSync, email: string, profileId: string, passwordHash = "unused"): Person {
  const person = createPerson(db, { email, profileId, state: "active" }, "cli");
  db.prepare("INSERT INTO passwords (person_id, hash, changed_at) VALUES (?, ?, 0)").run(person.id, passwordHash);
  return person;
}

/** What every identity service takes, over the test's database, clock and mail. */
export const identityContext = (db: DatabaseSync, mail: MailQueue, now: () => number) =>
  ({ db, mail, now, serverName: () => "Test server", publicUrl: "https://dmz.example.test" });

/** What an invitation asks for beside the account, over the test's own database. */
export function arrivalsOf(db: DatabaseSync) {
  const org = createOrg(db);
  return createArrivals(db, { org, messengers: createMessengers(db, org.read) });
}

export const sessionOf = (db: DatabaseSync, person: Person, now: number, verified = mfaRequirement(db, person).required) =>
  createSession(db, { person, deviceId: null, verified }, now).id;

/** The token of the last link mailed to a page. */
export function mailedToken(mail: { sent: OutgoingMail[] }, page: string): string {
  const text = mail.sent.map((sent) => sent.text).reverse().find((body) => body.includes(`/${page}#`));
  return new RegExp(`/${page}#([A-Za-z0-9_-]+)`).exec(text ?? "")?.[1] ?? "";
}

/** A database as the 07 left it, schema 1, for the migration tests. The caller closes it. */
export function identityDbV1(dir: string): DatabaseSync {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "identity.db"));
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(SCHEMA_V1);
  db.exec("PRAGMA user_version = 1");
  return db;
}
