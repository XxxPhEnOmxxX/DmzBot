import { describe, expect, it } from "vitest";

import type { BotAccessLevel } from "../../shared/bot-access.ts";
import { resolveTeammate, unreachableTeammate, type RosterMember } from "../peer-roster.ts";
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
function world(acting: string | null = key(MIRA), behind = true, routines?: Routines) {
  return createPersonalReach({
    ...(routines ? { routineBehind: (threadId: string) => routines.turns[threadId] === true, ownRun: (run: string) => routines.runs[run] ?? null } : {}),
    privateTo: (threadId) => privateTo[threadId] ?? null,
    personKey: key,
    level: (bot) => levels[bot.id] ?? "none",
    personBehind: () => behind,
    actingFor: () => acting,
  });
}

describe("a person's own DmzBot reaching the team's bots", () => {
  it("reaches only the bots its person may chat with, from a chat private to them", () => {
    expect(world().peers(bots, dmzbot, "mine").map((bot) => bot.id)).toEqual(["sales"]);
    expect(world().reaches(dmzbot, sales, "shared")).toBe(false);
    expect(world().reaches(dmzbot, sales, "bens")).toBe(false);
    expect(world().reaches(sales, archive, "mine"), "any other bot keeps the audience rule").toBe(false);
  });

  it("lists nothing, and hands nothing on, when its person's own request is not behind the turn", () => {
    expect(world(key(MIRA), false).peers(bots, dmzbot, "mine")).toEqual([]);
    expect(world(null).handOnProblem(dmzbot, sales, "mine", "turn")).toMatch(/routine, an event or a line another app passed on/);
    expect(world().handOnProblem(dmzbot, sales, "mine", "turn")).toBeUndefined();
  });

  it("never names a bot its person cannot see, nor another person's DmzBot", () => {
    for (const hidden of [payroll, bensDmzBot]) {
      expect(world().hides(dmzbot, hidden)).toBe(true);
      expect(world().refusal(dmzbot, hidden, "mine")).toBe(`No bot with id "${hidden.id}" — call list_bots and copy the exact id from the result`);
      expect(unreachableTeammate(bots, dmzbot, hidden.name, (bot) => world().hides(dmzbot, bot))?.id).not.toBe(hidden.id);
    }
    const wider = (reach = world()) => ({ reaches: (bot: RosterMember) => reach.listed(dmzbot, bot, "mine"), hides: (bot: RosterMember) => reach.hides(dmzbot, bot), refusal: (bot: RosterMember) => reach.refusal(dmzbot, bot, "mine") });
    const unknown = resolveTeammate(bots, dmzbot, "Nobody", undefined, undefined, wider());
    expect(resolveTeammate(bots, dmzbot, "Payroll", undefined, undefined, wider())).toEqual({ error: (unknown as { error: string }).error.replaceAll("Nobody", "Payroll") });
    expect(resolveTeammate(bots, dmzbot, "payroll", undefined, undefined, wider())).not.toEqual({ id: "payroll", byName: false });
    // "Sales" is this bot's id in another case, which names it as its id would (byName false).
    expect(resolveTeammate(bots, dmzbot, "Sales", undefined, undefined, wider())).toEqual({ id: "sales", byName: false });
    expect(resolveTeammate(bots, dmzbot, "@sales", undefined, undefined, wider())).toEqual({ id: "sales", byName: true });
  });

  it("refuses a bot its person can only view, and says so", () => {
    expect(world().reaches(dmzbot, archive, "mine")).toBe(false);
    expect(world().refusal(dmzbot, archive, "mine")).toMatch(/view only/);
  });

  it("carries placed work only in a thread private to the same person, traced to their request", () => {
    const placed = (threadId: string, kind: "user" | "outside" = "user") => ({ id: "as_1", threadId, origin: kind === "user" ? { kind, request: "pull Q3" } as const : { kind } as const });
    expect(world().carries(dmzbot, sales, "mine", placed("mine"))).toBe(true);
    expect(world().carries(dmzbot, sales, "mine", placed("shared"))).toBe(false);
    expect(world().carries(dmzbot, sales, "mine", placed("bens"))).toBe(false);
    expect(world().carries(dmzbot, sales, "mine", placed("mine", "outside"))).toBe(false);
  });

  it("hands on only in its person's own name, and leaves every other hand-off to the usual rules", () => {
    expect(() => world().checkHandOn(dmzbot, sales, "mine", key(MIRA))).not.toThrow();
    expect(() => world().checkHandOn(dmzbot, sales, "mine", key(MIRA), { threadId: "mine" })).not.toThrow();
    expect(() => world().checkHandOn(dmzbot, sales, "mine", key("ben@acme.test"))).toThrow(/person's own chats/);
    expect(() => world().checkHandOn(dmzbot, sales, "mine", key(MIRA), { threadId: "bens" })).toThrow(/person's own chats/);
    expect(() => world().checkHandOn(dmzbot, sales, "mine", key(MIRA), {})).toThrow(/person's own chats/);
    expect(() => world().checkHandOn(dmzbot, archive, "mine", key("ben@acme.test"))).not.toThrow();
    expect(() => world().checkHandOn(sales, archive, "mine", key("ben@acme.test"))).not.toThrow();
  });

  it("answers a waiting question only in its person's own chats", () => {
    expect(world().mayAnswerIn("mine", "mine")).toBe(true);
    expect(world().mayAnswerIn("mine", "bens")).toBe(false);
    expect(world().mayAnswerIn("shared", "shared")).toBe(false);
  });
});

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

describe("the department bridge", () => {
  const NOBODY = key("nobody");
  const ops: RosterMember = { id: "ops", name: "Ops", section: "Ops", visibility: { people: ["ana@acme.test"] } };
  const finance: RosterMember = { id: "finance", name: "Finance", section: "Finance", visibility: { people: ["ben@acme.test"] } };
  const sameSide: RosterMember = { id: "same-side", name: "Planner", section: "Finance", visibility: { people: ["ana@acme.test"] } };
  const bridge = (nobody: string | null = NOBODY) => createPersonalReach({
    privateTo: (threadId) => privateTo[threadId] ?? null,
    personKey: key,
    level: () => "none",
    personBehind: () => true,
    actingFor: () => key("ana@acme.test"),
    crossDepartment: (from, target) => from.section !== target.section && !from.defaultBot && !target.defaultBot,
    ...(nobody === null ? {} : { nobody }),
  });

  it("is only a hand-off across audiences that the bridge alone allows", () => {
    expect(bridge().bridgeOnly(ops, finance)).toBe(true);
    expect(bridge().bridgeOnly(ops, sameSide), "same audience").toBe(false);
    expect(bridge().bridgeOnly(dmzbot, sales), "a person's own DmzBot").toBe(false);
  });

  it("opens the receiving bot's thread for nobody, never for the person whose chat sent it", () => {
    const ana = key("ana@acme.test");
    expect(bridge().opener(ops, finance, ana)).toBe(NOBODY);
    expect(bridge().opener(ops, sameSide, ana)).toBe(ana);
    expect(bridge(null).opener(ops, finance, ana), "off a Team Cloud").toBe(ana);
    expect(() => bridge().checkHandOn(ops, finance, "shared", ana)).toThrow(/its own team chat/);
    expect(() => bridge().checkHandOn(ops, finance, "shared", NOBODY)).not.toThrow();
    expect(() => bridge().checkHandOn(ops, sameSide, "anas", ana)).not.toThrow();
  });

  it("refuses to hand work across from a private chat, whose words the other department's people would read", () => {
    expect(bridge().handOnProblem(ops, finance, "anas", "g1")).toMatch(/^This is a private chat, and work handed to Finance across departments/);
    expect(() => bridge().checkHandOn(ops, finance, "anas", NOBODY)).toThrow(/This is a private chat/);
    expect(bridge().handOnProblem(ops, finance, "shared", "g1")).toBeUndefined();
    expect(bridge().handOnProblem(ops, sameSide, "anas", "g1"), "same audience").toBeUndefined();
  });

  it("never carries placed work into a thread private to a person", () => {
    const placed = (threadId: string) => ({ id: "as_1", threadId, origin: { kind: "user", request: "pull Q3" } as const });
    expect(bridge().carries(ops, finance, "anas", placed("anas"))).toBe(false);
    expect(bridge().carries(ops, finance, "anas", placed("bens"))).toBe(false);
    expect(bridge().carries(ops, finance, "anas", placed("shared"))).toBe(true);
    expect(bridge().carries(ops, finance, "anas", { threadId: "anas" }), "not placed yet").toBe(true);
  });
});
