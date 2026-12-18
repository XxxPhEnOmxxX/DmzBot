import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { verifyAudit } from "./audit.ts";
import { auditTeamEvent, endOperatorCredential, issueOperatorCredential, OPERATOR_PREFIX, OPERATOR_TTL_MS, purgeOperatorCredentials } from "./operator-credentials.ts";
import { type Person } from "./people.ts";
import { createIdentityGate } from "./sessions.ts";
import { activePerson, manualClock, temporaryIdentity } from "./test-fixtures.ts";

let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
let clock: ReturnType<typeof manualClock>;
let owner: Person;
let admin: Person;
let member: Person;

beforeEach(() => {
  ({ db, close } = temporaryIdentity());
  clock = manualClock();
  owner = activePerson(db, "owner@example.test", "owner");
  admin = activePerson(db, "admin@example.test", "admin");
  member = activePerson(db, "member@example.test", "member");
});
afterEach(() => close());

const gate = () => createIdentityGate(db, clock.now);
const issue = (email: string, needs: Parameters<typeof issueOperatorCredential>[1]["needs"] = ["bots.manage"]) =>
  issueOperatorCredential(db, { email, needs }, clock.now());
const credentialOf = (email: string, needs?: Parameters<typeof issue>[1]): string => {
  const result = issue(email, needs);
  if (result.status !== "ok") throw new Error(result.status);
  return result.credential;
};

describe("issueOperatorCredential", () => {
  it("issues a dmzo_ credential to an active person who holds what is needed", () => {
    const result = issue("Admin@Example.test");
    expect(result).toMatchObject({ status: "ok", personId: admin.id, email: "admin@example.test" });
    if (result.status !== "ok") return;
    expect(result.credential.startsWith(OPERATOR_PREFIX)).toBe(true);
    expect(result.credential.length).toBeGreaterThan(OPERATOR_PREFIX.length + 40);
  });

  it("keeps only the hash: the credential is in no column of the table and not in the audit", () => {
    const credential = credentialOf("admin@example.test");
    const row = db.prepare("SELECT * FROM operator_credentials").get()!;
    expect(Object.values(row).map(String).some((value) => value.includes(credential))).toBe(false);
    expect(row.token_hash).toBe(createHash("sha256").update(credential).digest("hex"));
    auditTeamEvent(db, "team.applied", admin.id, { created: 1 }, clock.now());
    expect(JSON.stringify(db.prepare("SELECT * FROM audit").all())).not.toContain(credential);
  });

  it("expires in 10 minutes", () => {
    const credential = credentialOf("admin@example.test");
    expect(db.prepare("SELECT expires_at - created_at AS ttl FROM operator_credentials").get()!.ttl).toBe(OPERATOR_TTL_MS);
    expect(gate().operatorCredential(credential)).not.toBeNull();
    clock.advance(OPERATOR_TTL_MS);
    expect(gate().operatorCredential(credential)).toBeNull();
  });

  it("does not serve an ended credential, and ending twice is harmless", () => {
    const credential = credentialOf("admin@example.test");
    endOperatorCredential(db, credential, clock.now());
    endOperatorCredential(db, credential, clock.now() + 5);
    expect(gate().operatorCredential(credential)).toBeNull();
    expect(db.prepare("SELECT ended_at FROM operator_credentials").get()!.ended_at).toBe(clock.now());
  });

  it("gives nothing to an unknown, suspended or profile-less person", () => {
    expect(issue("nobody@example.test")).toEqual({ status: "unknown" });
    expect(issue("not an address")).toEqual({ status: "unknown" });
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(member.id);
    expect(issue("member@example.test")).toEqual({ status: "inactive" });
    db.prepare("UPDATE people SET profile_id = NULL WHERE id = ?").run(admin.id);
    expect(issue("admin@example.test")).toEqual({ status: "inactive" });
    expect(db.prepare("SELECT count(*) AS n FROM operator_credentials").get()!.n).toBe(0);
  });

  it("says what is missing when the person lacks a needed permission", () => {
    expect(issue("member@example.test")).toEqual({ status: "lacks", missing: ["bots.manage"] });
    expect(issue("admin@example.test", ["bots.manage", "providers.manage"]).status).toBe("ok");
    expect(db.prepare("SELECT count(*) AS n FROM operator_credentials WHERE person_id = ?").get(member.id)!.n).toBe(0);
  });

  it("stops serving when the person is suspended after the issue", () => {
    const credential = credentialOf("admin@example.test");
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(admin.id);
    expect(gate().operatorCredential(credential)).toBeNull();
  });

  it("purges expired and long-ended rows when issuing", () => {
    const old = credentialOf("admin@example.test");
    const ended = credentialOf("admin@example.test");
    endOperatorCredential(db, ended, clock.now());
    clock.advance(2 * 86_400_000);
    credentialOf("owner@example.test");
    expect(db.prepare("SELECT count(*) AS n FROM operator_credentials").get()!.n).toBe(1);
    expect(old).not.toBe(ended);
    purgeOperatorCredentials(db, clock.now());
  });
});

describe("the gate's operatorCredential", () => {
  it("serves the session record with the permissions the person holds now, and scopes as a browser session", () => {
    const credential = credentialOf("admin@example.test");
    const found = gate().operatorCredential(credential)!;
    expect(found).toMatchObject({ userId: admin.id, email: "admin@example.test", scopes: ["admin", "client"] });
    expect(found.principal).toMatchObject({ personId: admin.id, credential: "operator" });
    expect(found.principal!.permissions.has("bots.manage")).toBe(true);
    // The profile changes after the issue: the next use sees it.
    db.prepare("DELETE FROM profile_permissions WHERE profile_id = 'admin' AND permission = 'bots.manage'").run();
    expect(gate().operatorCredential(credential)!.principal!.permissions.has("bots.manage")).toBe(false);
  });

  it("is not a session, a ticket or a script token", () => {
    const credential = credentialOf("admin@example.test");
    expect(gate().session(credential)).toBeNull();
    expect(gate().scriptToken(credential)).toBeNull();
    expect(gate().operatorCredential("dmzo_unknown")).toBeNull();
  });

  it("renews nothing", () => {
    const credential = credentialOf("admin@example.test");
    const before = db.prepare("SELECT * FROM operator_credentials").get();
    clock.advance(60_000);
    gate().operatorCredential(credential);
    expect(db.prepare("SELECT * FROM operator_credentials").get()).toEqual(before);
  });

  it("keeps bots.manage out of an Owner's script token, whatever it carries", () => {
    const token = "dmzt_synthetic-owner-token";
    db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, scopes, created_at, expires_at, permissions) VALUES ('t', ?, 'ci', ?, 'dmzt_ab', 'client', 0, ?, 'bots.manage providers.manage')")
      .run(owner.id, createHash("sha256").update(token).digest("hex"), clock.now() + 86_400_000);
    const principal = gate().scriptToken(token)!.principal!;
    expect(principal.credential).toBe("token");
    expect(principal.permissions.has("bots.manage")).toBe(false);
    expect(principal.permissions.has("providers.manage")).toBe(false);
  });
});

describe("auditTeamEvent", () => {
  it("appends to the chain and the chain stays valid", () => {
    auditTeamEvent(db, "team.applied", admin.id, { created: 2, changed: 1, deleted: 0 }, clock.now());
    auditTeamEvent(db, "team.exported", admin.id, { bots: 3, rooms: 1 }, clock.now());
    const rows = db.prepare("SELECT actor, event, details FROM audit WHERE event LIKE 'team.%' ORDER BY seq").all();
    expect(rows.map((row) => [row.actor, row.event])).toEqual([[admin.id, "team.applied"], [admin.id, "team.exported"]]);
    expect(JSON.parse(String(rows[0]!.details))).toEqual({ created: 2, changed: 1, deleted: 0, via: "container" });
    expect(verifyAudit(db)).toMatchObject({ ok: true });
  });

  it("refuses a detail that is not a number", () => {
    expect(() => auditTeamEvent(db, "team.applied", admin.id, { created: "secret" as unknown as number }, clock.now())).toThrow();
    expect(() => auditTeamEvent(db, "team.applied", admin.id, { created: Number.NaN }, clock.now())).toThrow();
    expect(db.prepare("SELECT count(*) AS n FROM audit WHERE event = 'team.applied'").get()!.n).toBe(0);
  });
});
