import { describe, expect, it } from "vitest";

import type { BotAccessLevel } from "../../shared/bot-access.ts";
import type { RosterMember } from "../peer-roster.ts";
import { createPersonalReach } from "./personal-reach.ts";

const MIRA = "mira@acme.test";
const key = (email: string) => `p_${email.replace(/\W/g, "").padEnd(22, "x").slice(0, 22)}`;
const dmzbot: RosterMember = { id: "maus", name: "DmzBot", defaultBot: { person: MIRA }, visibility: { people: [MIRA] } };
const bensDmzBot: RosterMember = { id: "ben-maus", name: "DmzBot", defaultBot: { person: "ben@acme.test" }, visibility: { people: ["ben@acme.test"] } };
const sales: RosterMember = { id: "sales", name: "Sales" };
const archive: RosterMember = { id: "archive", name: "Archive" };
const payroll: RosterMember = { id: "payroll", name: "Payroll", visibility: { people: ["ben@acme.test"] } };
const gone: RosterMember = { id: "gone", name: "Gone", hidden: true };
const bots = [dmzbot, bensDmzBot, sales, archive, payroll, gone];
const levels: Record<string, BotAccessLevel> = { sales: "chat", archive: "view", payroll: "none", gone: "chat", "ben-maus": "edit" };
const privateTo: Record<string, string | null> = { mine: key(MIRA), bens: key("ben@acme.test"), shared: null, anas: key("ana@acme.test") };

/** Whose routine each run is, and which conversation a routine turn is in now: what host/own-routine.ts answers. */
interface Routines { runs: Record<string, string | null>; turns: Record<string, boolean> }
function world(acting: string | null, behind: boolean, routines: Routines) {
  return createPersonalReach({
    routineBehind: (threadId: string) => routines.turns[threadId] === true, ownRun: (run: string) => routines.runs[run] ?? null,
    privateTo: (threadId) => privateTo[threadId] ?? null,
    personKey: key,
    level: (bot) => levels[bot.id] ?? "none",
    personBehind: () => behind,
    actingFor: () => acting,
  });
}

describe("a routine of the person's own, on their DmzBot (2026-12-17-21)", () => {
  const routines: Routines = { runs: { "run-mira": key(MIRA), "run-by-bia": null, "run-webhook": null }, turns: { mine: true } };
  const placed = (threadId: string, origin: { kind: "outside"; routine?: string; run?: string; event?: true }) => ({ id: "as_1", threadId, origin });
  const mine = (acting: string | null = null) => world(acting, false, routines);

  it("lists and hands work to a bot its person may chat with, and to no other", () => {
    expect(mine().peers(bots, dmzbot, "mine").map((bot) => bot.id)).toEqual(["sales"]);
    expect(mine().handOnProblem(dmzbot, sales, "mine", "turn")).toBeUndefined();
    expect(mine().peers(bots, dmzbot, "mine").map((bot) => bot.id), "not a bot she can only view").not.toContain("archive");
    expect(mine().refusal(dmzbot, archive, "mine")).toMatch(/view only/);
    expect(mine().reaches(dmzbot, sales, "shared"), "not from a shared chat or a room").toBe(false);
  });

  it("does so only while the turn is her own routine's: another person's Run now, a webhook or an event is not", () => {
    const other: Routines = { runs: routines.runs, turns: {} };
    expect(world(null, false, other).peers(bots, dmzbot, "mine")).toEqual([]);
    expect(world(null, false, other).handOnProblem(dmzbot, sales, "mine", "turn")).toMatch(/routine, an event or a line another app passed on/);
  });

  it("carries the work it placed, in a thread private to her, for as long as the run is still her own", () => {
    const work = (run: string, threadId = "mine", more: { event?: true } = {}) => placed(threadId, { kind: "outside", routine: "r1", run, ...more });
    expect(mine().carries(dmzbot, sales, "mine", work("run-mira"))).toBe(true);
    expect(mine().carries(dmzbot, sales, "mine", work("run-mira", "shared")), "into a room or shared chat").toBe(false);
    expect(mine().carries(dmzbot, sales, "mine", work("run-mira", "bens")), "into someone else's chat").toBe(false);
    expect(mine().carries(dmzbot, sales, "mine", work("run-by-bia")), "someone else's Run now").toBe(false);
    expect(mine().carries(dmzbot, sales, "mine", work("run-webhook"))).toBe(false);
    expect(mine().carries(dmzbot, sales, "mine", work("run-mira", "mine", { event: true })), "an event is not her routine").toBe(false);
    // Before a run is recorded for it, the turn sending it must be her own routine's, live now.
    expect(mine().carries(dmzbot, sales, "mine", placed("mine", { kind: "outside", routine: "r1" }))).toBe(true);
    expect(world(null, false, { runs: routines.runs, turns: {} }).carries(dmzbot, sales, "mine", placed("mine", { kind: "outside", routine: "r1" }))).toBe(false);
    expect(mine().carries(dmzbot, sales, "mine", placed("mine", { kind: "outside" })), "not marked as a routine's").toBe(false);
    expect(mine().carries(dmzbot, archive, "mine", work("run-mira")), "a bot she can only view").toBe(false);
    // The run no longer hers (she was deactivated, or the routine was paused): nothing already placed is carried.
    expect(world(null, false, { runs: { "run-mira": null }, turns: {} }).carries(dmzbot, sales, "mine", work("run-mira"))).toBe(false);
  });
});
