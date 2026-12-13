import { describe, expect, it } from "vitest";

import { SENSITIVE_ACTIONS, blockedAfterRecovery } from "./sensitive-actions.ts";
import { scopesForPermissions, PERMISSIONS } from "./permissions.ts";
import { codeRequestSchema, createTokenRequestSchema, inviteRequestSchema, personPatchSchema, policyPatchSchema, roleSchema, signInRequestSchema } from "./types.ts";

describe("identity contracts", () => {
  it("knows the three factory kinds and gives the admin scope to all the permissions only", () => {
    expect(roleSchema.options).toEqual(["owner", "admin", "member"]);
    expect(scopesForPermissions(new Set(PERMISSIONS))).toEqual(["admin", "client"]);
    expect(scopesForPermissions(new Set(PERMISSIONS.slice(5)))).toEqual(["client"]);
  });

  it("never invites or changes someone into the owner", () => {
    // The profile is named by id; the server refuses the Owner profile (`grant`), and the old field is gone.
    expect(inviteRequestSchema.safeParse({ email: "a@example.test", role: "member" }).success).toBe(false);
    expect(inviteRequestSchema.safeParse({ email: "a@example.test", profileId: "member" }).success).toBe(true);
    expect(personPatchSchema.safeParse({ role: "owner" }).success).toBe(false);
    expect(policyPatchSchema.safeParse({ mfaForMembers: true }).success).toBe(false);
  });

  it("takes exactly six digits as a code", () => {
    for (const code of ["12345", "1234567", "12345a", " 23456"]) expect(codeRequestSchema.safeParse({ challengeId: "c", code }).success).toBe(false);
    expect(codeRequestSchema.safeParse({ challengeId: "c", code: "012345" }).success).toBe(true);
  });

  it("limits a script token to 30, 60 or 90 days", () => {
    for (const days of [30, 60, 90]) expect(createTokenRequestSchema.safeParse({ name: "deploy", days }).success).toBe(true);
    expect(createTokenRequestSchema.parse({ name: "deploy", days: 30 }).permissions).toEqual([]);
    expect(createTokenRequestSchema.safeParse({ name: "deploy", days: 30, permissions: ["bots.create", "bots.create"] }).success).toBe(false);
    expect(createTokenRequestSchema.safeParse({ name: "deploy", days: 30, permissions: ["tokens.create"] }).success).toBe(false);
    expect(createTokenRequestSchema.safeParse({ name: "deploy", days: 30, permissions: ["people.manage"] }).success).toBe(false);
    for (const days of [1, 91, 180]) expect(createTokenRequestSchema.safeParse({ name: "deploy", days }).success).toBe(false);
  });

  it("refuses fields it does not know", () => {
    expect(signInRequestSchema.safeParse({ email: "a@example.test", password: "x", role: "owner" }).success).toBe(false);
  });
});

describe("sensitive actions", () => {
  it("is a closed catalogue", () => {
    expect([...SENSITIVE_ACTIONS].sort()).toEqual([
      "email.change",
      "password.change",
      "person.change",
      "person.invite",
      "person.require-password-change",
      "person.reset-link",
      "person.sign-out",
      "policy.change",
      "profile.change",
      "profile.create",
      "profile.delete",
      "smtp.change",
      "token.create",
    ]);
  });

  it("leaves only the own password change open after a recovery", () => {
    expect(SENSITIVE_ACTIONS.filter((action) => !blockedAfterRecovery(action))).toEqual(["password.change"]);
  });
});
