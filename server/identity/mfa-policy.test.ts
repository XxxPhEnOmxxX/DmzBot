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
    expect(mfaRequirement(db, owner)).toEqual({ required: true, reason: "role" });
    expect(mfaRequirement(db, admin)).toEqual({ required: true, reason: "role" });
    expect(mfaRequirement(db, member)).toEqual({ required: false, reason: null });

    expect(mfaRequirement(db, changePerson(db, "cli", member.id, { mfaException: "always" }))).toEqual({ required: true, reason: "exception" });
    db.prepare("INSERT INTO settings (key, value) VALUES ('mfa_for_members', '1')").run();
    expect(mfaRequirement(db, changePerson(db, "cli", member.id, { mfaException: "follow" }))).toEqual({ required: true, reason: "server" });
    expect(mfaRequirement(db, changePerson(db, "cli", member.id, { mfaException: "never" }))).toEqual({ required: false, reason: null });
  });
});
