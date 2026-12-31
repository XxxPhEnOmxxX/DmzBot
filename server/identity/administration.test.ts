// Every address here is made up for the test.
import { afterEach, beforeEach, expect, it } from "vitest";

import { createAdministration } from "./administration.ts";
import type { Person } from "./people.ts";
import { activePerson, identityContext, manualClock, recordingMail, sessionOf, temporaryIdentity } from "./test-fixtures.ts";

let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
let clock: ReturnType<typeof manualClock>;
let admin: Person;
let member: Person;

beforeEach(() => {
  ({ db, close } = temporaryIdentity());
  clock = manualClock();
  activePerson(db, "owner@example.test", "owner");
  admin = activePerson(db, "admin@example.test", "admin");
  member = activePerson(db, "member@example.test", "member");
});
afterEach(() => close());

it("signing someone out ends their sessions and revokes their script tokens, nobody else's", () => {
  const service = createAdministration(identityContext(db, recordingMail(), clock.now), {});
  const addToken = (person: Person) => db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, created_at, expires_at) VALUES ('t' || random(), ?, 'ci', 'h' || random(), 'dmzt_ab', 0, ?)")
    .run(person.id, clock.now() + 1);
  sessionOf(db, member, clock.now());
  addToken(member);
  addToken(admin);
  expect(service.signOut(admin.id, member.id, { origin: "203.0.113.7" })).toEqual({ status: "done", ended: 1 });
  expect(db.prepare("SELECT person_id FROM script_tokens WHERE revoked_at IS NULL").all().map((row) => row.person_id)).toEqual([admin.id]);
  expect(db.prepare("SELECT revoked_at FROM script_tokens WHERE person_id = ?").get(member.id)!.revoked_at).toBe(clock.now());
  expect(db.prepare("SELECT count(*) AS n FROM audit WHERE event = 'sessions.ended' AND target = ?").get(member.id)!.n).toBe(1);
});

it("says until when the invitation of somebody still invited is good, and nothing of the others", () => {
  const service = createAdministration(identityContext(db, recordingMail(), clock.now), {});
  const invited = activePerson(db, "new@example.test", "member");
  db.prepare("UPDATE people SET state = 'invited' WHERE id = ?").run(invited.id);
  const link = db.prepare("INSERT INTO links (id, kind, person_id, token_hash, created_by, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, 'cli', 0, ?, ?)");
  link.run("l1", "invite", invited.id, "h1", 1_000, null);
  link.run("l2", "invite", invited.id, "h2", 5_000, null);
  link.run("l3", "reset", invited.id, "h3", 9_000, null);
  link.run("l4", "invite", member.id, "h4", 7_000, null);
  const until = new Map(service.people(admin.id).map((person) => [person.id, person.inviteUntil]));
  expect(until.get(invited.id)).toBe(5_000);
  expect(until.get(member.id)).toBeUndefined();
});
