import { afterEach, describe, expect, it } from "vitest";

import { setLocale } from "@/lib/i18n";
import ptBrPack from "@/locales/pt-br.json";
import { USER_ERROR } from "../../server/user-errors.ts";
import { profileForSession, readSessionState, type SessionState } from "./session";

afterEach(() => {
  setLocale("en");
});

describe("who the served UI is on its own machine", () => {
  const answer = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
  it("keeps the key a shared workspace gives this session's reactions, and nothing else in its place", async () => {
    const shared = { kind: "session", id: "s", label: "Ada's laptop", expiresAt: 1 };
    expect(await readSessionState(answer({ ...shared, reactor: "p_ada" }))).toEqual({ ...shared, reactor: "p_ada" });
    expect(await readSessionState(answer({ ...shared, reactor: 7 }))).toEqual(shared);
    expect(await readSessionState(answer(shared))).toEqual(shared);
  });
  it("keeps the account's language, automatic included", async () => {
    const shared = { kind: "session", id: "s", label: "Ada's laptop", expiresAt: 1 };
    expect(await readSessionState(answer({ ...shared, language: "pt-br" }))).toEqual({ ...shared, language: "pt-br" });
    expect(await readSessionState(answer({ ...shared, language: "" }))).toEqual({ ...shared, language: "" });
    expect(await readSessionState(answer({ ...shared, language: 7 }))).toEqual(shared);
  });
  it("keeps the speaker id the server gives a person, and never one it did not send", async () => {
    const shared = { kind: "session", id: "s", label: "Ada's laptop", expiresAt: 1 };
    expect(await readSessionState(answer({ ...shared, speaker: "p_ada" }))).toEqual({ ...shared, speaker: "p_ada" });
    expect(await readSessionState(answer({ ...shared, speaker: 7 }))).toEqual(shared);
  });
});

describe("the profile shown for a signed-in session", () => {
  const owner = { name: "Owner", email: "owner@example.test", avatarUrl: "/owner.png" };
  const ada: Extract<SessionState, { kind: "session" }> = { kind: "session", id: "s", label: "Ada's iPad", email: "ada@example.test", expiresAt: 1 };
  const teamAda = { ...ada, team: { id: "team-1", name: "Shared Team", role: "member" } };

  it("preserves the verified email, device label, and team membership", async () => {
    const answer: typeof fetch = async () => new Response(JSON.stringify({ ...teamAda, kind: "session" }), { status: 200 });
    expect(await readSessionState(answer)).toMatchObject(teamAda);
  });

  it("shows only the signed-in email when it differs from the configured owner", () => {
    expect(profileForSession(owner, ada, false)).toEqual({ email: "ada@example.test" });
    expect(profileForSession({ name: "Owner", avatarUrl: "/owner.png" }, ada, false)).toEqual({ email: "ada@example.test" });
    expect(profileForSession(undefined, ada, false)).toEqual({ email: "ada@example.test" });
  });

  it("keeps the configured profile when its email matches after trimming and case folding", () => {
    const matchingOwner = { ...owner, email: "  OWNER@EXAMPLE.TEST  " };
    expect(profileForSession(matchingOwner, { ...ada, email: "owner@example.test" }, false)).toBe(matchingOwner);
  });

  it("does not show the configured owner while the session is still loading", () => {
    expect(profileForSession(owner, null, true)).toBeUndefined();
  });

  it("does not show the configured owner when the session cannot be verified", () => {
    const sessions: SessionState[] = [
      { kind: "unauthenticated", error: "pair" },
      { kind: "unreachable", error: "offline" },
    ];
    for (const session of sessions) {
      expect(profileForSession(owner, session, true)).toBeUndefined();
    }
  });

  it("keeps the configured profile for someone who manages the server, with or without an email", () => {
    expect(profileForSession(owner, { kind: "session", id: "s", label: "Owner's browser", expiresAt: 1 }, true)).toBe(owner);
    expect(profileForSession(owner, ada, true)).toBe(owner);
  });

  it("keeps the person's own profile on a team, whatever /api/identity/me says or has not said yet", () => {
    const member = { name: "Ada", email: "ada@example.test" };
    for (const manages of [true, false, null]) expect(profileForSession(member, teamAda, manages)).toBe(member);
  });

  it("does not show the configured owner to someone who only manages bots, or while /me is unknown", () => {
    expect(profileForSession(owner, ada, false)).toEqual({ email: "ada@example.test" });
    expect(profileForSession(owner, ada, null)).toEqual({ email: "ada@example.test" });
  });

  it("does not show the configured owner for email-less sessions without server.manage", () => {
    const sessions: SessionState[] = [
      { kind: "session", id: "s", label: "Ada's iPad", expiresAt: 1 },
      { kind: "session", id: "s", label: "Ada's iPad", email: "  ", expiresAt: 1 },
    ];
    for (const session of sessions) {
      expect(profileForSession(owner, session, false)).toBeUndefined();
    }
  });
});

describe("a session read that the server refuses with a language key", () => {
  it("shows the active pack while the English error stays on the wire", async () => {
    setLocale("pt-br");
    const server = (async () => new Response(JSON.stringify({
      error: USER_ERROR["serverError.identity.signIn"],
      errorKey: "serverError.identity.signIn",
    }), { status: 401 })) as unknown as typeof fetch;
    expect(await readSessionState(server)).toEqual({
      kind: "unauthenticated",
      error: ptBrPack["serverError.identity.signIn"],
      errorKey: "serverError.identity.signIn",
    });
  });
});
