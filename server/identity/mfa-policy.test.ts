import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { mfaRequirement } from "./mfa-policy.ts";
import { changePerson } from "./people.ts";
import { activePerson, temporaryIdentity } from "./test-fixtures.ts";

let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
beforeEach(() => { ({ db, close } = temporaryIdentity()); });
afterEach(() => close());

describe("who is asked for a code", () => {
  it("is always the owner and admins, and members by the server's rule or their own exception", () => {
    const owner = activePerson(db, "owner@example.test", "owner");
    const admin = activePerson(db, "admin@example.test", "admin");
    const member = activePerson(db, "member@example.test", "member");
    expect(mfaRequirement(db, owner)).toEqual({ required: true, reason: "permissions" });
    expect(mfaRequirement(db, admin)).toEqual({ required: true, reason: "permissions" });
    expect(mfaRequirement(db, member)).toEqual({ required: false, reason: null });

    expect(mfaRequirement(db, changePerson(db, "cli", member.id, { mfaException: "always" }))).toEqual({ required: true, reason: "exception" });
    db.prepare("UPDATE profiles SET requires_code = 1 WHERE id = 'member'").run();
    expect(mfaRequirement(db, changePerson(db, "cli", member.id, { mfaException: "follow" }))).toEqual({ required: true, reason: "profile" });
    expect(mfaRequirement(db, changePerson(db, "cli", member.id, { mfaException: "never" }))).toEqual({ required: false, reason: null });
  });

  it("asks for a code of anyone whose profile holds an administrative permission, and of a person with no profile", () => {
    const auditor = activePerson(db, "auditor@example.test", "member");
    db.prepare("INSERT INTO profiles (id, kind, name, requires_code, created_at, updated_at) VALUES ('aud', 'custom', 'Auditor', 0, 1, 1)").run();
    db.prepare("INSERT INTO profile_permissions (profile_id, permission) VALUES ('aud', 'audit.view')").run();
    db.prepare("UPDATE people SET profile_id = 'aud' WHERE id = ?").run(auditor.id);
    expect(mfaRequirement(db, { profileId: "aud", mfaException: "never" })).toEqual({ required: true, reason: "permissions" });
    expect(mfaRequirement(db, { profileId: null, mfaException: "never" })).toEqual({ required: true, reason: "profile" });
  });
});
