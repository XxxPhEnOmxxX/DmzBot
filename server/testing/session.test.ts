import { describe, expect, it } from "vitest";
import { may } from "../request-auth.ts";
import { holding, ownerTestSession, testSession } from "./session.ts";

describe("testSession", () => {
  it("is a session with a principal, never a loopback caller", () => {
    for (const auth of [testSession(), ownerTestSession(), holding("bots.manage")]) {
      expect(auth.kind).toBe("session");
      expect(auth.kind === "session" && auth.principal).toBeTruthy();
    }
  });

  it("answers `may` by the permissions it was given and nothing else", () => {
    expect(may(ownerTestSession(), "providers.manage")).toBe(true);
    expect(may(holding("bots.manage"), "bots.manage")).toBe(true);
    expect(may(holding("bots.manage"), "providers.manage")).toBe(false);
    expect(may(testSession(), "server.manage")).toBe(false);
  });

  it("names the person by address, on the session and on the principal", () => {
    const auth = testSession({ email: "pat@acme.test" });
    expect(auth.kind === "session" && [auth.session.email, auth.principal?.personId]).toEqual(["pat@acme.test", "pat@acme.test"]);
  });

  it("gives the admin scope only to who holds every administrative permission", () => {
    const owner = ownerTestSession();
    const member = holding("bots.manage");
    expect(owner.kind === "session" && owner.scopes).toContain("admin");
    expect(member.kind === "session" && member.scopes).not.toContain("admin");
  });
});
