import { afterEach, describe, expect, it } from "vitest";

import { setLocale } from "@/lib/i18n";
import ptBrPack from "@/locales/pt-br.json";
import { BROWSER_SIGN_IN } from "../../server/request-auth.ts";
import { isOwnerOrAdmin, profileForSession, readSessionState, type SessionState } from "./session";

afterEach(() => {
  setLocale("en");
});

describe("who the served UI is on its own machine", () => {
  const answer = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
  it("keeps the key a shared workspace gives this session's reactions, and nothing else in its place", async () => {
    const shared = { kind: "session", id: "s", label: "Ada's laptop", scopes: ["client"], expiresAt: 1 };
    expect(await readSessionState(answer({ ...shared, reactor: "p_ada" }))).toEqual({ ...shared, reactor: "p_ada" });
    expect(await readSessionState(answer({ ...shared, reactor: 7 }))).toEqual(shared);
    expect(await readSessionState(answer(shared))).toEqual(shared);
  });
  it("is the owner on loopback unless the server says local requests are only a service", async () => {
    const owner = await readSessionState(answer({ kind: "loopback", scopes: ["admin", "client"] }));
    expect(owner).toEqual({ kind: "loopback" });
    expect(isOwnerOrAdmin(owner)).toBe(true);
    const service = await readSessionState(answer({ kind: "loopback", scopes: ["client"], trust: "service" }));
    expect(service).toEqual({ kind: "loopback", trust: "service" });
    expect(isOwnerOrAdmin(service)).toBe(false);
    expect(isOwnerOrAdmin({ kind: "session", id: "s", label: "l", scopes: ["client"], expiresAt: 1 })).toBe(false);
    expect(isOwnerOrAdmin({ kind: "session", id: "s", label: "l", scopes: ["admin", "client"], expiresAt: 1 })).toBe(true);
    expect(isOwnerOrAdmin(null)).toBe(false);
  });
  it("keeps the speaker id a shared server gives the person at this computer, and never one it did not send", async () => {
    expect(await readSessionState(answer({ kind: "loopback", scopes: ["admin", "client"], speaker: "loopback" })))
      .toEqual({ kind: "loopback", speaker: "loopback" });
    expect(await readSessionState(answer({ kind: "loopback", scopes: ["admin", "client"], speaker: 7 })))
      .toEqual({ kind: "loopback" });
    // The person at this computer always reacts as "user": a reaction key sent for them is ignored.
    expect(await readSessionState(answer({ kind: "loopback", scopes: ["admin", "client"], reactor: "loopback" })))
      .toEqual({ kind: "loopback" });
    // A service caller is a bot's shell, never a person: an id sent with it is ignored.
    expect(await readSessionState(answer({ kind: "loopback", scopes: ["client"], trust: "service", speaker: "loopback" })))
      .toEqual({ kind: "loopback", trust: "service" });
  });
});

describe("the profile shown for a signed-in session", () => {
  const owner = { name: "Owner", email: "owner@example.test", avatarUrl: "/owner.png" };
  const ada: Extract<SessionState, { kind: "session" }> = { kind: "session", id: "s", label: "Ada's iPad", email: "ada@example.test", scopes: ["client"], expiresAt: 1 };

  it("preserves the verified email, device label, and team membership", async () => {
    const answer: typeof fetch = async () => new Response(JSON.stringify({
      kind: "session", id: "s", label: "Ada's iPad", email: "ada@example.test", scopes: ["client"], expiresAt: 1,
      team: { id: "team-1", name: "Shared Team", role: "member" },
    }), { status: 200 });
    expect(await readSessionState(answer)).toMatchObject({
      kind: "session", id: "s", label: "Ada's iPad", email: "ada@example.test", scopes: ["client"], expiresAt: 1,
      team: { id: "team-1", name: "Shared Team", role: "member" },
    });
  });

  it("shows only the signed-in email when it differs from the configured owner", () => {
    expect(profileForSession(owner, ada)).toEqual({ email: "ada@example.test" });
    expect(profileForSession({ name: "Owner", avatarUrl: "/owner.png" }, ada)).toEqual({ email: "ada@example.test" });
    expect(profileForSession(undefined, ada)).toEqual({ email: "ada@example.test" });
  });

  it("keeps the configured profile when its email matches after trimming and case folding", () => {
    const matchingOwner = { ...owner, email: "  OWNER@EXAMPLE.TEST  " };
    const ownerSession = { ...ada, email: "owner@example.test" };
    expect(profileForSession(matchingOwner, ownerSession)).toBe(matchingOwner);
  });

  it("does not show the configured owner while the session is still loading", () => {
    expect(profileForSession(owner, null)).toBeUndefined();
  });

  it("does not show the configured owner when the session cannot be verified", () => {
    const sessions: SessionState[] = [
      { kind: "unauthenticated", error: "pair" },
      { kind: "unreachable", error: "offline" },
    ];
    for (const session of sessions) {
      expect(profileForSession(owner, session)).toBeUndefined();
    }
  });

  it("keeps the configured profile for loopback sessions", () => {
    expect(profileForSession(owner, { kind: "loopback" })).toBe(owner);
  });

  it("keeps the configured profile for an admin session, with or without an email, and on a Team Cloud", () => {
    expect(profileForSession(owner, { kind: "session", id: "s", label: "Owner's browser", scopes: ["admin", "client"], expiresAt: 1 })).toBe(owner);
    expect(profileForSession(owner, { ...ada, scopes: ["admin", "client"] })).toBe(owner);
    const member = { name: "Ada", email: "ada@example.test" };
    expect(profileForSession(member, { ...ada, team: { id: "team-1", name: "Shared Team", role: "member" } })).toBe(member);
  });

  it("does not show the configured owner for email-less paired sessions", () => {
    const sessions: SessionState[] = [
      { kind: "session", id: "s", label: "Ada's iPad", scopes: ["client"], expiresAt: 1 },
      { kind: "session", id: "s", label: "Ada's iPad", email: "  ", scopes: ["client"], expiresAt: 1 },
    ];
    for (const session of sessions) {
      expect(profileForSession(owner, session)).toBeUndefined();
    }
  });
});

describe("a session read that the server refuses with a language key", () => {
  it("shows the active pack while the English error stays on the wire", async () => {
    setLocale("pt-br");
    const server = (async () => new Response(JSON.stringify({
      error: BROWSER_SIGN_IN,
      errorKey: "serverError.auth.browserNotSignedIn",
    }), { status: 401 })) as unknown as typeof fetch;
    expect(await readSessionState(server)).toEqual({
      kind: "unauthenticated",
      error: ptBrPack["serverError.auth.browserNotSignedIn"],
      errorKey: "serverError.auth.browserNotSignedIn",
    });
  });
});
