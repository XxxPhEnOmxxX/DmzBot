import { describe, expect, it } from "vitest";
import {
  audienceIncludes, audienceMember, BOT_MANAGERS_KEY, audienceRoom, baseBotId, isLayerId, layerAudience, layerId, mayRead, memberAudience, parseAudience,
  audienceSubject, roomAudience, serverThreadAudience, subjectAudience, threadAudienceFrom, writesInto, type Audience, type ServerConversation,
} from "./audience.ts";

const ADA = "p_adaadaadaadaadaadaada1", BEN = "p_benbenbenbenbenbenben1";
const viewer = (person: string | null, rooms: string[] = [], admin = false) => ({ admin, person, seesRoom: (id: string) => rooms.includes(id), usesSubject: (id: string) => id === "t-used" });

describe("the read rule", () => {
  const cases: Array<[Audience, Audience, boolean]> = [
    ["team", "team", true], ["team", roomAudience("r1"), true], ["team", memberAudience(ADA), true],
    [roomAudience("r1"), roomAudience("r1"), true], [roomAudience("r1"), roomAudience("r2"), false], [roomAudience("r1"), memberAudience(ADA), false], [roomAudience("r1"), "team", false],
    [memberAudience(ADA), memberAudience(ADA), true], [memberAudience(ADA), memberAudience(BEN), false], [memberAudience(ADA), roomAudience("r1"), false], [memberAudience(ADA), "team", false],
  ];
  // Two subjects of one bot carry two outsiders' data: the same people read both, and neither's turn reads the other.
  cases.push([subjectAudience("s1"), subjectAudience("s1"), true], [subjectAudience("s1"), subjectAudience("s2"), false], [subjectAudience("s1"), "team", false],
    [subjectAudience("s1"), memberAudience(ADA), false], [subjectAudience("s1"), roomAudience("s1"), false], [memberAudience(ADA), subjectAudience("s1"), false], ["team", subjectAudience("s1"), true]);
  it.each(cases)("a turn for %s may read %s: %s", (input, turn, allowed) => {
    expect(mayRead(input, turn)).toBe(allowed);
  });
  it("writes only into its own audience", () => {
    for (const turn of ["team", roomAudience("r1"), memberAudience(ADA)] as Audience[]) expect(writesInto(turn)).toBe(turn);
  });
});

describe("who an audience includes", () => {
  it("the team's: everyone; a room's: whoever sees the room, and the admins; a member's: that member only", () => {
    expect(audienceIncludes("team", viewer(null))).toBe(true);
    expect(audienceIncludes(roomAudience("r1"), viewer(ADA, ["r1"]))).toBe(true);
    expect(audienceIncludes(roomAudience("r1"), viewer(ADA, []))).toBe(false);
    expect(audienceIncludes(memberAudience(ADA), viewer(ADA))).toBe(true);
    expect(audienceIncludes(memberAudience(ADA), viewer(BEN))).toBe(false);
    expect(audienceIncludes(memberAudience(ADA), viewer(null))).toBe(false);
    expect(audienceIncludes(roomAudience("r1"), viewer(null, [], true))).toBe(true);
  });
  it("an Admin, the Owner included, never sees another person's private chat, only their own", () => {
    expect(audienceIncludes(memberAudience(ADA), viewer(BEN, [], true))).toBe(false);
    expect(audienceIncludes(memberAudience(ADA), viewer(null, [], true))).toBe(false);
    expect(audienceIncludes(memberAudience(BEN), viewer(BEN, [], true))).toBe(true);
    expect(audienceIncludes("team", viewer(BEN, [], true))).toBe(true);
  });
});

describe("who a subject's audience includes", () => {
  it("whoever uses the bot, and an Admin no more than anyone", () => {
    expect(audienceIncludes(subjectAudience("t-used"), viewer(ADA))).toBe(true);
    expect(audienceIncludes(subjectAudience("t-other"), viewer(ADA, [], true))).toBe(false);
  });
});

describe("a conversation's audience", () => {
  const markers = new Set(["p_nobodynobodynobodynob1", "p_outsideoutsideoutside1"]);
  it("is the room's in a room, the person's for a conversation they opened, and the team's for the main chat, nobody's or a marker's", () => {
    expect(threadAudienceFrom({ room: "r1", starter: ADA, markers })).toBe("room:r1");
    expect(threadAudienceFrom({ room: null, starter: ADA, markers })).toBe(`member:${ADA}`);
    expect(threadAudienceFrom({ room: undefined, starter: undefined, markers })).toBe("team");
    expect(threadAudienceFrom({ room: null, starter: "p_nobodynobodynobodynob1", markers })).toBe("team");
    expect(threadAudienceFrom({ room: null, starter: "p_outsideoutsideoutside1", markers })).toBe("team");
    expect(threadAudienceFrom({ room: null, starter: "not a key!", markers })).toBe("team");
  });
});

// ADR 0011, items 2.1 and 2.7: a server has no team conversation.
describe("a conversation's audience on a server", () => {
  const NOBODY = "p_nobodynobodynobodynob1", OUTSIDE = "p_outsideoutsideoutside1";
  const audience = (threadId: string, at: { rooms?: Record<string, string>; starters?: Record<string, string>; bots?: Record<string, ServerConversation> }) =>
    serverThreadAudience(threadId, {
      room: (id) => at.rooms?.[id], starter: (id) => at.starters?.[id], markers: new Set([NOBODY, OUTSIDE]), nobody: NOBODY, conversation: (id) => at.bots?.[id],
    });

  it("is the room's in a room, and the person's for one they opened, whoever owns the bot", () => {
    expect(audience("t", { rooms: { t: "r1" }, starters: { t: ADA } })).toBe("room:r1");
    expect(audience("t", { starters: { t: ADA }, bots: { t: { owner: BEN } } })).toBe(`member:${ADA}`);
  });
  it("is whoever manages bots' for one whose person was lost, never the bot's owner's", () => {
    expect(audience("t", { bots: { t: { owner: ADA } } })).toBe(`member:${BOT_MANAGERS_KEY}`);
    expect(audience("t", { bots: { t: { owner: BEN } } })).toBe(`member:${BOT_MANAGERS_KEY}`);
  });
  it("is nobody's on a bot with no owner, or whose owner is kept by address", () => {
    for (const owner of [null, "ada@acme.test"]) expect(audience("t", { bots: { t: { owner } } })).toBe(`member:${NOBODY}`);
  });
  it("is the room's for one a bot opened from a room, and for what that one opens", () => {
    const at = { rooms: { hall: "r1" }, starters: { work: NOBODY }, bots: { work: { owner: ADA, openedFrom: "hall" }, deeper: { owner: BEN, openedFrom: "work" } } };
    expect(audience("work", at)).toBe("room:r1");
    expect(audience("deeper", at)).toBe("room:r1");
  });
  it("is the source's person's for one a bot opened from their conversation", () => {
    expect(audience("work", { starters: { chat: ADA }, bots: { chat: { owner: BEN }, work: { owner: BEN, openedFrom: "chat" } } })).toBe(`member:${ADA}`);
  });
  it("is nobody's when the room or conversation it came from is gone, or they name each other", () => {
    expect(audience("work", { bots: { work: { owner: ADA, openedFrom: "gone" } } })).toBe(`member:${NOBODY}`);
    expect(audience("a", { bots: { a: { owner: ADA, openedFrom: "b" }, b: { owner: ADA, openedFrom: "a" } } })).toBe(`member:${NOBODY}`);
  });
  it("is the subject's for one an entry channel opened, whoever is recorded on it, and for what that one opens", () => {
    const work: ServerConversation = { owner: BEN, openedFrom: "s1" };
    const bots: Record<string, ServerConversation> = { s1: { owner: ADA, subject: true }, work, own: { owner: ADA, subject: true, ownBot: true } };
    expect(audience("s1", { bots })).toBe("subject:s1");
    expect(audience("s1", { starters: { s1: BEN }, bots })).toBe("subject:s1");
    expect(audience("work", { bots })).toBe("subject:s1");
    expect(audience("own", { starters: { own: ADA }, bots }), "a person's own DmzBot takes none").toBe(`member:${NOBODY}`);
    expect(audience("work", { bots: { work } }), "its subject is gone").toBe(`member:${NOBODY}`);
  });
  it("is its line's for one an entry channel opened, with every other session of that line, and nobody's while the lines cannot be read", () => {
    const bots: Record<string, ServerConversation> = { s1: { owner: ADA, subject: true }, s2: { owner: ADA, subject: true }, s3: { owner: ADA, subject: true }, work: { owner: BEN, openedFrom: "s2" }, chat: { owner: ADA } };
    const at = (lineOf: (id: string) => string | null) => (id: string) => serverThreadAudience(id, { room: () => undefined, starter: (one) => (one === "chat" ? ADA : undefined), markers: new Set([NOBODY]), nobody: NOBODY, conversation: (one) => bots[one], lineOf });
    const lined = at((id) => (id === "s3" ? "line-b" : "line-a"));
    expect(["s1", "s2", "s3", "work", "chat"].map(lined)).toEqual(["subject:line-a", "subject:line-a", "subject:line-b", "subject:line-a", `member:${ADA}`]);
    expect(["s1", "work", "chat"].map(at(() => null))).toEqual([`member:${NOBODY}`, `member:${NOBODY}`, `member:${ADA}`]);
    expect(at(() => "not a line!")("s1")).toBe(`member:${NOBODY}`);
  });
  it("is nobody's for one opened for nobody, and for an id no conversation has", () => {
    for (const marker of [NOBODY, OUTSIDE]) expect(audience("t", { starters: { t: marker }, bots: { t: { owner: ADA } } })).toBe(`member:${NOBODY}`);
    expect(audience("unknown", {})).toBe(`member:${NOBODY}`);
  });
});

describe("memory layers", () => {
  it("the team's layer is the bot's own folder; a room's and a member's are sibling folders that name the bot", () => {
    expect(layerId("scout", "team")).toBe("scout");
    expect(layerId("scout", roomAudience("r1"))).toBe("scout--room-r1");
    expect(layerId("scout", memberAudience(ADA))).toBe(`scout--member-${ADA}`);
    for (const id of ["scout", "scout--room-r1", `scout--member-${ADA}`]) expect(baseBotId(id)).toBe("scout");
    expect(isLayerId("scout")).toBe(false);
    expect(isLayerId("scout--room-r1")).toBe(true);
    expect(layerAudience("scout")).toBe("team");
    expect(layerAudience("scout--room-r1")).toBe("room:r1");
    expect(layerAudience(`scout--member-${ADA}`)).toBe(`member:${ADA}`);
    // A layer id is a valid bot-shaped id, so every memory reader and writer takes it unchanged.
    expect(`scout--member-${ADA}`).toMatch(/^[\w-]+$/);
  });
  it("a subject's is a sibling folder of its own", () => {
    expect(layerId("scout", subjectAudience("t-1"))).toBe("scout--subject-t-1");
    expect([isLayerId("scout--subject-t-1"), baseBotId("scout--subject-t-1"), layerAudience("scout--subject-t-1")]).toEqual([true, "scout", "subject:t-1"]);
    expect([audienceSubject("subject:t-1"), audienceSubject("room:t-1"), audienceMember("subject:t-1"), audienceRoom("subject:t-1")]).toEqual(["t-1", null, null, null]);
    expect(parseAudience("subject:t-1")).toBe("subject:t-1");
  });
  it("parses and takes apart what it made", () => {
    expect(parseAudience("team")).toBe("team");
    expect(parseAudience("room:r1")).toBe("room:r1");
    expect(parseAudience(`member:${ADA}`)).toBe(`member:${ADA}`);
    expect(parseAudience("room:")).toBeNull();
    expect(parseAudience("everyone")).toBeNull();
    expect(parseAudience(7)).toBeNull();
    expect(audienceRoom("room:r1")).toBe("r1");
    expect(audienceRoom("team")).toBeNull();
    expect(audienceMember(`member:${ADA}`)).toBe(ADA);
    expect(audienceMember("room:r1")).toBeNull();
  });
});
