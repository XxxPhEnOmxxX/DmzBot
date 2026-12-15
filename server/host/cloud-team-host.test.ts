import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { BOT_MANAGERS_KEY } from "../audience.ts";
import { gitAudience, provideGitAudience } from "../github/git-access.ts";
import { personKeyOf } from "../person-key.ts";
import { createCloudTeamHost } from "./cloud-team-host.ts";

function host(team: { id: string; name: string } | null) {
  const starters = new Map([["ada-chat", "p_ada"], ["cleo-chat", "p_cleo"], ["main-chat", "nobody"]]);
  return createCloudTeamHost({
    team, dataDir: mkdtempSync(join(tmpdir(), "dmz-team-host-")),
    store: { groupByThread: (threadId) => (threadId === "room-chat" ? { id: "launch" } : undefined) },
    starters, markers: new Set(["nobody"]),
  });
}

describe("whose browser a conversation uses", () => {
  it("on a Team Cloud: the member's for her private chat, the group chat's, the team's for the bot's main chat", () => {
    const team = host({ id: "team-acme-1", name: "Acme" });
    expect(team.browserAudience("ada-chat")).toBe("member:p_ada");
    expect(team.browserAudience("cleo-chat")).toBe("member:p_cleo");
    expect(team.browserAudience("room-chat")).toBe("room:launch");
    expect(team.browserAudience("main-chat")).toBe("team");
  });

  it("elsewhere: always the bot's own, whoever opened the conversation", () => {
    const mine = host(null);
    for (const thread of ["ada-chat", "room-chat", "main-chat"]) expect(mine.browserAudience(thread)).toBe("team");
    expect(mine.viewerBrowserAudience({ threadId: "cleo-chat", sees: () => false, person: "p_ada" })).toBe("team");
  });
});

describe("whose browser a person's live view shows", () => {
  const team = host({ id: "team-acme-1", name: "Acme" });
  const sees = (visible: string[]) => (threadId: string) => visible.includes(threadId);

  it("the conversation's they look at, when they may read it; none for one hidden from them", () => {
    expect(team.viewerBrowserAudience({ threadId: "ada-chat", sees: sees(["ada-chat"]), person: "p_ada" })).toBe("member:p_ada");
    expect(team.viewerBrowserAudience({ threadId: "ada-chat", sees: sees(["ada-chat", "cleo-chat"]), person: "p_ben" }), "an admin reading Ada's chat sees Ada's browser").toBe("member:p_ada");
    expect(team.viewerBrowserAudience({ threadId: "cleo-chat", sees: sees(["ada-chat"]), person: "p_ada" })).toBeNull();
    expect(team.viewerBrowserAudience({ threadId: "room-chat", sees: sees(["room-chat"]), person: "p_cleo" })).toBe("room:launch");
  });

  it("their own with no conversation named (the phone's view), and the team's for a session that names no person", () => {
    expect(team.viewerBrowserAudience({ threadId: null, sees: () => false, person: "p_ada" })).toBe("member:p_ada");
    expect(team.viewerBrowserAudience({ threadId: null, sees: () => true, person: null })).toBe("team");
  });
});

// Server mode (2026-12-13-04, Task 5): no Cloud team, each person's conversations carry their own memory layer, folders and
// "About you", by the key of the identity.db's person.
describe("server mode: memory and folders by audience", () => {
  const ANA = personKeyOf("user-ana"), DIEGO = personKeyOf("user-diego");
  const server = () => createCloudTeamHost({
    team: null, perPerson: true, dataDir: mkdtempSync(join(tmpdir(), "dmz-server-host-")),
    store: { groupByThread: (threadId) => (threadId === "room-chat" ? { id: "launch" } : undefined), botByThread: (threadId) => (threadId === "room-work" || threadId === "orphan" || threadId === "old-main" ? scout : null) },
    starters: new Map([["ana-chat", ANA], ["diego-chat", DIEGO], ["room-work", "nobody"]]), markers: new Set(["nobody"]), nobody: "nobody",
  });
  const scout = { id: "scout", createdBy: ANA, tasks: [{ threadId: "room-work", openedBy: { botId: "fox", name: "Fox", at: 1, threadId: "room-chat" } }, { threadId: "orphan", openedBy: { botId: "fox", name: "Fox", at: 1, threadId: "gone" } }, { threadId: "old-main" }] };

  it("writes a private conversation's turn in that person's layer alone, and the room's in the room's", () => {
    const host = server();
    expect(host.layer("scout", "ana-chat")).toBe(`scout--member-${ANA}`);
    expect(host.layer("scout", "diego-chat")).toBe(`scout--member-${DIEGO}`);
    expect(host.layer("scout", "room-chat")).toBe("scout--room-launch");
    expect(host.layer("scout", "room-work"), "work a bot opened from the room").toBe("scout--room-launch");
    expect(host.layer("scout", "old-main"), "one whose person was lost: whoever manages bots', in a layer of its own").toBe(`scout--member-${BOT_MANAGERS_KEY}`);
  });

  it("gives work opened from a room nobody's notes, About you or sign-ins, the bot's owner's included", () => {
    const host = server();
    host.people.write(ANA, "Ana likes tea");
    for (const thread of ["room-work", "orphan"]) {
      expect([thread, host.ownerOf(thread), host.ownTurn(thread), host.profileFor(thread, undefined)]).toEqual([thread, null, false, undefined]);
      expect(host.memoryIds("scout", thread)).not.toContain(`scout--member-${ANA}`);
    }
    expect([host.privateTo("room-work"), host.readableFrom("room-work")("room-chat"), host.readableFrom("room-work")("ana-chat")]).toEqual([null, true, false]);
    // One whose source is gone is private to nobody, and reads no other conversation, not even another such one.
    expect([host.privateTo("orphan"), host.readableFrom("orphan")("orphan"), host.readableFrom("orphan")("no-such-chat"), host.readableFrom("orphan")("old-main")]).toEqual(["nobody", true, false, false]);
  });

  it("says which of a bot's conversations are its owner's, as of now", () => {
    const host = server();
    expect(["old-main", "diego-chat", "room-work"].map((thread) => host.ownersChat(scout, thread)), "one whose person was lost is not the owner's").toEqual([false, false, false]);
    expect([host.ownerOf("old-main"), host.ownTurn("old-main"), host.privateTo("old-main")], "and no person's own either").toEqual([null, false, BOT_MANAGERS_KEY]);
    expect(host.ownersChat({ ...scout, reportsTo: DIEGO } as typeof scout, "diego-chat")).toBe(true);
  });

  it("does not hand Ana's memory to a turn in Diego's conversation", () => {
    const host = server();
    expect(host.memoryIds("scout", "diego-chat")).toEqual([`scout--member-${DIEGO}`, "scout"]);
    expect(host.memoryIds("scout", "diego-chat")).not.toContain(`scout--member-${ANA}`);
    expect(host.readableFrom("diego-chat")("ana-chat")).toBe(false);
    expect(host.readableFrom("ana-chat")("ana-chat")).toBe(true);
  });

  it("keeps each person's About you to them, and none for the room's", () => {
    const host = server();
    expect(host.learnAbout(`scout--member-${ANA}`, () => ({ next: "Ana likes tea", count: 1 }))).toBe(1);
    expect(host.learnAbout("scout--room-launch", () => ({ next: "x", count: 1 }))).toBe(0);
    expect(host.learnAbout("scout", () => ({ next: "x", count: 1 }))).toBe(0);
    expect(host.profileFor("ana-chat", { aboutMe: "the server's" })?.aboutMe).toBe("Ana likes tea");
    expect(host.profileFor("diego-chat", { aboutMe: "the server's" })?.aboutMe).toBe("");
    expect(host.profileFor("room-chat", { aboutMe: "the server's" })).toBeUndefined();
  });

  it("gives each person their own profile, with the address of their claim", () => {
    const host = server();
    host.saveMemberProfile({ id: "user-ana", userId: "user-ana", identityPerson: true, email: "Ana@acme.test" }, { aboutMe: "Prefers short answers" });
    expect(host.memberProfile({ id: "user-ana", userId: "user-ana", identityPerson: true, email: "ana@acme.test" })).toMatchObject({ email: "ana@acme.test", aboutMe: "Prefers short answers" });
    expect(host.memberProfile({ id: "user-diego", userId: "user-diego", identityPerson: true, email: "diego@acme.test" }).aboutMe).toBe("");
  });

  it("keeps no address: reading a profile saves nothing, and a saved one leaves the address to the account", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-host-"));
    const host = createCloudTeamHost({ team: null, perPerson: true, dataDir, store: { groupByThread: () => undefined }, starters: new Map(), markers: new Set() });
    const session = { id: "user-ana", userId: "user-ana", identityPerson: true as const, email: "ana@acme.test" };
    expect(host.memberProfile(session).email).toBe("ana@acme.test");
    expect(existsSync(join(dataDir, "people"))).toBe(false);
    expect(host.saveMemberProfile(session, { aboutMe: "Prefers short answers" })).toMatchObject({ email: "ana@acme.test", aboutMe: "Prefers short answers" });
    expect(host.people.profile(ANA)).toEqual({});
  });

  it("takes the name of an identity.db session from the account: a save keeps About you and writes no name", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-host-"));
    const host = createCloudTeamHost({ team: null, perPerson: true, dataDir, store: { groupByThread: () => undefined }, starters: new Map(), markers: new Set() });
    const session = { id: "user-ana", userId: "user-ana", identityPerson: true as const, email: "ana@acme.test" };
    expect(host.saveMemberProfile(session, { name: "Somebody Else", aboutMe: "Prefers short answers" })).toMatchObject({ name: "", aboutMe: "Prefers short answers" });
    expect(host.people.profile(ANA)).toEqual({});
    expect(host.seedMemberProfile(session, { name: "From my computer" }).profile.name).toBe("");
  });

  it("uses the conversation's browser, and the person's own with none named", () => {
    const host = server();
    expect(host.browserAudience("ana-chat")).toBe(`member:${ANA}`);
    expect(host.browserAudience("room-chat")).toBe("room:launch");
    expect(host.viewerBrowserAudience({ threadId: null, sees: () => true, person: DIEGO })).toBe(`member:${DIEGO}`);
    expect(host.viewerBrowserAudience({ threadId: "ana-chat", sees: () => false, person: DIEGO })).toBeNull();
  });

  it("says the shared folder is the server's, never a team's", () => {
    const host = server();
    expect(host.sharedNotesPrompt("scout", "ana-chat")).toContain("the server's notes and skills");
    expect(host.sharedNotesPrompt("scout", "old-main")).toContain("the server's notes and skills");
  });
});

describe("server mode: folders, git and the consolidation follow the audience", () => {
  const ANA = personKeyOf("user-ana");
  const build = (perPerson: boolean, team: { id: string; name: string } | null = null) => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-host-"));
    const engineHomes = { start: vi.fn() }, box = { scopeAudiences: vi.fn() };
    const host = createCloudTeamHost({
      team, perPerson, dataDir, engineHomes, box,
      store: { groupByThread: () => undefined }, starters: new Map([["ana-chat", ANA]]), markers: new Set(["nobody"]),
    });
    return { host, dataDir, engineHomes, box };
  };

  it("starts the engines' homes, scopes the box and resolves git by the conversation's person", () => {
    const { engineHomes, box } = build(true);
    expect(engineHomes.start).toHaveBeenCalledTimes(1);
    // The provider's sign-in stays the server's, common to everyone; on a team a personal plan's is each person's own.
    expect(engineHomes.start).toHaveBeenCalledWith(expect.objectContaining({ commonSignIns: true }));
    expect(build(false, { id: "t1", name: "Acme" }).engineHomes.start).toHaveBeenCalledWith(expect.objectContaining({ commonSignIns: false }));
    expect(box.scopeAudiences).toHaveBeenCalledTimes(1);
    build(true);
    expect(gitAudience("ana-chat")).toBe(ANA);
    expect(gitAudience("main-chat")).toBeNull();
  });

  it("keeps a person's About you in people/<person>/about.json, one file for each", () => {
    const { host, dataDir } = build(true);
    host.learnAbout(`scout--member-${ANA}`, () => ({ next: "Ana likes tea", count: 1 }));
    expect(existsSync(join(dataDir, "people", ANA, "about.json"))).toBe(true);
    expect(existsSync(join(dataDir, "people", personKeyOf("user-diego"), "about.json"))).toBe(false);
  });

  it("reads nothing across conversations in server mode, and everything otherwise", () => {
    expect(build(true).host.dreamSources(() => ["a conversation"])).toEqual([]);
    expect(build(false).host.dreamSources(() => ["a conversation"])).toEqual(["a conversation"]);
  });

  it("changes nothing in local mode: one layer, the server's profile, the bot's own browser, nothing started", () => {
    provideGitAudience(null);
    const { host, engineHomes, box } = build(false);
    expect(engineHomes.start).not.toHaveBeenCalled();
    expect(box.scopeAudiences).not.toHaveBeenCalled();
    expect(gitAudience("ana-chat")).toBe("owner");
    expect(host.layer("scout", "ana-chat")).toBe("scout");
    expect(host.learnAbout("scout", () => ({ next: "x", count: 1 }))).toBe(0);
    expect(host.profileFor("ana-chat", { aboutMe: "mine" })).toEqual({ aboutMe: "mine" });
    expect(host.sharedNotesPrompt("scout", "ana-chat")).toBe("");
    expect(host.browserAudience("ana-chat")).toBe("team");
    expect(host.ownTurn("ana-chat")).toBe(false);
    expect(host.aboutPerson(`scout--member-${ANA}`)).toBeNull();
  });
});
