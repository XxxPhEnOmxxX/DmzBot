import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { changePerson, type Person } from "./people.ts";
import { createIdentityGate, createSession, endPersonSessions, endSession, isSessionLive } from "./sessions.ts";
import { activePerson, manualClock, temporaryIdentity } from "./test-fixtures.ts";

const DAY = 86_400_000;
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

const open = (person: Person, verified: boolean) => createSession(db, { person, deviceId: null, verified }, clock.now());
const gate = () => createIdentityGate(db, clock.now);
/** Uses the session every `step` days until `until`, as the request gate does. */
const useUntil = (token: string, step: number, until: number) => {
  for (let day = step; day <= until; day += step) {
    clock.advance(step * DAY);
    const found = gate().session(token);
    if (!found) return day;
    gate().renew(found.record.id);
  }
  return null;
};

describe("sessions", () => {
  it("opens and keeps only the token's hash", () => {
    const { token, id } = open(admin, true);
    const found = gate().session(token)!;
    expect(found.record).toMatchObject({ id, email: "admin@example.test", userId: admin.id, cookieOnly: true });
    expect(found.mustChangePassword).toBe(false);
    expect(Object.values(db.prepare("SELECT * FROM sessions WHERE id = ?").get(id)!)).not.toContain(token);
    expect(gate().session("not-a-token")).toBeNull();
    expect(gate().sessionEnd("not-a-token")).toBe("session_unknown");
  });

  it("ends a verified session after 14 idle days, and 30 days after it opened however much it was used", () => {
    const idle = open(admin, true).token;
    clock.advance(14 * DAY);
    expect(gate().session(idle)).toBeNull();
    expect(gate().sessionEnd(idle)).toBe("session_expired");

    const used = open(admin, true).token;
    expect(useUntil(used, 5, 40)).toBe(30);
  });

  it("renews an unverified session for 30 days at each use, up to 180", () => {
    const idle = open(member, false).token;
    clock.advance(30 * DAY);
    expect(gate().session(idle)).toBeNull();

    const used = open(member, false).token;
    expect(useUntil(used, 20, 220)).toBe(180);
  });

  it("stops authenticating when it ends, saying why", () => {
    const one = open(member, false);
    const two = open(member, false);
    const three = open(member, false);
    expect(isSessionLive(db, one.id, clock.now())).toBe(true);
    endSession(db, one.id, "session_revoked", clock.now());
    expect(gate().session(one.token)).toBeNull();
    expect(gate().sessionEnd(one.token)).toBe("session_revoked");
    expect(isSessionLive(db, one.id, clock.now())).toBe(false);

    expect(endPersonSessions(db, member.id, "session_revoked", clock.now(), three.id)).toBe(1);
    expect(gate().session(two.token)).toBeNull();
    expect(gate().session(three.token)).not.toBeNull();
  });

  it("ends every session with session_role_changed on a new role, and none authenticates once disabled", () => {
    const promoted = open(member, false).token;
    changePerson(db, "cli", member.id, { profileId: "admin" }, clock.now());
    expect(gate().session(promoted)).toBeNull();
    expect(gate().sessionEnd(promoted)).toBe("session_role_changed");

    const fresh = open({ ...member, profileId: "admin" }, true).token;
    // A state written around changePerson still locks the person out.
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(member.id);
    expect(gate().session(fresh)).toBeNull();
    expect(gate().sessionEnd(fresh)).toBe("session_revoked");
  });

  it("takes permissions from the person's role now, not the one the session was opened with", () => {
    const token = open(admin, true).token;
    expect(gate().session(token)!.principal.permissions.has("server.manage")).toBe(true);
    db.prepare("UPDATE people SET profile_id = 'member' WHERE id = ?").run(admin.id);
    expect(gate().session(token)!.principal.permissions.has("server.manage")).toBe(false);
  });

  it("authenticates a live script token", async () => {
    const { createHash } = await import("node:crypto");
    const token = "dmzt_synthetic-token-for-the-test";
    const add = (id: string, value: string, expiresAt: number) => db.prepare(
      "INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, created_at, expires_at) VALUES (?, ?, 'ci', ?, 'dmzt_ab', 0, ?)",
    ).run(id, admin.id, createHash("sha256").update(value).digest("hex"), expiresAt);
    add("t1", token, clock.now() + DAY);
    expect(gate().scriptToken(token)).toMatchObject({ id: "t1", token: true, userId: admin.id });
    expect(gate().session(token)).toBeNull();
    expect(db.prepare("SELECT last_used_at FROM script_tokens WHERE id = 't1'").get()!.last_used_at).toBe(clock.now());
    clock.advance(DAY);
    expect(gate().scriptToken(token)).toBeNull();
    expect(gate().sessionEnd(token)).toBe("session_expired");
  });

  it("refuses a script token while its person has a new password to choose", async () => {
    const { createHash } = await import("node:crypto");
    const token = "dmzt_synthetic-token-for-the-test";
    db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, created_at, expires_at) VALUES ('t1', ?, 'ci', ?, 'dmzt_ab', 0, ?)")
      .run(member.id, createHash("sha256").update(token).digest("hex"), clock.now() + DAY);
    db.prepare("UPDATE people SET must_change_password = 1 WHERE id = ?").run(member.id);
    expect(gate().scriptToken(token)).toBeNull();
    expect(db.prepare("SELECT last_used_at FROM script_tokens WHERE id = 't1'").get()!.last_used_at).toBeNull();
  });

  it("hands the gate a principal read at this request: profile, permissions and credential", () => {
    const { token } = open(member, false);
    const found = gate().session(token)!;
    expect(found.principal).toMatchObject({ personId: member.id, profile: { id: "member", kind: "member" }, credential: "browser" });
    // Connections are each person's own (2026-12-17-21), so everyone connects theirs.
    expect([...found.principal.permissions].sort()).toEqual(["bots.create", "connections.own", "mandate.own", "rooms.create", "routines.create", "tokens.create"]);
    // A profile edited after the session opened counts at the next request.
    db.prepare("INSERT INTO profile_permissions (profile_id, permission) VALUES ('member', 'audit.view')").run();
    expect(gate().session(token)!.principal.permissions.has("audit.view")).toBe(true);
  });

  it("gives a ticket the principal of its session, and nothing to a person with no profile", () => {
    const { token, id } = open(admin, true);
    const same = gate();
    const { ticket } = same.issueTicket(id);
    expect(same.ticket(ticket)!.principal).toMatchObject({ personId: admin.id, credential: "browser" });
    db.prepare("UPDATE people SET profile_id = NULL WHERE id = ?").run(admin.id);
    expect(gate().session(token)!.principal.permissions.size).toBe(0);
  });

  it("marks every origin of a principal as a person of identity.db", async () => {
    const { createHash } = await import("node:crypto");
    const { token, id } = open(member, false);
    const script = "dmzt_synthetic-token-for-the-test";
    db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, created_at, expires_at) VALUES ('t1', ?, 'ci', ?, 'dmzt_ab', 0, ?)")
      .run(member.id, createHash("sha256").update(script).digest("hex"), clock.now() + DAY);
    const same = gate();
    const { ticket } = same.issueTicket(id);
    expect({
      ticket: same.ticket(ticket)!.identityPerson,
      session: same.session(token)!.record.identityPerson,
      scriptToken: same.scriptToken(script)!.identityPerson,
    }).toEqual({ ticket: true, session: true, scriptToken: true });
  });
});
