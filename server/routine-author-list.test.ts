// In server mode a routine on a shared bot is its author's, and whoever manages bots may still pause or take it over
// (2026-12-17-46). A room's routine stays the room's.
import { describe, expect, it } from "vitest";

import { frameForMember, routineForViewer, routineRunVisible, routineVisible, VisibleSet, type Viewer } from "./bot-visibility.ts";
import { createTeamRoutines } from "./host/team-routines.ts";

const member = (person: string, manages?: true): Viewer => ({ kind: "member", person, ...(manages ? { manages } : {}) });
const see = (viewer: Viewer & { person?: string }, home: string | null = null) => new VisibleSet(
  [{ id: "bot", threadId: "main" }], [{ id: "room", threadId: "hall", memberIds: ["bot"] }], viewer, undefined,
  { of: () => undefined, person: viewer.person ?? null, routineHome: () => home },
);
const mine = { id: "r1", botId: "bot", name: "Ledger", createdBy: "bia", enabled: false, pausedReason: "no-author", checkTrouble: "secret error", scriptRun: { output: "secret output" } };
const run = { id: "run", routineId: "r1", botId: "bot", createdBy: "bia" };
const inRoom = { ...mine, groupId: "room" };

describe("who a routine on a shared bot is shown to", () => {
  it("is its author and who manages bots, and nobody else", () => {
    expect([see(member("bia")), see(member("carla")), see(member("boss", true))].map((one) => routineVisible(mine, one))).toEqual([true, false, true]);
  });
  it("stays its author's when its results chat is someone else's", () => {
    expect(routineVisible(mine, see(member("bia"), "carla"))).toBe(true);
  });
  it("keeps who manages bots out of one made in a conversation that lives in someone else's chat", () => {
    expect(routineVisible({ ...mine, sourceThreadId: "bia-chat" }, see(member("boss", true), "bia"))).toBe(false);
    expect(routineVisible(mine, see(member("boss", true), "bia"))).toBe(true);
    expect(routineRunVisible(run, see(member("boss", true), "bia"))).toBe(false);
  });
  it("leaves a room's routine and one with no author as they were", () => {
    expect(routineVisible(inRoom, see(member("carla")))).toBe(true);
    expect(routineVisible({ id: "r2", botId: "bot" }, see(member("carla")))).toBe(true);
  });
  it("shows its runs to its author only, not even to who manages bots", () => {
    expect([see(member("bia")), see(member("carla")), see(member("boss", true))].map((one) => routineRunVisible(run, one))).toEqual([true, false, false]);
  });
  it("shows who manages bots that it is paused and why, without its error text", () => {
    const shown = routineForViewer(mine, see(member("boss", true)));
    expect(shown).toMatchObject({ enabled: false, pausedReason: "no-author" });
    expect(JSON.stringify(shown)).not.toContain("secret");
    expect(routineForViewer(mine, see(member("bia")))).toBe(mine);
  });
  it("is withdrawn from who stops being its author, and from nobody else's stream", () => {
    const taken = { kind: "routine", routine: { ...mine, createdBy: "keeper" }, formerAuthor: "bia" };
    const sent = (viewer: Viewer & { person?: string }, frame: Record<string, unknown>) => frameForMember(frame, { visible: see(viewer) } as never, { bots: new Set(), groups: new Set() });
    expect(sent(member("bia"), taken)).toEqual({ kind: "routine.deleted", routineId: "r1" });
    expect(sent(member("carla"), taken)).toBeUndefined();
    expect(sent(member("carla"), { kind: "routine", routine: mine })).toBeUndefined();
  });
});

describe("which routines a bot's turn knows of on a server", () => {
  const private_: Record<string, string> = { "bia-chat": "bia", "carla-chat": "carla", "boss-chat": "boss" };
  const team = createTeamRoutines({
    team: false, privateTo: (threadId: string) => private_[threadId] ?? null, managesBots: (person: string) => person === "boss",
    task: () => undefined, routines: () => null, authors: null,
    roomThread: () => "hall", readsThread: (from: string) => from === "hall",
    viewOf: (person: string) => Object.assign(see(member(person, person === "boss" || undefined)), { group: () => person === "bia" }),
  } as never);
  const known = (routine: object) => ["bia-chat", "carla-chat", "boss-chat", "hall"].filter((threadId) => team.inTurn(routine as never, threadId));

  it("is its author's chats and the private chat of who manages bots", () => {
    expect(known({ botId: "bot", createdBy: "bia" })).toEqual(["bia-chat", "boss-chat"]);
  });
  // Until 2026-12-24-33 a room's routine was known to every conversation of its bot, whoever read the room.
  it("is the conversations that read the room for a room's routine", () => {
    expect(known({ botId: "bot", createdBy: "bia", groupId: "room", target: "room" })).toEqual(["bia-chat", "hall"]);
  });
  it("is every conversation for one with no author", () => {
    expect(known({ botId: "bot" })).toHaveLength(4);
  });
});
