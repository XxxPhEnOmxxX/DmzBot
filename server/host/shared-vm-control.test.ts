import { describe, expect, it, vi } from "vitest";

import { ComputerControl } from "../computer-control.ts";
import type { BotRecord } from "../store.ts";
import { teamComputerOwner } from "../team-computers.ts";
import { createSharedVmControl } from "./shared-vm-control.ts";

type Fixture = {
  bots?: Array<Partial<BotRecord> & { id: string }>;
  team?: Record<string, string>;
  teamTurns?: Record<string, { computerId: string; botId: string }>;
  /** threadId → the settings a running turn there uses instead of the stored bot's */
  turnBots?: Record<string, Partial<BotRecord>>;
};

const TEAM = teamComputerOwner("c1");
const LEASE = "lease-0123456789abcdef";

function fixture(f: Fixture = {}) {
  const control = new ComputerControl();
  const bots = (f.bots ?? [{ id: "ada" }]) as BotRecord[];
  const holds = createSharedVmControl({
    control,
    store: {
      get bots() { return bots; },
      bot: (id) => bots.find(bot => bot.id === id) ?? null,
    },
    turnBots: { entries: () => Object.entries(f.turnBots ?? {}).flatMap(([threadId, settings]) => {
      const stored = bots.find(bot => bot.id === settings.id);
      return stored ? [[threadId, { ...stored, ...settings }] as [string, BotRecord]] : [];
    }).values() },
    botForThread: (botId, threadId) => {
      const stored = bots.find(bot => bot.id === botId);
      return stored ? { ...stored, ...f.turnBots?.[threadId] } : null;
    },
    teamTurns: { get: (threadId) => f.teamTurns?.[threadId], values: () => Object.values(f.teamTurns ?? {}).values() },
    teamComputer: (bot) => f.team?.[bot.id],
  });
  const bot = (id: string) => bots.find(candidate => candidate.id === id)!;
  return { control, holds, bot };
}

describe("the one control key", () => {
  it.each([
    { row: "a bot's own computer", f: {}, thread: undefined, key: "ada" },
    { row: "a team's cloud computer", f: { team: { ada: "c1" } }, thread: undefined, key: TEAM },
    { row: "a turn on a team's cloud computer", f: { teamTurns: { t: { computerId: "c2", botId: "ada" } } }, thread: "t", key: teamComputerOwner("c2") },
    { row: "another bot's turn on a team's cloud computer", f: { bots: [{ id: "ada" }, { id: "bea" }], teamTurns: { t: { computerId: "c2", botId: "bea" } } }, thread: "t", key: "ada" },
  ] as Array<{ row: string; f: Fixture; thread?: string; key: string }>)("$row", ({ f, thread, key }) => {
    const { control, holds, bot } = fixture(f);
    expect(holds.keyFor(bot("ada"), thread)).toBe(key);
    expect(holds.holdKey(bot("ada"), thread)).toBe(key);
    expect(holds.holdKey(bot("ada"), thread, "vps/ada")).toBe("ada");
    expect(holds.signInKey(bot("ada"), thread ?? "t", "cloud")).toBe(holds.keyFor(bot("ada"), thread ?? "t"));
    expect(holds.signInKey(bot("ada"), "t", "browser")).toBe("ada");
    control.take(key);
    expect(holds.botSnapshot("ada").held, "the bot list tells the bot about the hold").toBe(true);
  });
});

describe("what a hold on a team's cloud computer reaches", () => {
  const pair = { bots: [{ id: "ada" }, { id: "bea" }, { id: "cy" }], team: { ada: "c1", bea: "c1" } };

  it("pauses every bot on it, through whichever of them it was taken, and no other bot", () => {
    const { control, holds, bot } = fixture(pair);
    control.take(holds.keyFor(bot("ada")));
    expect([holds.snapshot("ada").held, holds.snapshot("bea", "t").held, holds.snapshot("cy").held]).toEqual([true, true, false]);
    expect(holds.membersOf(TEAM)).toEqual(["ada", "bea"]);
    expect(holds.membersOf("cy")).toEqual(["cy"]);
    expect([holds.sharedKey(TEAM), holds.sharedKey("ada")]).toEqual([true, false]);
    expect(holds.lastTake("bea")).toBeGreaterThan(0);
  });

  it("tells a change to the bots that inherit it or run a turn on it", () => {
    const { holds } = fixture({ bots: [{ id: "ada" }, { id: "bea" }, { id: "cy" }], team: { ada: "c1" }, teamTurns: { r: { computerId: "c1", botId: "bea" } } });
    expect(holds.membersOf(TEAM)).toEqual(["ada", "bea"]);
  });

  it("pauses a running turn on it and no other conversation of that bot", () => {
    const { control, holds } = fixture({ teamTurns: { r: { computerId: "c2", botId: "ada" } } });
    control.take(teamComputerOwner("c2"));
    expect([holds.snapshot("ada", "r").held, holds.snapshot("ada", "c").held, holds.botSnapshot("ada").held]).toEqual([true, false, true]);
  });

  it("refuses deleting a bot only while a hold reaches it", () => {
    const { control, holds, bot } = fixture(pair);
    expect(holds.deletionRefusal("bea")).toBeNull();
    control.take(holds.keyFor(bot("ada")));
    expect(holds.deletionRefusal("bea")).toBe("Hand back control of this bot's computer before deleting it");
    expect(holds.deletionRefusal("cy")).toBeNull();
  });

  it("refuses moving a bot off the held computer, not a move that keeps its key", () => {
    const team: Record<string, string> = { ada: "c1" };
    const { control, holds, bot } = fixture({ team });
    control.take(TEAM);
    expect(holds.keyMovesWhileHeld(bot("ada"), { ...bot("ada"), computer: "cloud" })).toBe(false);
    expect(holds.keyMovesWhileHeld(bot("ada"), { ...bot("ada"), id: "off-team" })).toBe(true);
  });

  it.each([{ held: "ada", plea: TEAM }, { held: TEAM, plea: "ada" }])("a bot's hold on $held still shows its sign-in plea on $plea", ({ held, plea }) => {
    const { control, holds } = fixture({ team: { ada: "c1" } });
    control.take(held);
    control.requestHelp(plea, "sign in to a.example", { botId: "ada", threadId: "t", messageId: "m", site: "a.example", place: "browser" });
    expect(holds.botSnapshot("ada")).toMatchObject({ held: true, helpReason: "sign in to a.example", help: { messageId: "m" } });
    expect(holds.botSnapshot("ada").heldSinceMs).toBe(control.snapshot(held).heldSinceMs);
  });

  it("a control answer for a viewer who cannot see the asking conversation carries no sign-in request", () => {
    const { control, holds } = fixture({ team: { ada: "c1" } });
    control.requestHelp(TEAM, "sign in to a.example", { botId: "ada", threadId: "t", messageId: "m", site: "a.example", place: "cloud" });
    expect(holds.shown(control.snapshot(TEAM), "ada", (id) => id === "t")).toEqual({ held: false, helpReason: null, heldSinceMs: null });
    expect(holds.shown(control.snapshot("ada"), "ada", () => false)).toMatchObject({ helpReason: "sign in to a.example", help: { messageId: "m" } });
  });

  it.each([
    { row: "taken on the team computer through another bot", held: TEAM, release: undefined, turns: {} },
    { row: "taken during a team turn that has ended", held: teamComputerOwner("c2"), release: "t", turns: { t: { computerId: "c2", botId: "ada" } } },
  ])("a lease's check and release act on the hold it owns: $row", ({ held, release, turns }) => {
    vi.useFakeTimers();
    try {
      const teamTurns: Record<string, { computerId: string; botId: string }> = { ...(turns as Record<string, { computerId: string; botId: string }>) };
      const { control, holds, bot } = fixture({ teamTurns });
      control.acquireLease(held, LEASE, { armed: true });
      delete teamTurns.t;
      expect(holds.keyFor(bot("ada"), release)).not.toBe(held);
      vi.advanceTimersByTime(50_000);
      expect(holds.check(bot("ada"), release, LEASE)).toMatchObject({ held: true, owned: true });
      expect(holds.check(bot("ada"), release, "lease-other-0123456789").owned).toBe(false);
      vi.advanceTimersByTime(50_000);
      expect(control.snapshot(held).held, "the check renewed the hold's clock").toBe(true);
      expect(holds.release(bot("ada"), release, LEASE).released).toBe(true);
      expect(control.snapshot(held).held).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { row: "its deletion went through", gone: true },
    { row: "its deletion was cancelled", gone: false },
  ])("a bot's pleas end only when $row, and a hold on the team computer stays", ({ gone }) => {
    const bots = [{ id: "ada" }, { id: "bea" }];
    const { control, holds } = fixture({ bots, team: { bea: "c1" } });
    control.take(TEAM);
    control.requestHelp("ada", "sign in", { botId: "ada", threadId: "t", messageId: "m", site: "a.example", place: "browser" });
    if (gone) bots.splice(0, 1);
    holds.botDeleted("ada");
    expect(control.snapshot("ada").helpReason).toBe(gone ? null : "sign in");
    expect(control.snapshot(TEAM).held).toBe(true);
  });
});
