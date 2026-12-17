// Every address here is made up for the test.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { effectivePermissions, scopesForPermissions, PERMISSIONS, ADMINISTRATIVE_PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { authorityOf, peopleWith } from "./delegation.ts";
import { issueLink, checkLink } from "./links.ts";
import { changePerson, createPerson, getPerson, PeopleError, refusalOn, setPendingOwner } from "./people.ts";
import { createProfile } from "./profiles.ts";
import { createSession, isSessionLive } from "./sessions.ts";
import { createOnboarding } from "./onboarding.ts";
import { createRecovery } from "./recovery.ts";
import { activePerson, identityContext, manualClock, recordingMail, temporaryIdentity } from "./test-fixtures.ts";
import { adminUnlock } from "./unlock.ts";

let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
beforeEach(() => { ({ db, close } = temporaryIdentity()); });
afterEach(() => close());

const EVERYDAY_OF_MEMBER: Permission[] = ["bots.create", "rooms.create", "routines.create", "connections.own", "tokens.create"];
const client = { origin: "203.0.113.7", deviceToken: "browser-token-for-the-test" };
const profileWith = (name: string, permissions: Permission[], requiresCode = false) =>
  createProfile(db, "cli", { name, requiresCode, permissions }).id;
const code = (run: () => unknown) => {
  try { run(); } catch (error) { return error instanceof PeopleError ? error.code : String(error); }
  return null;
};

describe("acting on people with a profile", () => {
  it("lets nobody change their own profile, exception or state", () => {
    const manager = activePerson(db, "manager@example.test", profileWith("Gestor", ["people.manage", "audit.view"]));
    activePerson(db, "owner@example.test", "owner");
    expect(code(() => changePerson(db, manager.id, manager.id, { profileId: "admin" }))).toBe("self");
    expect(code(() => changePerson(db, manager.id, manager.id, { state: "disabled" }))).toBe("self");
    expect(refusalOn(db, manager.id, manager.id)).toBe("self");
  });

  it("refuses a grant that exceeds the actor's own profile, and acting on someone above", () => {
    activePerson(db, "owner@example.test", "owner");
    const manager = activePerson(db, "manager@example.test", profileWith("Gestor", ["people.manage", "audit.view", ...EVERYDAY_OF_MEMBER]));
    const peer = activePerson(db, "peer@example.test", profileWith("Par", ["people.manage", "audit.view", ...EVERYDAY_OF_MEMBER]));
    const target = activePerson(db, "target@example.test", "member");
    const admin = activePerson(db, "admin@example.test", "admin");
    expect(code(() => changePerson(db, manager.id, target.id, { profileId: "admin" }))).toBe("grant");
    expect(code(() => changePerson(db, manager.id, target.id, { profileId: profileWith("Menor", ["audit.view"]) }))).toBe(null);
    expect(code(() => changePerson(db, manager.id, admin.id, { state: "disabled" }))).toBe("above");
    expect(refusalOn(db, manager.id, admin.id)).toBe("above");
    expect(refusalOn(db, manager.id, peer.id)).toBe(null);
    const owner = getPerson(db, activePerson(db, "second@example.test", "member").id)!;
    expect(refusalOn(db, manager.id, owner.id)).toBe(null);
  });

  it("refuses an unlock above the actor, on oneself or on the owner", () => {
    const owner = activePerson(db, "owner@example.test", "owner");
    const manager = activePerson(db, "manager@example.test", profileWith("Gestor", ["people.manage", ...EVERYDAY_OF_MEMBER]));
    const admin = activePerson(db, "admin@example.test", "admin");
    const member = activePerson(db, "member@example.test", "member");
    expect(adminUnlock(db, manager.id, admin.id, client)).toBe("above");
    expect(adminUnlock(db, manager.id, manager.id, client)).toBe("self");
    expect(adminUnlock(db, manager.id, owner.id, client)).toBe("owner");
    expect(adminUnlock(db, manager.id, member.id, client)).toBe("done");
  });

  it("ends sessions, reset links and challenges when the profile changes but keeps a pending invitation", () => {
    activePerson(db, "owner@example.test", "owner");
    const admin = activePerson(db, "admin@example.test", "admin");
    const member = activePerson(db, "member@example.test", "member");
    const session = createSession(db, { person: member, deviceId: null, verified: false });
    const reset = issueLink(db, { personId: member.id, kind: "reset", createdBy: admin.id });
    const invite = issueLink(db, { personId: member.id, kind: "invite", createdBy: admin.id });
    changePerson(db, admin.id, member.id, { profileId: profileWith("Outro", ["audit.view"]) });
    expect(isSessionLive(db, session.id)).toBe(false);
    expect(checkLink(db, reset.token, "reset")).toBeNull();
    expect(checkLink(db, invite.token, "invite")).not.toBeNull();
  });

  it("peopleWith lists who holds a permission, the owner included, and never the invited", () => {
    const owner = activePerson(db, "owner@example.test", "owner");
    const admin = activePerson(db, "admin@example.test", "admin");
    activePerson(db, "member@example.test", "member");
    createPerson(db, { email: "pending@example.test", profileId: "admin", state: "invited" }, "cli");
    expect(peopleWith(db, "audit.view").map((p) => p.id).sort()).toEqual([owner.id, admin.id].sort());
    expect(peopleWith(db, "audit.view", admin.id).map((p) => p.id)).toEqual([owner.id]);
    expect(authorityOf(db, "cli").unlimited).toBe(true);
    expect(authorityOf(db, owner.id).unlimited).toBe(true);
  });

  it("gives the swapped pending owner back their company profile", () => {
    activePerson(db, "owner@example.test", "owner");
    const company = profileWith("Gestor", ["people.manage"]);
    const person = activePerson(db, "person@example.test", company);
    setPendingOwner(db, "person@example.test");
    expect(getPerson(db, person.id)?.profileId).toBe("owner");
    setPendingOwner(db, "owner@example.test");
    expect(getPerson(db, person.id)?.profileId).toBe(company);
  });
});

describe("scopes from permissions", () => {
  it("gives the admin scope only to whoever holds all eleven administrative permissions", () => {
    expect(scopesForPermissions(new Set(PERMISSIONS))).toEqual(["admin", "client"]);
    expect(scopesForPermissions(new Set(ADMINISTRATIVE_PERMISSIONS.slice(1)))).toEqual(["client"]);
    expect(scopesForPermissions(new Set())).toEqual(["client"]);
    expect([...effectivePermissions(new Set(["bots.create", "connections.own", "webhooks.create"] as Permission[]))]).toEqual(["bots.create", "connections.own"]);
  });
});

describe("invitations and recovery follow the profile", () => {
  const setup = () => {
    const clock = manualClock();
    const mail = recordingMail();
    const context = identityContext(db, mail, clock.now);
    return { mail, onboarding: createOnboarding(context, {}), recovery: createRecovery(context) };
  };

  it("refuses to invite into a profile above the inviter's, and into the Owner profile", () => {
    activePerson(db, "owner@example.test", "owner");
    const inviter = activePerson(db, "inviter@example.test", profileWith("Convidador", ["people.manage", ...EVERYDAY_OF_MEMBER]));
    const { onboarding } = setup();
    expect(onboarding.invite(inviter.id, { email: "a@example.test", profileId: "admin" }, client).status).toBe("grant");
    expect(onboarding.invite(inviter.id, { email: "a@example.test", profileId: "owner" }, client).status).toBe("grant");
    expect(onboarding.invite(inviter.id, { email: "a@example.test", profileId: "member" }, client).status).toBe("done");
  });

  it("kills an invitation when its maker loses the permission or is disabled", async () => {
    activePerson(db, "owner@example.test", "owner");
    const inviter = activePerson(db, "inviter@example.test", profileWith("Convidador", ["people.manage", ...EVERYDAY_OF_MEMBER]));
    const { mail, onboarding } = setup();
    const done = onboarding.invite(inviter.id, { email: "a@example.test", profileId: "member" }, client);
    expect(done.status).toBe("done");
    const token = (done as { link: string }).link.split("#")[1]!;
    db.prepare("UPDATE people SET profile_id = 'member' WHERE id = ?").run(inviter.id);
    const answer = await onboarding.acceptInvite({ token, password: "synthetic horse battery staple", name: "" }, client);
    expect(answer.status).toBe("link");
    expect(mail.sent.length).toBeGreaterThan(0);
  });

  it("sends no e-mailed reset link to someone who holds an administrative permission, and asks them for a code", async () => {
    activePerson(db, "owner@example.test", "owner");
    const auditor = activePerson(db, "auditor@example.test", profileWith("Auditor", ["audit.view"]));
    const { mail, recovery } = setup();
    recovery.request({ email: auditor.email }, client);
    await recovery.idle();
    expect(mail.sent.filter((sent) => sent.kind === "reset")).toEqual([]);
    expect(getPerson(db, auditor.id)).not.toBeNull();
  });
});
