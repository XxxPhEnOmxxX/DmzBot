import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";

import type { AgentLink, LinkPolicy } from "../../shared/agent-link.ts";
import type { BotAccessLevel } from "../../shared/bot-access.ts";
import { createPersonalReach, type PersonalReach } from "../host/personal-reach.ts";
import { createRoomAccess } from "../host/room-access.ts";
import { resolveTeammate, setDepartmentWall, setUnitWall, type RosterMember } from "../peer-roster.ts";
import { createUnitWall } from "../unit-wall.ts";
import { factsOf, linkRecord, world } from "./fixtures.ts";
import { createReach } from "./reach.ts";

const EMAIL: Record<string, string> = { mira: "mira@acme.test", ben: "ben@acme.test", ana: "ana@acme.test" };
const key = (email: string) => `p_${email.replace(/\W/g, "").padEnd(22, "x").slice(0, 22)}`;
const keyOfPerson = (id: string) => key(EMAIL[id]!);

const mira: RosterMember = { id: "maus", name: "DmzBot", defaultBot: { person: EMAIL.mira! }, visibility: { people: [EMAIL.mira!] } };
const ben: RosterMember = { id: "ben-maus", name: "Ben's DmzBot", defaultBot: { person: EMAIL.ben! }, visibility: { people: [EMAIL.ben!] } };
const sales: RosterMember = { id: "sales", name: "Sales" };
const stock: RosterMember = { id: "stock", name: "Stock", section: "ops" };
const desk: RosterMember = { id: "desk", name: "Desk", section: "support" };
const archive: RosterMember = { id: "archive", name: "Archive" };
const payroll: RosterMember = { id: "payroll", name: "Payroll", visibility: { people: [EMAIL.ben!] } };
const gone: RosterMember = { id: "gone", name: "Gone", hidden: true };
const bots = [mira, ben, sales, stock, desk, archive, payroll, gone];
const LEVELS: Record<string, BotAccessLevel> = { sales: "chat", stock: "chat", archive: "view", payroll: "none", gone: "chat", "ben-maus": "edit" };
const PRIVATE: Record<string, string | null> = { mine: keyOfPerson("mira"), bens: keyOfPerson("ben"), anas: keyOfPerson("ana"), shared: null };
const THREADS = Object.keys(PRIVATE);

interface Turn { behind?: boolean; acting?: string | null; links?: AgentLink[]; policy?: LinkPolicy; bridge?: boolean; mayAsk?: string[] }

const personal = ({ behind = true, acting = keyOfPerson("mira"), bridge = true }: Turn = {}) => createPersonalReach({
  privateTo: (threadId) => PRIVATE[threadId] ?? null,
  personKey: key,
  level: (bot) => LEVELS[bot.id] ?? "none",
  personBehind: () => behind,
  actingFor: () => acting,
  routineBehind: () => false,
  // The bridge between departments, which the admin turns on (shared/departments.ts).
  crossDepartment: (from, to) => bridge && !from.defaultBot && !to.defaultBot && Boolean(from.section && to.section) && from.section !== to.section,
  nobody: "nobody",
});

const facts = () => {
  const at = world();
  at.personalBots = new Map([["maus", "mira"], ["ben-maus", "ben"]]);
  at.bots = new Set(bots.map((bot) => bot.id));
  at.managers = new Set(["gina"]);
  return factsOf(at);
};

const door = (turn: Turn = {}) => createReach(personal(turn), {
  links: () => turn.links ?? [],
  policy: () => turn.policy ?? "owners",
  facts: facts(),
  keyOfPerson,
  privateTo: (threadId) => PRIVATE[threadId] ?? null,
  personBehind: () => turn.behind ?? true,
  linkIdOf: (threadId) => (threadId.startsWith("link-") ? threadId.slice("link-".length) : null),
  mayAsk: (_botId, _threadId, target) => turn.mayAsk?.includes(target.id) === true,
  now: () => 100,
});

afterEach(() => { setDepartmentWall(null); setUnitWall(null); });

const thrown = (run: () => void) => { try { run(); return null; } catch (error) { return (error as Error).message; } };
/** Everything the server asks about a hand-off, for every pair of bots in every conversation. */
type Door = Omit<PersonalReach, "hides"> & { hides(from: RosterMember, to: RosterMember, threadId?: string): boolean };
const answers = (reach: Door) => bots.flatMap((from) => THREADS.flatMap((threadId) => [
  [from.id, threadId, "peers", reach.peers(bots, from, threadId).map((bot) => bot.id)],
  ...bots.map((to) => [
    from.id, threadId, to.id,
    reach.hides(from, to, threadId),
    reach.reaches(from, to, threadId),
    reach.listed(from, to, threadId),
    reach.crossDepartment(from, to),
    reach.bridgeOnly(from, to),
    reach.handOnProblem(from, to, threadId, "turn"),
    reach.refusal(from, to, threadId),
    reach.carries(from, to, threadId, { threadId }),
    reach.carries(from, to, threadId, { id: "as_1", threadId, origin: { kind: "user", request: "x" } }),
    reach.opener(from, to, "usual"),
    thrown(() => reach.checkHandOn(from, to, threadId, PRIVATE[threadId] ?? "usual")),
  ]),
]));

const link = (over: Partial<AgentLink>) => linkRecord({ from: { kind: "person", id: "mira" }, to: { kind: "person", id: "ben" }, requestedBy: "mira", grantedBy: "ben", ...over });

describe("with no link that applies, the door answers exactly as before", () => {
  const inert = [
    link({ id: "pending", state: "pending", grantedBy: null, grantedAt: null }),
    link({ id: "paused", toPausedBy: "ben" }),
    link({ id: "expired", expiresAt: 100 }),
    link({ id: "ended", state: "ended", endedAt: 1 }),
    link({ id: "lost", mode: "granted", released: { sources: ["calendar"] }, grantedBy: "ana" }),
  ];
  it.each<[string, Turn]>([
    ["no link at all", {}],
    ["links that are not active", { links: inert }],
    ["the installation says nobody", { links: [link({})], policy: "nobody" }],
    ["no person behind the turn", { links: [link({}), link({ id: "s", from: { kind: "bot", id: "sales" }, to: { kind: "bot", id: "payroll" }, grantedBy: "gina" })], behind: false, acting: null }],
  ])("%s", (_name, turn) => {
    expect(answers(door(turn))).toEqual(answers(personal(turn)));
  });

  it("including with departments walled off and the bridge off", () => {
    setDepartmentWall({ allows: (from, to) => (from.section ?? "") === (to.section ?? ""), refusal: () => "walled", ruleRefusal: () => null, reach: () => "closed" });
    expect(answers(door({ bridge: false }))).toEqual(answers(personal({ bridge: false })));
  });
});

const wider = (reach: Door, from: RosterMember, threadId: string) => ({
  reaches: (bot: RosterMember) => reach.listed(from, bot, threadId),
  hides: (bot: RosterMember) => reach.hides(from, bot, threadId),
  refusal: (bot: RosterMember) => reach.refusal(from, bot, threadId),
});

describe("an active link between two people's agents", () => {
  const linked = () => door({ links: [link({})] });

  it("lists the other person's agent from a private chat of the asking person, marked", () => {
    expect(linked().peers(bots, mira, "mine").map((bot) => bot.id)).toContain("ben-maus");
    expect(linked().byLink(mira, ben, "mine")).toBe(true);
    expect(linked().byLink(mira, sales, "mine")).toBe(false);
    expect(resolveTeammate(bots, mira, "ben-maus", undefined, wider(linked(), mira, "mine"))).toEqual({ id: "ben-maus", byName: false });
    expect(resolveTeammate(bots, mira, "Ben's DmzBot", undefined, wider(linked(), mira, "mine"))).toEqual({ id: "ben-maus", byName: true });
  });

  it.each(["shared", "anas", "bens"])("stays unnamed in a chat that is not theirs (%s)", (threadId) => {
    expect(linked().listed(mira, ben, threadId)).toBe(false);
    expect(linked().hides(mira, ben, threadId)).toBe(true);
  });

  it("goes one way", () => {
    expect(linked().listed(ben, mira, "bens")).toBe(false);
  });

  it("sends, and asks the link again for work placed in its conversation", () => {
    const reach = linked();
    expect(reach.handOnProblem(mira, ben, "mine", "turn")).toBeUndefined();
    expect(reach.refusal(mira, ben, "mine")).toBeNull();
    expect(reach.carries(mira, ben, "mine", { threadId: "mine" })).toBe(true);
    expect(() => reach.checkHandOn(mira, ben, "mine", keyOfPerson("ben"))).not.toThrow();
    expect(reach.linkFor(mira, ben, "mine", "consult")?.id).toBe("l1");
    expect(reach.linkFor(mira, ben, "mine", "work")?.id).toBe("l1");
  });

  const placed = { id: "as_1", threadId: "link-l1", origin: { kind: "user" as const, request: "x" } };

  it("says nothing about work that is not in a link's conversation", () => {
    expect(linked().linkProblem(mira, ben, "mine", { id: "as_1", threadId: "mine" })).toBeUndefined();
    expect(linked().linkProblem(mira, ben, "mine", placed)).toBeNull();
  });

  it.each<[string, Partial<AgentLink>]>([
    ["undone", { state: "ended", endedAt: 5 }],
    ["paused", { toPausedBy: "ben" }],
    ["expired", { expiresAt: 100 }],
    ["granted by who lost the power", { grantedBy: "ana" }],
  ])("lets nothing back once it is %s", (_name, over) => {
    const reach = door({ links: [link(over)] });
    expect(reach.linkProblem(mira, ben, "mine", placed)).toMatch(/no longer allows/);
  });

  it("reaches nobody through a link from a conversation that answers one", () => {
    expect(linked().listed(mira, ben, "link-l1")).toBe(false);
  });
});

describe("an active link between shared bots", () => {
  const toPayroll = link({ from: { kind: "bot", id: "sales" }, to: { kind: "bot", id: "payroll" }, grantedBy: "gina" });
  const linked = (turn: Turn = {}) => door({ links: [toPayroll], ...turn });

  it("reaches a bot shared with different people, only with a person behind the turn", () => {
    expect(personal().peers(bots, sales, "shared").map((bot) => bot.id)).not.toContain("payroll");
    expect(linked().peers(bots, sales, "shared").map((bot) => bot.id)).toContain("payroll");
    expect(linked().byLink(sales, payroll, "shared")).toBe(true);
    expect(linked({ behind: false }).listed(sales, payroll, "shared")).toBe(false);
  });

  it("changes nothing between bots the base rule already lets talk", () => {
    const toStock = door({ links: [link({ from: { kind: "bot", id: "sales" }, to: { kind: "bot", id: "stock" }, grantedBy: "gina" })] });
    expect(toStock.byLink(sales, stock, "shared")).toBe(false);
    expect(toStock.handOnProblem(sales, stock, "shared", "turn")).toBeUndefined();
  });

  it("does not pass over the team's own rules", () => {
    setDepartmentWall({ allows: () => true, refusal: () => null, ruleRefusal: () => "rules", reach: () => "open" });
    expect(linked().listed(sales, payroll, "shared")).toBe(false);
  });
});

describe("the door in a room", () => {
  const problem = (reach: PersonalReach, to: RosterMember) => {
    const store = {
      bot: (id: string) => bots.find((bot) => bot.id === id),
      group: () => undefined,
      groupByThread: () => undefined,
      taskByThread: () => ({ threadId: "shared" }),
    } as never;
    const access = createRoomAccess({ store, privateTo: (threadId) => PRIVATE[threadId] ?? null, personalReach: () => reach });
    return access.roomHandoffProblem({ threadId: "there", botId: to.id }, { threadId: "shared", botId: "sales" });
  };

  it("lets a link through, apart or walled", () => {
    const link1 = link({ from: { kind: "bot", id: "sales" }, to: { kind: "bot", id: "payroll" }, grantedBy: "gina" });
    expect(problem(door({ links: [link1] }), payroll)).toBeUndefined();
    setDepartmentWall({ allows: (from, to) => (from.section ?? "") === (to.section ?? ""), refusal: () => "walled", ruleRefusal: () => null, reach: () => "closed" });
    const link2 = link({ from: { kind: "bot", id: "sales" }, to: { kind: "bot", id: "stock" }, grantedBy: "gina" });
    expect(problem(door({ links: [], bridge: false }), stock)).toBe("walled");
    expect(problem(door({ links: [link2], bridge: false }), stock)).toBeUndefined();
  });
});

describe("one door", () => {
  it("is what the server builds its reach through", () => {
    const index = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
    expect(index.match(/createPersonalReach\(/g)).toHaveLength(1);
    expect(index).toContain("createLinkReach(createPersonalReach(");
  });
});

describe("a link from a group's people", () => {
  const salesPeople = { kind: "group" as const, id: "sales", scope: "people" as const };
  const toArchive = () => linkRecord({ id: "g1", from: salesPeople, to: { kind: "bot", id: "payroll" }, requestedBy: "gina", grantedBy: "gina" });
  const grouped = (members: Record<string, string[]>, links: AgentLink[] = [toArchive()], policy: LinkPolicy = "owners") => {
    const at = world();
    at.personalBots = new Map([["maus", "mira"], ["ben-maus", "ben"]]);
    at.bots = new Set(bots.map((bot) => bot.id));
    at.managers = new Set(["gina"]);
    at.members = new Map(Object.entries(members));
    return createReach(personal(), {
      links: () => links, policy: () => policy, facts: factsOf(at), keyOfPerson,
      privateTo: (threadId) => PRIVATE[threadId] ?? null, personBehind: () => true,
      linkIdOf: (threadId) => (threadId.startsWith("link-") ? threadId.slice("link-".length) : null), now: () => 100,
    });
  };

  it("is used by the own agent of who is in the group now, and by no one else", () => {
    expect(grouped({ mira: ["sales"] }).byLink(mira, payroll, "mine")).toBe(true);
    expect(grouped({ mira: [] }).byLink(mira, payroll, "mine")).toBe(false);
    expect(grouped({ mira: ["north"] }).byLink(mira, payroll, "mine")).toBe(false);
    expect(grouped({ mira: ["sales"] }).byLink(stock, payroll, "mine")).toBe(false);
    expect(grouped({ mira: ["sales"] }).byLink(mira, payroll, "shared")).toBe(false);
  });

  it("gives nothing back once who asked left the group", () => {
    const members: Record<string, string[]> = { mira: ["sales"] };
    const links = [toArchive()];
    const problem = () => grouped(members, links).linkProblem(mira, payroll, "mine", { id: "n1", threadId: "link-g1" });
    expect(problem()).toBeNull();
    members.mira = [];
    expect(problem()).toMatch(/no longer allows/);
  });

  it("does not stand for a group's bots, whatever the group", () => {
    const botsOfSales = linkRecord({ id: "g2", from: { kind: "group", id: "sales", scope: "bots-all" }, to: { kind: "bot", id: "payroll" }, grantedBy: "gina" });
    expect(grouped({ mira: ["sales"] }, [botsOfSales]).byLink(mira, payroll, "mine")).toBe(false);
  });
});

describe("a link between two groups' bots", () => {
  // North: Lead coordinates, Clerk does not, Deep sits in a group under it. Money: Boss coordinates, Vault does not.
  const restricted = { people: [EMAIL.ben!] };
  const lead: RosterMember = { id: "lead", name: "Lead", unitId: "north" };
  const clerk: RosterMember = { id: "clerk", name: "Clerk", unitId: "north" };
  const deep: RosterMember = { id: "deep", name: "Deep", unitId: "north-deep" };
  const boss: RosterMember = { id: "boss", name: "Boss", unitId: "money", visibility: restricted };
  const vault: RosterMember = { id: "vault", name: "Vault", unitId: "money", visibility: restricted };
  const members = [lead, clerk, deep, boss, vault];
  const between = (scope: "bots-coordinator" | "bots-all", over: Partial<AgentLink> = {}) => linkRecord({
    id: "gg", from: { kind: "group", id: "north", scope }, to: { kind: "group", id: "money", scope }, requestedBy: "gina", grantedBy: "gina", ...over,
  });
  const at = () => {
    const known = world();
    known.bots = new Set(members.map((bot) => bot.id));
    known.leads = new Map([["north", "sam"], ["money", "gina"]]);
    known.coordinated = new Set(["north", "money"]);
    known.botGroups = new Map(members.map((bot) => [bot.id, bot.unitId!]));
    known.coordinators = new Map([["north", "lead"], ["money", "boss"]]);
    return known;
  };
  const opened = (links: AgentLink[], known = at(), policy: LinkPolicy = "owners") => createReach(personal(), {
    links: () => links, policy: () => policy, facts: factsOf(known), keyOfPerson,
    privateTo: (threadId) => PRIVATE[threadId] ?? null, personBehind: () => true,
    linkIdOf: (threadId) => (threadId.startsWith("link-") ? threadId.slice("link-".length) : null), now: () => 100,
  });

  it("lets only the coordinator ask the other group's coordinator", () => {
    const reach = opened([between("bots-coordinator")]);
    expect(reach.byLink(lead, boss, "shared")).toBe(true);
    expect(reach.byLink(clerk, boss, "shared")).toBe(false);
    expect(reach.byLink(lead, vault, "shared")).toBe(false);
    expect(reach.byLink(deep, boss, "shared")).toBe(false);
    expect(reach.listed(boss, lead, "shared")).toBe(false); // one way
  });

  it("lets every bot of each group when the link says all, and none from a group under it", () => {
    const reach = opened([between("bots-all")]);
    expect(reach.byLink(clerk, vault, "shared")).toBe(true);
    expect(reach.byLink(lead, boss, "shared")).toBe(true);
    expect(reach.byLink(deep, boss, "shared")).toBe(false);
    expect(reach.byLink(mira, boss, "mine")).toBe(false);
  });

  it("follows the coordinator and the bot's group as they are now", () => {
    const known = at();
    const links = [between("bots-coordinator")];
    known.coordinators.set("north", "clerk");
    expect(opened(links, known).byLink(lead, boss, "shared")).toBe(false);
    expect(opened(links, known).byLink(clerk, boss, "shared")).toBe(true);
    known.coordinators.delete("north");
    known.coordinated.delete("north");
    expect(opened(links, known).byLink(clerk, boss, "shared")).toBe(false);
    const moved = at();
    moved.botGroups.set("vault", "north");
    expect(opened([between("bots-all")], moved).byLink(clerk, vault, "shared")).toBe(false);
  });

  it("passes over groups kept apart, and stops at the installation's nobody", () => {
    const known = at();
    const units = new Map([["north", { parentId: null }], ["money", { parentId: null }]]);
    setUnitWall(createUnitWall({ reach: () => "closed", units: () => units, coordinators: () => known.coordinators }));
    const open = { ...boss, visibility: undefined };
    expect(opened([], known).listed(lead, open, "shared")).toBe(false);
    expect(opened([between("bots-coordinator")], known).byLink(lead, open, "shared")).toBe(true);
    expect(opened([between("bots-coordinator")], known).refusal(lead, open, "shared")).toBeNull();
    expect(opened([between("bots-coordinator")], known, "nobody").listed(lead, open, "shared")).toBe(false);
  });

  it("gives nothing back once undone or once who asked stopped coordinating", () => {
    const placed = { id: "n1", threadId: "link-gg" };
    expect(opened([between("bots-coordinator")]).linkProblem(lead, boss, "shared", placed)).toBeNull();
    expect(opened([between("bots-coordinator", { state: "ended", endedAt: 5 })]).linkProblem(lead, boss, "shared", placed)).toMatch(/no longer allows/);
    const known = at();
    known.coordinators.set("north", "clerk");
    expect(opened([between("bots-coordinator")], known).linkProblem(lead, boss, "shared", placed)).toMatch(/no longer allows/);
  });
});

describe("an automation asks through a link only when its mandate names the other agent (2026-12-13-14 L8)", () => {
  const toPayroll = link({ id: "s", from: { kind: "bot", id: "sales" }, to: { kind: "bot", id: "payroll" }, grantedBy: "gina" });
  const alone = (turn: Turn = {}) => door({ behind: false, acting: null, links: [toPayroll], ...turn });

  it("goes through the link when both hold", () => {
    const reach = alone({ mayAsk: ["payroll"] });
    expect(reach.reaches(sales, payroll, "shared")).toBe(true);
    expect(reach.linkFor(sales, payroll, "shared", "work")?.id).toBe("s");
  });

  it.each<[string, Turn]>([["the mandate does not name it", { mayAsk: ["stock"] }], ["there is no link", { mayAsk: ["payroll"], links: [] }]])("does not when %s", (_name, turn) => {
    const reach = alone(turn);
    expect(reach.reaches(sales, payroll, "shared")).toBe(false);
    expect(reach.linkFor(sales, payroll, "shared", "work")).toBeNull();
  });

  it("says whether a link exists, whoever asks, so the refusal names what is missing", () => {
    expect(alone().hasLink(sales, payroll, "shared")).toBe(true);
    expect(alone({ links: [] }).hasLink(sales, payroll, "shared")).toBe(false);
  });

  it("lists whom a bot could name: only the agents a link alone reaches", () => {
    expect(alone().linkable(sales, bots).map((bot) => bot.id)).toEqual(["payroll"]);
    expect(alone({ links: [] }).linkable(sales, bots)).toEqual([]);
  });

  it("never passes on from a conversation that answers a link", () => {
    const onward = link({ id: "n", from: { kind: "bot", id: "payroll" }, to: { kind: "bot", id: "stock" }, grantedBy: "gina" });
    const reach = alone({ links: [toPayroll, onward], mayAsk: ["stock"] });
    expect(reach.linkFor(payroll, stock, "shared", "work")?.id).toBe("n");
    expect(reach.linkFor(payroll, stock, "link-s", "work")).toBeNull();
  });
});
