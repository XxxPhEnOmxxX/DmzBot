import { describe, expect, it } from "vitest";

import { linkFacts } from "./agent-link-facts.ts";

const person = (id: string, state = "active") => ({ id, key: `p_${id.padEnd(22, "x")}`, email: `${id}@acme.test`, name: id, state: state as never });
const everyone = [person("ana"), person("bruno", "disabled"), person("gina")];
const people = {
  // One person at a time: these answer for each bot of the server.
  byId: (id: string) => everyone.find((one) => one.id === id) ?? null, byKey: (key: string) => everyone.find((one) => one.key === key) ?? null,
  keyOfEmail: (email: string) => everyone.find((one) => one.email === email)?.key ?? null, canManageBots: (key: string) => key === everyone[2]!.key,
};
const bots: Record<string, object> = {
  mine: { id: "mine", defaultBot: { person: "ana@acme.test" } },
  byKey: { id: "byKey", defaultBot: { person: everyone[2]!.key } },
  billing: { id: "billing", createdBy: "ana@acme.test" },
  stock: { id: "stock" },
  gone: { id: "gone", hidden: true },
};
const facts = linkFacts({ people, bot: (id) => bots[id] as never });

describe("what the link rules learn from the server", () => {
  it("holds a release only of the apps the person has to read, never a class", () => {
    const holding = linkFacts({ people, bot: (id) => bots[id] as never, appHeld: (key, app) => key === everyone[0]!.key && app === "googlecalendar" });
    expect(holding.holds("ana", {})).toBe(true);
    expect(holding.holds("ana", { sources: ["app:googlecalendar"] })).toBe(true);
    expect(holding.holds("gina", { sources: ["app:googlecalendar"] })).toBe(false);
    expect(holding.holds("gina", { sources: ["memory"] }), "memory needs no connection").toBe(true);
    expect(holding.holds("gina", { sources: ["app:googlecalendar", "memory"] })).toBe(false);
    for (const released of [{ sources: ["app:gmail"] }, { sources: ["app:slack"] }, { classes: ["write" as const] }]) expect(holding.holds("ana", released)).toBe(false);
    expect(facts.holds("ana", { sources: ["app:googlecalendar"] })).toBe(false);
  });

  it("holds a release of writes only with Gmail of their own and the addresses it may write to (L6b)", () => {
    const holding = linkFacts({ people, bot: (id) => bots[id] as never, appHeld: (key, app) => key === everyone[0]!.key && app === "gmail" });
    const writes = { sources: ["app:gmail"], classes: ["write" as const, "send-pay" as const], recipients: ["carla@example.com"] };
    expect(holding.holds("ana", writes)).toBe(true);
    expect(holding.holds("gina", writes), "no Gmail of their own").toBe(false);
    for (const released of [
      { ...writes, recipients: undefined }, { ...writes, sources: undefined }, { ...writes, sources: ["memory"] },
      { ...writes, classes: ["delete" as const] }, { ...writes, classes: undefined },
      { ...writes, recipients: ["carla@xn--p1ai.com"] }, { ...writes, recipients: Array.from({ length: 11 }, (_, n) => `p${n}@example.com`) },
    ]) expect(holding.holds("ana", released), JSON.stringify(released)).toBe(false);
  });

  it("knows who is active and who manages bots", () => {
    expect(facts.personActive("ana")).toBe(true);
    expect(facts.personActive("bruno")).toBe(false);
    expect(facts.personActive("nobody")).toBe(false);
    expect(facts.isAdmin("gina")).toBe(true);
    expect(facts.isAdmin("ana")).toBe(false);
  });

  it("knows whose own agent a bot is, by address or by key", () => {
    expect(facts.personalOwner("mine")).toBe("ana");
    expect(facts.personalOwner("byKey")).toBe("gina");
    expect(facts.personalOwner("billing")).toBeNull();
    expect(facts.keyOfPerson("ana")).toBe(everyone[0]!.key);
  });

  it("lets a bot manager or the bot's owner manage a shared bot that is there", () => {
    expect(facts.managesBot("gina", "stock")).toBe(true);
    expect(facts.managesBot("ana", "billing")).toBe(true);
    expect(facts.managesBot("ana", "stock")).toBe(false);
    expect(facts.managesBot("gina", "mine")).toBe(false);
    expect(facts.managesBot("gina", "gone")).toBe(false);
    expect(facts.managesBot("gina", "nope")).toBe(false);
  });

  it("has no groups yet, and holds nothing released until the doors exist", () => {
    expect(facts.leadsGroup("gina", "sales")).toBe(false);
    expect(facts.groupHasCoordinator("sales")).toBe(false);
    expect(facts.botGroup("stock")).toBeNull();
    expect(facts.holds("ana", {})).toBe(true);
    expect(facts.holds("ana", { sources: ["calendar"] })).toBe(false);
  });
});

describe("what the link rules learn about groups", () => {
  const unit = (id: string, parentId: string | null = null, archived = false) => [id, { id, parentId, name: id, label: "", defaultLevel: "chat" as const, archived, assembling: false }] as const;
  const units = new Map([unit("sales"), unit("north", "sales"), unit("old", null, true)]);
  const members = new Map([
    ["sales", new Map([["ana", "member" as const], ["gina", "responsible" as const]])],
    ["north", new Map([["bruno", "member" as const]])],
    ["old", new Map([["ana", "member" as const]])],
  ]);
  const asked: string[] = [];
  const grouped = linkFacts({
    people, bot: (id) => bots[id] as never, org: { read: () => ({ units, people: members, coordinators: new Map() }) },
    manages: { managesBot: () => false, managesUnit: (key, unitId) => { asked.push(unitId); return key === everyone[2]!.key; } },
  });

  it("puts a person in the living groups that list them, and in none above or below (the one place of that rule)", () => {
    expect(grouped.groupsOf("ana")).toEqual(["sales"]);
    expect(grouped.groupsOf("bruno")).toEqual(["north"]);
    expect(grouped.groupsOf("gina")).toEqual(["sales"]);
    expect(grouped.groupsOf("nobody")).toEqual([]);
    expect(facts.groupsOf("ana")).toEqual([]);
  });

  it("knows which groups live, and leaves who leads one to the server's one answer", () => {
    expect([grouped.groupLives("sales"), grouped.groupLives("old"), grouped.groupLives("gone"), facts.groupLives("sales")]).toEqual([true, false, false, false]);
    expect(grouped.leadsGroup("gina", "sales")).toBe(true);
    expect(grouped.leadsGroup("ana", "sales")).toBe(false);
    expect(asked).toEqual(["sales", "sales"]);
    expect(facts.leadsGroup("gina", "sales")).toBe(false);
  });

  // Who reads a group link's exchange: the groups' own answer to who is responsible, never `managesUnit`, which
  // a permission also satisfies.
  it("takes who answers for a group from the responsibility alone", () => {
    const responds: string[] = [];
    const answering = linkFacts({
      people, bot: (id) => bots[id] as never, org: { read: () => ({ units, people: members, coordinators: new Map() }) },
      manages: { managesBot: () => true, managesUnit: () => true, respondsFor: (key, unitId) => { responds.push(unitId); return key === everyone[2]!.key; } },
    });
    expect([answering.answersFor("gina", "north"), answering.answersFor("ana", "north"), answering.answersFor("gina", "old"), answering.answersFor("nobody", "north")]).toEqual([true, false, false, false]);
    expect(responds).toEqual(["north", "north"]);
    expect(grouped.answersFor("gina", "sales")).toBe(false);
  });

  it("names who reads for a group: its active responsibles, or those of the nearest one above that has", () => {
    const listed = new Map([
      ...members,
      ["south", new Map([["bruno", "responsible" as const]])],
    ]);
    const tree = new Map([...units, unit("south", "sales")]);
    const named = linkFacts({ people, bot: (id) => bots[id] as never, org: { read: () => ({ units: tree, people: listed, coordinators: new Map() }) } });
    expect(named.responsiblesOf("sales")).toEqual(["gina"]);
    expect(named.responsiblesOf("north")).toEqual(["gina"]);
    // Bruno is disabled: a responsible who is not active reads nothing, and the one above does.
    expect(named.responsiblesOf("south")).toEqual(["gina"]);
    expect([named.responsiblesOf("old"), named.responsiblesOf("gone"), facts.responsiblesOf("sales")]).toEqual([[], [], []]);
  });

  // Passing the responsibles to the rules widens nothing for who manages nothing.
  it("answers who manages a bot as before for anyone the groups do not name", () => {
    for (const bot of ["billing", "stock", "mine", "gone"]) for (const id of ["ana", "bruno", "gina"]) expect(grouped.managesBot(id, bot), `${id} ${bot}`).toBe(facts.managesBot(id, bot));
  });
});

describe("what the link rules learn about a group's bots", () => {
  const unit = (id: string, archived = false) => [id, { id, parentId: null, name: id, label: "", defaultLevel: "chat" as const, archived, assembling: false }] as const;
  const units = new Map([unit("sales"), unit("north"), unit("old", true)]);
  const grouped: Record<string, object> = {
    lead: { id: "lead", unitId: "sales" }, clerk: { id: "clerk", unitId: "sales" }, hidden: { id: "hidden", unitId: "north", hidden: true },
    past: { id: "past", unitId: "old" }, mine: { id: "mine", unitId: "sales", defaultBot: { person: "ana@acme.test" } },
  };
  // North's coordinator is a hidden bot, and Old's group is archived.
  const coordinators = new Map([["sales", "lead"], ["north", "hidden"], ["old", "past"]]);
  const known = linkFacts({ people, bot: (id) => grouped[id] as never, org: { read: () => ({ units, people: new Map(), coordinators }) } });

  it("puts a shared bot in its own living group and says whether it coordinates it", () => {
    expect(known.botGroup("lead")).toEqual({ id: "sales", coordinates: true });
    expect(known.botGroup("clerk")).toEqual({ id: "sales", coordinates: false });
    expect([known.botGroup("mine"), known.botGroup("hidden"), known.botGroup("past"), known.botGroup("nope")]).toEqual([null, null, null, null]);
  });

  it("counts a coordinator only while the bot is there, in that group", () => {
    expect([known.groupHasCoordinator("sales"), known.groupHasCoordinator("north"), known.groupHasCoordinator("old")]).toEqual([true, false, false]);
  });
});
