import { describe, expect, it } from "vitest";

import { SENSITIVE_ACTIONS, blockedAfterRecovery } from "./sensitive-actions.ts";
import { codeRequestSchema, createTokenRequestSchema, inviteRequestSchema, personPatchSchema, roleSchema, scopesForRole, signInRequestSchema } from "./types.ts";

describe("identity contracts", () => {
  it("knows three roles and maps them to today's two scopes", () => {
    expect(roleSchema.options).toEqual(["owner", "admin", "member"]);
    expect(scopesForRole("owner")).toEqual(["admin", "client"]);
    expect(scopesForRole("admin")).toEqual(["admin", "client"]);
    expect(scopesForRole("member")).toEqual(["client"]);
  });

  it("never invites or changes someone into the owner", () => {
    expect(inviteRequestSchema.safeParse({ email: "a@example.test", role: "owner" }).success).toBe(false);
    expect(inviteRequestSchema.safeParse({ email: "a@example.test", role: "member" }).success).toBe(true);
    expect(personPatchSchema.safeParse({ role: "owner" }).success).toBe(false);
  });

  it("takes exactly six digits as a code", () => {
    for (const code of ["12345", "1234567", "12345a", " 23456"]) expect(codeRequestSchema.safeParse({ challengeId: "c", code }).success).toBe(false);
    expect(codeRequestSchema.safeParse({ challengeId: "c", code: "012345" }).success).toBe(true);
  });

  it("limits a script token to 30, 60 or 90 days", () => {
    for (const days of [30, 60, 90]) expect(createTokenRequestSchema.safeParse({ name: "deploy", days }).success).toBe(true);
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
      "smtp.change",
      "token.create",
    ]);
  });

  it("leaves only the own password change open after a recovery", () => {
    expect(SENSITIVE_ACTIONS.filter((action) => !blockedAfterRecovery(action))).toEqual(["password.change"]);
  });
});
