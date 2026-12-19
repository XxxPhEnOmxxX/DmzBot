import { describe, expect, it } from "vitest";

import type { SessionRecord } from "../identity/session-record.ts";
import { sessionMember } from "./team-phone.ts";

const session = (over: Partial<SessionRecord> = {}): SessionRecord => ({
  id: "s-ada", tokenHash: "0".repeat(64), label: "Desktop", scopes: ["client"], createdAt: 1_000, lastSeenAt: 1_000, expiresAt: 9_000,
  email: "ada@acme.test", teamRole: "member", membershipAuthority: "team", ...over,
});

describe("Open on your phone, on a Team Cloud", () => {
  it("reads a member only from a session the Admin's claim opened", () => {
    expect(sessionMember(session())).toEqual({ member: { email: "ada@acme.test", role: "member" }, checkedAt: 1_000 });
    expect(sessionMember(session({ membershipAuthority: "portal" }))).toBeNull();
    expect(sessionMember(session({ email: undefined }))).toBeNull();
  });
});
