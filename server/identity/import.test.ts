// Every address here is made up for the test.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";

import { removeTempDir } from "../testing/cleanup.ts";
import { openIdentityDb } from "./db.ts";
import { importExistingPeople } from "./import.ts";
import { changePerson, createPerson, findPerson } from "./people.ts";

let dir: string;
let db: DatabaseSync;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-import-"));
  db = openIdentityDb(dir);
});
afterEach(async () => {
  db.close();
  await removeTempDir(dir);
});

const signIn = { admins: ["Adm@example.test", "both@example.test", "@example.test"], members: ["both@example.test", "m@example.test", "＠other.test", "junk"] };
const teamPeople = {
  version: 1,
  people: [
    { email: "team@example.test", role: "member", firstSeenAt: 1, lastSeenAt: 1 },
    { email: "boss@example.test", role: "owner", firstSeenAt: 1, lastSeenAt: 1 },
    { email: "gone@example.test", role: "member", firstSeenAt: 1, lastSeenAt: 1, leftAt: 2 },
    { email: "adm@example.test", role: "member", firstSeenAt: 1, lastSeenAt: 1 },
  ],
};
const sessions = { version: 1, sessions: [{ id: "a" }, { id: "b" }] };
const writeSources = () => {
  writeFileSync(join(dir, "team-people.json"), JSON.stringify(teamPeople));
  writeFileSync(join(dir, "sessions.json"), JSON.stringify(sessions));
};
const people = () => db.prepare("SELECT email, profile_id AS role, state FROM people ORDER BY email").all().map((row) => ({ ...row }));
const importDetails = () => JSON.parse(String(db.prepare("SELECT details FROM audit WHERE event = 'identity.imported'").get()!.details));

describe("import of what local mode kept", () => {
  it("brings the sign-in lists and the team people in as invited, admin winning, and counts what it leaves out", () => {
    writeSources();
    importExistingPeople(db, { dataDir: dir, signIn, env: {} });
    expect(people()).toEqual([
      { email: "adm@example.test", role: "admin", state: "invited" },
      { email: "boss@example.test", role: "admin", state: "invited" },
      { email: "both@example.test", role: "admin", state: "invited" },
      { email: "m@example.test", role: "member", state: "invited" },
      { email: "team@example.test", role: "member", state: "invited" },
    ]);
    expect(importDetails()).toEqual({ people: 5, domains: 2, invalid: 1, left: 1, sessions: 2, unreadable: 0 });
    expect(db.prepare("SELECT count(*) AS n FROM links").get()!.n).toBe(0);
    expect(db.prepare("SELECT count(*) AS n FROM sessions").get()!.n).toBe(0);
    expect(JSON.stringify(db.prepare("SELECT * FROM audit").all())).not.toContain("example.test");
  });

  it("lets the environment's lists win over the saved ones, list by list", () => {
    importExistingPeople(db, { dataDir: dir, signIn, env: { DMZ_SIGNIN_EMAILS: "env@example.test" } });
    expect(people().map((row) => row.email)).toEqual(["both@example.test", "env@example.test", "m@example.test"]);
    expect(findPerson(db, "both@example.test")?.profileId).toBe("member");
  });

  it("runs once: it neither revives nor changes what an admin has since changed, and leaves the files alone", () => {
    writeSources();
    createPerson(db, { email: "m@example.test", profileId: "admin", state: "active" }, "cli");
    importExistingPeople(db, { dataDir: dir, signIn, env: {} });
    expect(findPerson(db, "m@example.test")).toMatchObject({ profileId: "admin", state: "active" });
    changePerson(db, "cli", findPerson(db, "team@example.test")!.id, { state: "disabled" });
    db.prepare("DELETE FROM people WHERE email = 'both@example.test'").run();
    const before = people();
    expect(importExistingPeople(db, { dataDir: dir, signIn: { admins: ["late@example.test"], members: [] }, env: {} })).toBe(false);
    expect(people()).toEqual(before);
    expect(readFileSync(join(dir, "team-people.json"), "utf8")).toBe(JSON.stringify(teamPeople));
    expect(readFileSync(join(dir, "sessions.json"), "utf8")).toBe(JSON.stringify(sessions));
    expect(readdirSync(dir).filter((name) => !name.startsWith("identity.db"))).toEqual(["sessions.json", "team-people.json"]);
  });

  it("starts with nothing to import, and records an unreadable file instead of failing", () => {
    writeFileSync(join(dir, "team-people.json"), "not json");
    expect(importExistingPeople(db, { dataDir: dir, signIn: undefined, env: {} })).toBe(true);
    expect(importDetails()).toEqual({ people: 0, domains: 0, invalid: 0, left: 0, sessions: 0, unreadable: 1 });
  });
});
