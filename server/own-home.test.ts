import { describe, expect, it } from "vitest";

import { createOwnHome, oneOwner, ownServerOwner, selfHostedPersonName, type OwnServerFacts } from "./own-home.ts";
import type { RequestAuth } from "./request-auth.ts";
import type { SessionRecord } from "./identity/session-record.ts";
import { testSession } from "./testing/session.ts";

const solo: OwnServerFacts = { managed: false, shared: false, admins: [] };
const session = (manages: boolean, email?: string): RequestAuth => {
  const base = testSession({ permissions: manages ? ["server.manage"] : "everyday" });
  return { ...base, session: { id: "s1", label: "DmzBot app", ...(email ? { email } : {}) } as SessionRecord } as RequestAuth;
};

describe("a server of one person's own", () => {
  it("is one nobody else signs in to: never a Cloud, a team's or a hosted workspace, and never with members or a second admin", () => {
    expect(oneOwner(solo)).toBe(true);
    expect(oneOwner({ ...solo, admins: ["me@example.test"] })).toBe(true);
    expect(oneOwner({ ...solo, managed: true })).toBe(false);
    expect(oneOwner({ ...solo, shared: true })).toBe(false);
    expect(oneOwner({ ...solo, admins: ["me@example.test", "her@example.test"] })).toBe(false);
    expect(oneOwner({ ...solo, admins: ["@example.test"] }), "everyone at a domain").toBe(false);
  });

  it("answers its one owner only: a session that manages the server, by their address when the list names one", () => {
    expect(ownServerOwner(solo, session(true))).toBe(true);
    expect(ownServerOwner(solo, session(false)), "a person who only chats").toBe(false);
    expect(ownServerOwner(solo, { kind: "turn" }), "a bot's own turn, which is nobody signed in").toBe(false);
    const listed = { ...solo, admins: ["me@example.test"] };
    expect(ownServerOwner(listed, session(true, "Me@Example.test"))).toBe(true);
    expect(ownServerOwner(listed, session(true, "her@example.test"))).toBe(false);
    expect(ownServerOwner(listed, session(true))).toBe(true);
    expect(ownServerOwner({ ...solo, shared: true }, session(true))).toBe(false);
    expect(ownServerOwner({ ...solo, managed: true }, session(true))).toBe(false);
  });

  it("takes its owner's computer only while nobody else can sign in, a guest included", () => {
    let facts = solo;
    const home = createOwnHome({ facts: () => facts });
    expect(home.takesMove()).toBe(true);
    facts = { ...solo, guests: true };
    expect(home.takesMove()).toBe(false);
    facts = { ...solo, shared: true };
    expect(home.takesMove()).toBe(false);
  });

  it("names its one admin's address for shared computers, and is no server of one person's own once others sign in", () => {
    let facts = solo;
    const home = createOwnHome({ facts: () => facts });
    expect(home.ownServer()).toEqual({ admin: null });
    facts = { ...solo, admins: ["me@example.test"] };
    expect(home.ownServer()).toEqual({ admin: "me@example.test" });
    facts = { ...solo, admins: ["me@example.test", "her@example.test"] };
    expect(home.ownServer()).toBeNull();
    facts = { ...solo, shared: true };
    expect(home.ownServer()).toBeNull();
  });
});

describe("what a self-hosted server calls someone on their lines", () => {
  const profile = { name: "Ada Lovelace", email: "ada@example.test" };
  const signIn = (email?: string) => ({ label: "Chrome on Mac", ...(email ? { email } : {}) });

  it("is the profile's name for the profile's own address, and for the one admin by address", () => {
    expect(selfHostedPersonName(signIn("Ada@Example.test"), [], profile)).toBe("Ada Lovelace");
    expect(selfHostedPersonName(signIn("me@example.test"), ["me@example.test"], profile)).toBe("Ada Lovelace");
  });

  it("is someone else's address as a name, never the profile's", () => {
    expect(selfHostedPersonName(signIn("grace.hopper@example.test"), [], profile)).toBe("Grace Hopper");
    expect(selfHostedPersonName(signIn("grace@example.test"), ["me@example.test"], profile)).toBe("Grace");
  });

  it("keeps the label of a session with no address", () => {
    expect(selfHostedPersonName(signIn(), ["me@example.test"], profile)).toBe("Chrome on Mac");
  });

});
