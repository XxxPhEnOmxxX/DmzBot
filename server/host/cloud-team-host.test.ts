import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { BOT_MANAGERS_KEY } from "../audience.ts";
import type { BoxAudienceScope } from "../bot-box/box.ts";
import { gitAudience } from "../github/git-access.ts";
import { personKeyOf } from "../person-key.ts";
import { workspaceDir, writeMemoryFile } from "../workspace.ts";
import { VisibleSet } from "../bot-visibility.ts";
import { createCloudTeamHost } from "./cloud-team-host.ts";
import { createDeletedOwners } from "./deleted-owners.ts";

// Server mode (2026-12-13-04, Task 5): no Cloud team, each person's conversations carry their own memory layer, folders and
// "About you", by the key of the identity.db's person.
describe("server mode: memory and folders by audience", () => {
  const ANA = personKeyOf("user-ana"), DIEGO = personKeyOf("user-diego");
  const server = () => createCloudTeamHost({
    dataDir: mkdtempSync(join(tmpdir(), "dmz-server-host-")),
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
      expect([thread, host.ownerOf(thread), host.ownTurn(thread), host.profileFor(thread)]).toEqual([thread, null, false, undefined]);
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

  it("lets the two bots of work handed on from a line read each other's part, with a memory each, and nothing else of the line it goes on in", () => {
    const by = (kind: string, threadId?: string) => ({ botId: "fox", name: "Fox", at: 1, kind, ...(threadId ? { threadId } : {}) });
    const bots = [{ id: "fox", createdBy: ANA, tasks: [{ threadId: "event", openedBy: by("channel") }] }, { id: "scout", createdBy: ANA, tasks: [{ threadId: "work", openedBy: by("work", "event") }, { threadId: "own", openedBy: by("channel") }] }];
    const LINE: Record<string, string> = { event: "a", work: "b", own: "b" };
    const host = createCloudTeamHost({
      dataDir: mkdtempSync(join(tmpdir(), "dmz-server-host-")), starters: new Map(), markers: new Set(["nobody"]), nobody: "nobody",
      store: { groupByThread: () => undefined, botByThread: (id) => bots.find(({ tasks }) => tasks.some(({ threadId }) => threadId === id)) as never },
      lines: { keyOf: (id) => LINE[id] ?? id, botOf: () => undefined, rootOf: (id) => (id === "work" ? "a" : null) },
    });
    expect([host.memoryIds("fox", "event"), host.memoryIds("scout", "work")]).toEqual([["fox--subject-a", "fox"], ["scout--subject-b", "scout"]]);
    expect([host.readableFrom("event")("work"), host.readableFrom("work")("event"), host.readableFrom("event")("own"), host.readableFrom("own")("event")]).toEqual([true, true, false, false]);
    expect([host.subjectOf("work"), host.workOf("work"), host.sameWork("work", "event"), host.sameWork("own", "event")]).toEqual(["b", "a", true, false]);
  });

  it("still shows a person their own deleted conversation, and nobody one of work handed on", () => {
    const store = { threadsGoing: (_ids: readonly string[]) => {}, onChange: (tell: (change: never) => void) => { told = tell; return () => {}; } }, dataDir = mkdtempSync(join(tmpdir(), "dmz-server-host-"));
    let told: (change: never) => void = () => {}, held: any[] = [{ id: "scout", createdBy: ANA, tasks: [{ threadId: "mine" }, { threadId: "work", openedBy: { botId: "fox", name: "Fox", at: 1, kind: "work", threadId: "event" } }] }];
    const host = createCloudTeamHost({
      dataDir, starters: new Map([["mine", ANA]]), markers: new Set(["nobody"]), nobody: "nobody", store: { groupByThread: () => undefined, botByThread: (id) => held.find(({ tasks }) => tasks.some((task: { threadId: string }) => task.threadId === id)) },
      lines: { keyOf: (id) => (id === "work" ? "b" : id), botOf: () => "scout", rootOf: (id) => (id === "work" ? "a" : null), rootsOf: () => [] },
    });
    const owners = createDeletedOwners({ dataDir, nobody: "nobody", privateTo: host.privateTo, roomOf: () => undefined, roomExists: () => false, hasRoutine: () => false, roomViewers: () => [], isActive: () => true });
    owners.install(store as never);
    store.threadsGoing(["mine", "work"]);
    const kept = held; held = [];
    for (const threadId of ["mine", "work"]) told({ type: "thread.deleted", threadId, botId: "scout" } as never);
    const viewer = { kind: "member", email: "ana@example.test", person: ANA } as const, base = host.audiencesFor(viewer)!, set = new VisibleSet(kept.map((bot) => ({ ...bot, tasks: [] })) as never, [], viewer, undefined, owners.audiences(base));
    expect(owners.audiences(base).source?.("mine"), "it was handed on by nobody").toBeUndefined();
    expect(["mine", "work"].map((id) => set.hides(id)), "refused").toEqual([false, true]);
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
    expect(host.profileFor("ana-chat")?.aboutMe).toBe("Ana likes tea");
    expect(host.profileFor("diego-chat")?.aboutMe).toBe("");
    expect(host.profileFor("room-chat")).toBeUndefined();
  });

  it("gives each person their own profile, with the address of their claim", () => {
    const host = server();
    host.saveMemberProfile({ id: "user-ana", userId: "user-ana", identityPerson: true, email: "Ana@acme.test" }, { aboutMe: "Prefers short answers" });
    expect(host.memberProfile({ id: "user-ana", userId: "user-ana", identityPerson: true, email: "ana@acme.test" })).toMatchObject({ email: "ana@acme.test", aboutMe: "Prefers short answers" });
    expect(host.memberProfile({ id: "user-diego", userId: "user-diego", identityPerson: true, email: "diego@acme.test" }).aboutMe).toBe("");
  });

  it("keeps no address: reading a profile saves nothing, and a saved one leaves the address to the account", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-host-"));
    const host = createCloudTeamHost({ dataDir, store: { groupByThread: () => undefined }, starters: new Map(), markers: new Set() });
    const session = { id: "user-ana", userId: "user-ana", identityPerson: true as const, email: "ana@acme.test" };
    expect(host.memberProfile(session).email).toBe("ana@acme.test");
    expect(existsSync(join(dataDir, "people"))).toBe(false);
    expect(host.saveMemberProfile(session, { aboutMe: "Prefers short answers" })).toMatchObject({ email: "ana@acme.test", aboutMe: "Prefers short answers" });
    expect(host.people.profile(ANA)).toEqual({});
  });

  it("takes the name of an identity.db session from the account: a save keeps About you and writes no name", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-host-"));
    const host = createCloudTeamHost({ dataDir, store: { groupByThread: () => undefined }, starters: new Map(), markers: new Set() });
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

describe("server mode: a channel's subject", () => {
  it("is told that the shared folder is read-only, and never to save there what it learns", () => {
    const bot = { id: "scout", name: "Scout", tasks: [{ threadId: "s-1", openedBy: { kind: "channel", botId: "scout", name: "Scout", at: 1 } }] };
    const host = createCloudTeamHost({ dataDir: mkdtempSync(join(tmpdir(), "dmz-server-host-")), store: { groupByThread: () => undefined, botByThread: (id: string) => (id === "s-1" ? bot : undefined), bots: [bot] } as never, starters: new Map(), markers: new Set(["nobody"]) });
    const text = host.sharedNotesPrompt("scout", "s-1");
    expect(text).toContain("read-only");
    expect(text).not.toContain("Save what you learn");
  });
});

describe("server mode: folders, git and the consolidation follow the audience", () => {
  const ANA = personKeyOf("user-ana");
  const build = () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-host-"));
    const engineHomes = { start: vi.fn() }, box = { scopeAudiences: vi.fn() };
    const host = createCloudTeamHost({
      dataDir, engineHomes, box,
      store: { groupByThread: () => undefined }, starters: new Map([["ana-chat", ANA]]), markers: new Set(["nobody"]),
    });
    return { host, dataDir, engineHomes, box };
  };

  it("starts the engines' homes, scopes the box and resolves git by the conversation's person", () => {
    const { engineHomes, box } = build();
    expect(engineHomes.start).toHaveBeenCalledTimes(1);
    // The provider's sign-in is the server's, common to everyone: there is nothing to ask for, and no one's own.
    expect(Object.keys(engineHomes.start.mock.calls[0]![0]).sort()).toEqual(["audienceOf", "dataDir", "threads"]);
    expect(box.scopeAudiences).toHaveBeenCalledTimes(1);
    build();
    expect(gitAudience("ana-chat")).toBe(ANA);
    expect(gitAudience("main-chat")).toBeNull();
  });

  it("gives each box its conversation's own memory folder, written as the turn's policy says at that moment", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-host-")), box = { scopeAudiences: vi.fn() }, asked: string[] = [];
    let write = false;
    createCloudTeamHost({
      dataDir, box, store: { groupByThread: (threadId) => (threadId === "room-chat" ? { id: "launch" } : undefined) },
      starters: new Map([["ana-chat", ANA]]), markers: new Set(["nobody"]),
      memoryWrites: (botId, threadId) => { asked.push(`${botId}/${threadId}`); return write; },
    });
    const scope = box.scopeAudiences.mock.calls[0]![0] as BoxAudienceScope;
    const memory = (threadId: string) => scope({ threadId, botId: "scout", sharedProcess: false })?.memory;
    expect(memory("room-chat")).toEqual({ source: workspaceDir("scout--room-launch"), write: false });
    write = true;
    expect(memory("room-chat")).toEqual({ source: workspaceDir("scout--room-launch"), write: true });
    expect(memory("ana-chat")).toEqual({ source: workspaceDir(`scout--member-${ANA}`), write: true });
    expect(asked).toEqual(["scout/room-chat", "scout/room-chat", "scout/ana-chat"]);
  });

  describe("a bot with its memory off (2026-12-23-13)", () => {
    const at = (memoryOn?: (botId: string) => boolean) => {
      const box = { scopeAudiences: vi.fn() };
      const host = createCloudTeamHost({
        dataDir: mkdtempSync(join(tmpdir(), "dmz-server-host-")), box, store: { groupByThread: (threadId) => (threadId === "room-chat" ? { id: "launch" } : undefined) },
        starters: new Map([["ana-chat", ANA]]), markers: new Set(["nobody"]), memoryWrites: () => true, ...(memoryOn ? { memoryOn } : {}),
      });
      return { host, scope: box.scopeAudiences.mock.calls[0]![0] as BoxAudienceScope };
    };

    it("has no conversation's memory folder in its boxes, and only that bot", () => {
      let on = false;
      const { scope } = at((botId) => botId !== "scout" || on);
      const memory = (botId: string, threadId: string) => scope({ threadId, botId, sharedProcess: false })?.memory;
      expect([memory("scout", "ana-chat"), memory("scout", "room-chat")]).toEqual([undefined, undefined]);
      expect(memory("fox", "ana-chat")).toBeDefined();
      expect(scope({ threadId: "ana-chat", botId: "scout", sharedProcess: false })?.memoryOff).toBe(true);
      expect(scope({ threadId: "ana-chat", botId: "fox", sharedProcess: false })).not.toHaveProperty("memoryOff");
      expect(existsSync(join(workspaceDir("scout"), "MEMORY.md")), "what the box covers is there").toBe(true);
      on = true;
      expect(memory("scout", "ana-chat"), "asked again each time").toBeDefined();
    });

    it("is told neither the common notes nor to save what it learns, and still that the folder is read-only", () => {
      writeMemoryFile("scout", "- The common herring");
      const { host } = at(() => false);
      for (const threadId of ["ana-chat", "room-chat"]) {
        const text = host.sharedNotesPrompt("scout", threadId);
        expect(text).not.toMatch(/herring|notes|[Ss]ave|memory/);
        expect(text).toContain("the server's skills: in this conversation they are read-only, and writing there fails. Make files in your working folder.");
      }
    });

    it("is told the common notes alone where it has no files, with no word of a folder nor where one is", () => {
      writeMemoryFile("scout", "- The common herring");
      const { host } = at();
      expect(host.sharedNotesPrompt("scout", "ana-chat", { files: false })).toBe("\n\nthe server's shared notes with you (read-only here; what you save in this conversation stays with it):\n- The common herring");
      expect(at(() => false).host.sharedNotesPrompt("scout", "ana-chat", { files: false })).toBe("");
      writeMemoryFile("scout", "");
      expect(host.sharedNotesPrompt("scout", "ana-chat", { files: false })).toBe("");
    });

    it("with its memory on is told the same bytes as before", () => {
      writeMemoryFile("scout", "- The common herring");
      const before = `\n\nYour shared folder (${workspaceDir("scout")}) holds the server's notes and skills: in this conversation they are read-only, and writing there fails. Save what you learn here with your memory tools, and make files in your working folder.`
        + "\n\nthe server's shared notes with you (read-only here; what you save in this conversation stays with it):\n- The common herring";
      expect([at().host, at(() => true).host].map((host) => host.sharedNotesPrompt("scout", "ana-chat"))).toEqual([before, before]);
    });
  });

  it("keeps a person's About you in people/<person>/about.json, one file for each", () => {
    const { host, dataDir } = build();
    host.learnAbout(`scout--member-${ANA}`, () => ({ next: "Ana likes tea", count: 1 }));
    expect(existsSync(join(dataDir, "people", ANA, "about.json"))).toBe(true);
    expect(existsSync(join(dataDir, "people", personKeyOf("user-diego"), "about.json"))).toBe(false);
  });

  it("reads nothing across conversations", () => {
    expect(build().host.dreamSources(() => ["a conversation"])).toEqual([]);
  });
});
