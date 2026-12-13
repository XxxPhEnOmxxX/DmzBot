// Every address here is made up for the test.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";

import { removeTempDir } from "../testing/cleanup.ts";
import { verifyAudit } from "./audit.ts";
import { openIdentityDb } from "./db.ts";
import { issueLink } from "./links.ts";
import { changePerson, createPerson, findPerson, getPerson, PeopleError, setLanguage } from "./people.ts";

let dir: string;
let db: DatabaseSync;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-people-"));
  db = openIdentityDb(dir);
});
afterEach(async () => {
  db.close();
  await removeTempDir(dir);
});

const add = (email: string, profileId: "owner" | "admin" | "member", state: "invited" | "active" = "active") =>
  createPerson(db, { email, profileId, state }, "system");
const refusal = (run: () => unknown) => {
  try { run(); } catch (error) { return error instanceof PeopleError ? error.code : String(error); }
  return null;
};

describe("people", () => {
  it("keeps one account per address, compared in lower case", () => {
    const ana = add(" Ana@Example.TEST ", "member");
    expect(ana.email).toBe("ana@example.test");
    expect(findPerson(db, "ANA@example.test")?.id).toBe(ana.id);
    expect(refusal(() => add("ana@example.test", "admin"))).toBe("exists");
    for (const bad of ["ana", "a b@example.test", "a@example.test,b@example.test", "@example.test", ""]) {
      expect(refusal(() => add(bad, "member"))).toBe("email");
    }
  });

  it("never changes the owner's role or state", () => {
    const owner = add("owner@example.test", "owner");
    add("adm@example.test", "admin");
    expect(refusal(() => changePerson(db, "cli", owner.id, { profileId: "admin" }))).toBe("owner");
    expect(refusal(() => changePerson(db, "cli", owner.id, { state: "disabled" }))).toBe("owner");
    expect(getPerson(db, owner.id)).toMatchObject({ profileId: "owner", state: "active" });
  });

  it("refuses to leave people without an active admin besides the owner", () => {
    add("owner@example.test", "owner");
    const admin = add("adm@example.test", "admin");
    add("member@example.test", "member");
    add("pending@example.test", "admin", "invited");
    expect(refusal(() => changePerson(db, "cli", admin.id, { profileId: "member" }))).toBe("last-manager");
    expect(refusal(() => changePerson(db, "cli", admin.id, { state: "disabled" }))).toBe("last-manager");
    expect(getPerson(db, admin.id)).toMatchObject({ profileId: "admin", state: "active" });
  });

  it("lets the last admin go when the owner is the only one left", () => {
    add("owner@example.test", "owner");
    const admin = add("adm@example.test", "admin");
    expect(changePerson(db, "cli", admin.id, { state: "disabled" }).state).toBe("disabled");
  });

  it("refuses to leave no administrator at all when there is no active owner", () => {
    const admin = add("adm@example.test", "admin");
    expect(refusal(() => changePerson(db, "cli", admin.id, { state: "disabled" }))).toBe("last-manager");
  });

  it("holds the rule between two connections", () => {
    add("owner@example.test", "owner");
    const first = add("one@example.test", "admin");
    const second = add("two@example.test", "admin");
    add("member@example.test", "member");
    const other = openIdentityDb(dir);
    changePerson(db, "cli", first.id, { profileId: "member" });
    expect(refusal(() => changePerson(other, "cli", second.id, { profileId: "member" }))).toBe("last-manager");
    other.close();
  });

  it("sets a verification exception for members only, and drops it on promotion", () => {
    add("owner@example.test", "owner");
    add("adm@example.test", "admin");
    const member = add("member@example.test", "member");
    expect(changePerson(db, "cli", member.id, { mfaException: "never" }).mfaException).toBe("never");
    expect(changePerson(db, "cli", member.id, { profileId: "admin" }).mfaException).toBe("follow");
    expect(refusal(() => changePerson(db, "cli", member.id, { mfaException: "never" }))).toBe("exception");
  });

  it("ends sessions and tokens on a role change and on disable", () => {
    add("owner@example.test", "owner");
    add("adm@example.test", "admin");
    const member = add("member@example.test", "member");
    const insert = () => {
      db.prepare("INSERT INTO sessions (id, person_id, token_hash, scopes, verified, created_at, last_used_at, expires_at, max_expires_at) VALUES ('s' || random(), ?, 'h' || random(), '[]', 0, 1, 1, 2, 2)").run(member.id);
      db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, scopes, created_at, expires_at) VALUES ('t' || random(), ?, 'ci', 'h' || random(), 'dmzt_ab', '[]', 1, 2)").run(member.id);
    };
    const open = () => ({
      sessions: Number(db.prepare("SELECT count(*) AS n FROM sessions WHERE ended_at IS NULL").get()!.n),
      tokens: Number(db.prepare("SELECT count(*) AS n FROM script_tokens WHERE revoked_at IS NULL").get()!.n),
    });
    insert();
    changePerson(db, "cli", member.id, { profileId: "admin" });
    expect(open()).toEqual({ sessions: 0, tokens: 0 });
    insert();
    changePerson(db, "cli", member.id, { state: "disabled" });
    expect(open()).toEqual({ sessions: 0, tokens: 0 });
  });

  it("drops pending reset links and codes on a role change, and every pending link on disable", () => {
    add("owner@example.test", "owner");
    add("adm@example.test", "admin");
    const member = add("member@example.test", "member");
    const pending = () => ({
      links: db.prepare("SELECT kind FROM links WHERE person_id = ? AND used_at IS NULL ORDER BY kind").all(member.id).map((row) => row.kind),
      codes: Number(db.prepare("SELECT count(*) AS n FROM challenges WHERE person_id = ? AND used_at IS NULL").get(member.id)!.n),
    });
    const pend = () => {
      for (const kind of ["invite", "reset", "unlock", "email-confirm"] as const) issueLink(db, { kind, personId: member.id, createdBy: "system" });
      db.prepare("INSERT INTO challenges (id, person_id, purpose, code_hash, sent_at, created_at, expires_at) VALUES ('c' || random(), ?, 'sign-in', 'h', 1, 1, 2)").run(member.id);
    };
    pend();
    changePerson(db, "cli", member.id, { profileId: "admin" });
    expect(pending()).toEqual({ links: ["email-confirm", "invite", "unlock"], codes: 0 });
    pend();
    changePerson(db, "cli", member.id, { state: "disabled" });
    expect(pending()).toEqual({ links: [], codes: 0 });
  });

  it("enables a disabled person again as invited when they never had a password", () => {
    add("owner@example.test", "owner");
    const invited = add("new@example.test", "member", "invited");
    changePerson(db, "cli", invited.id, { state: "disabled" });
    expect(changePerson(db, "cli", invited.id, { state: "active" }).state).toBe("invited");
  });

  it("records each change in the audit without the address, and keeps the language", () => {
    const member = add("member@example.test", "member");
    changePerson(db, "cli", member.id, { profileId: "admin" });
    setLanguage(db, member.id, "pt-br");
    expect(getPerson(db, member.id)?.language).toBe("pt-br");
    const lines = db.prepare("SELECT event, target, details FROM audit ORDER BY seq").all();
    expect(lines.map((line) => line.event)).toEqual(["person.created", "person.changed"]);
    expect(lines.every((line) => line.target === member.id)).toBe(true);
    expect(JSON.stringify(lines)).not.toContain("example.test");
    expect(verifyAudit(db)).toMatchObject({ ok: true });
  });
});
