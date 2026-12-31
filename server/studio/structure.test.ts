import { afterEach, describe, expect, it } from "vitest";

import type { OrgUnitView, OrgView } from "../../shared/org.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { readBotResponsibilityWith } from "../bot-responsibility.ts";
import { VisibleSet, type VisibilityBot } from "../bot-visibility.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { readStructure, type StructureBot, type StructureDeps } from "./structure.ts";

const LIA = personKeyOf("lia"), RUI = personKeyOf("rui");
const NAMES: Record<string, string> = { [LIA]: "Lia", [RUI]: "Rui" };

type Bot = StructureBot & VisibilityBot;
const bot = (id: string, more: Partial<Bot> = {}): Bot => ({ id, name: `Bot ${id}`, threadId: `t-${id}`, visibility: "everyone", ...more });
const unit = (id: string, more: Partial<OrgUnitView> = {}): OrgUnitView =>
  ({ id, parentId: null, name: `Group ${id}`, label: "", defaultLevel: "chat", manages: false, ...more });

/** What one person reads, with the real visibility over these bots and groups. */
function readAs(key: string, { bots = [], units = [], permissions = [], held = [], assembling = {}, asking = [] }: { bots?: Bot[]; units?: OrgUnitView[]; permissions?: Permission[]; held?: string[]; assembling?: Record<string, string>; asking?: string[] }) {
  const id = key === LIA ? "lia" : "rui";
  const may = new Set(permissions);
  const auth = { kind: "session", via: "cookie", session: { id: "s", userId: id, identityPerson: true }, principal: { permissions: may } } as unknown as RequestAuth;
  const visible = new VisibleSet(bots, [], { kind: "member", person: key, org: true, ...(may.has("bots.manage") ? { manages: true as const } : {}) }, undefined,
    { of: () => undefined, person: key, ownerActive: () => true });
  const view: OrgView = { version: 1, structure: may.has("org.manage"), units, reach: "open" };
  const deps: StructureDeps = {
    company: () => "Acme",
    org: { view: () => view },
    person: (one) => ({ id: one === LIA ? "lia" : "rui", name: NAMES[one]! }),
    bots: () => bots,
    asks: (botId) => (asking.includes(botId) ? 1 : 0),
    holds: { heldBots: () => [...held, ...Object.keys(assembling)], assemblingOf: (id) => assembling[id] ?? null, groupPause: (unitId) => ({ paused: held.includes(unitId), above: null }) },
  };
  return readStructure({ person: key, auth, visible }, deps);
}
const placesOf = (view: ReturnType<typeof readStructure>, node: string) => view.places.filter((place) => place.node === node);
const canOf = (view: ReturnType<typeof readStructure>, node: string, op: string) => view.nodes.find((one) => one.id === node)?.can.find((one) => one.op === op);

afterEach(() => readBotResponsibilityWith(() => undefined, () => false));

describe("the tree one person reads", () => {
  it("hangs a bot of no group, or of a group no longer there, from the company", () => {
    const view = readAs(LIA, { bots: [bot("a"), bot("b", { unitId: "gone" })] });
    expect(view.root).toBe("company");
    expect(view.nodes[0]).toMatchObject({ id: "company", kind: "company", name: "Acme" });
    expect(placesOf(view, "bot:a")).toEqual([{ node: "bot:a", parent: "company" }]);
    expect(placesOf(view, "bot:b")).toEqual([{ node: "bot:b", parent: "company" }]);
  });

  it("nests the groups and puts a bot in its own", () => {
    const view = readAs(LIA, { units: [unit("ops"), unit("desk", { parentId: "ops" })], bots: [bot("a", { unitId: "desk" })] });
    expect(placesOf(view, "unit:ops")).toEqual([{ node: "unit:ops", parent: "company" }]);
    expect(placesOf(view, "unit:desk")).toEqual([{ node: "unit:desk", parent: "unit:ops" }]);
    expect(placesOf(view, "bot:a")).toEqual([{ node: "bot:a", parent: "unit:desk" }]);
  });

  it("says a group with bots and no way to a person is missing it, only to who manages it and where the server has it", () => {
    const work = (resource: boolean) => ({ bot: null, person: null, pick: "load" as const, types: [], resource });
    const view = readAs(LIA, {
      units: [unit("bare", { manages: true, work: work(false) }), unit("fine", { manages: true, work: work(true) }), unit("empty", { manages: true, work: work(false) }), unit("old", { manages: true })],
      bots: ["bare", "fine", "old"].map((at) => bot(`in-${at}`, { unitId: at })),
    });
    expect(view.nodes.filter((node) => node.warnings).map((node) => [node.id, node.warnings])).toEqual([["unit:bare", ["no-resource"]]]);
    expect([canOf(view, "unit:bare", "set_group_work"), canOf(view, "unit:old", "set_group_work")]).toEqual([{ op: "set_group_work", allowed: true }, undefined]);
  });

  it("says all that a group being put together lacks, to who manages it alone, and counts no bot the reader does not see", () => {
    const work = (resource: boolean) => ({ bot: null, person: null, pick: "load" as const, types: [], resource });
    const warned = (more: Partial<OrgUnitView>, bots: Bot[] = []) => readAs(LIA, { units: [unit("ops", { manages: true, assembling: true, work: work(false), ...more })], bots }).nodes.find((node) => node.id === "unit:ops")!.warnings;
    const inside = bot("a", { unitId: "ops" });
    expect(warned({})).toEqual(["no-bots", "no-resource"]);
    expect(warned({}, [inside])).toEqual(["no-coordinator", "no-resource"]);
    expect(warned({}, [bot("hr", { unitId: "ops", visibility: { people: [RUI] } })])).toEqual(["no-bots", "no-resource"]);
    expect(warned({ coordinatorId: "a", work: work(true) }, [inside])).toBeUndefined();
    expect(warned({ work: undefined }, [inside])).toEqual(["no-coordinator"]);
    expect(warned({ assembling: undefined, work: undefined }, [inside])).toBeUndefined();
    expect(warned({ manages: false, assembling: undefined, work: undefined })).toBeUndefined();
  });

  it("says a bot of a group being put together is missing a connection, only to who manages it and only of a bot they see", () => {
    const work = { bot: null, person: null, pick: "load" as const, types: [], resource: true };
    const warned = (more: Partial<OrgUnitView>, bots: Bot[]) => readAs(LIA, { units: [unit("ops", { manages: true, assembling: true, coordinatorId: "a", work, ...more })], bots, asking: ["a"] }).nodes.find((node) => node.id === "unit:ops")!.warnings;
    expect(warned({}, [bot("a", { unitId: "ops" })])).toEqual(["no-connection"]);
    expect(warned({ manages: false }, [bot("a", { unitId: "ops" })])).toBeUndefined();
    expect(warned({}, [bot("a", { unitId: "ops", visibility: { people: [RUI] } })])).toEqual(["no-bots"]);
  });

  describe("whom a resource bot turns to", () => {
    const RESOURCE = { node: `person:${RUI}`, parent: "bot:a", role: "resource" };
    const work = (more: Partial<NonNullable<OrgUnitView["work"]>> = {}) => ({ bot: "a", person: null, pick: "load" as const, types: [], resource: true, turnsTo: { id: "rui", name: "Rui" }, ...more });

    it("has a place under the bot, beside the one in the group, and one node", () => {
      const view = readAs(LIA, { units: [unit("ops", { manages: true, work: work(), people: [{ id: "rui", name: "Rui", role: "member", active: true }] })], bots: [bot("a", { unitId: "ops" })] });
      expect(placesOf(view, RESOURCE.node)).toEqual([{ node: RESOURCE.node, parent: "unit:ops", role: "member" }, RESOURCE]);
      expect(view.nodes.filter((node) => node.id === RESOURCE.node)).toEqual([{ id: RESOURCE.node, kind: "person", name: "Rui", can: [] }]);
    });

    it("comes once for a bot that two groups chose with the same person", () => {
      const view = readAs(LIA, { units: [unit("ops", { manages: true, work: work() }), unit("desk", { parentId: "ops", manages: true, work: work() })], bots: [bot("a", { unitId: "desk" })] });
      expect(placesOf(view, RESOURCE.node)).toEqual([RESOURCE]);
    });

    it("leaves neither place nor name for a bot the reader does not see, or when the group does not say who", () => {
      const at = { unitId: "ops" };
      for (const view of [
        readAs(LIA, { units: [unit("ops", { manages: true, work: work() })], bots: [bot("a", { ...at, hidden: true })] }),
        readAs(LIA, { units: [unit("ops", { manages: true, work: work() })], bots: [bot("b", at)] }),
        readAs(LIA, { units: [unit("ops", { manages: true, work: work({ turnsTo: undefined }) })], bots: [bot("a", at)] }),
        readAs(LIA, { units: [unit("ops")], bots: [bot("a", at)] }),
      ]) expect(JSON.stringify(view)).not.toMatch(new RegExp(`Rui|${RUI}`));
    });

    it("leaves the reader, when it is them, where they were, with their own bot", () => {
      const view = readAs(RUI, { units: [unit("ops", { manages: true, work: work() })], bots: [bot("a", { unitId: "ops" }), bot("own", { defaultBot: { person: RUI }, visibility: { people: [RUI] } })] });
      expect(placesOf(view, RESOURCE.node)).toEqual([{ node: RESOURCE.node, parent: "company" }, RESOURCE]);
      expect(placesOf(view, "bot:own")).toEqual([{ node: "bot:own", parent: RESOURCE.node }]);
    });
  });

  it("gives a person in two groups one node and two places", () => {
    const people = (role: "member" | "responsible") => [{ id: "lia", name: "Lia", role, active: true }];
    const view = readAs(LIA, { units: [unit("ops", { people: people("member") }), unit("tax", { people: people("responsible") })] });
    expect(view.nodes.filter((node) => node.kind === "person")).toEqual([{ id: `person:${LIA}`, kind: "person", name: "Lia", can: [] }]);
    expect(placesOf(view, `person:${LIA}`)).toEqual([
      { node: `person:${LIA}`, parent: "unit:ops", role: "member" },
      { node: `person:${LIA}`, parent: "unit:tax", role: "responsible" },
    ]);
  });

  it("makes no person of a group whose people the reader is not sent, and always shows the reader", () => {
    const view = readAs(LIA, { units: [unit("ops")] });
    expect(view.nodes.filter((node) => node.kind === "person").map((node) => node.name)).toEqual(["Lia"]);
    expect(placesOf(view, `person:${LIA}`)).toEqual([{ node: `person:${LIA}`, parent: "company" }]);
  });

  it("marks a person who is no longer active", () => {
    const view = readAs(LIA, { units: [unit("ops", { manages: true, people: [{ id: "rui", name: "Rui", role: "member", active: false }] })] });
    expect(view.nodes.find((node) => node.id === `person:${RUI}`)).toMatchObject({ state: "inactive" });
  });

  it("keeps a person's own bot under them, and out of everyone else's reading", () => {
    const own = bot("own", { name: "Lia's helper", defaultBot: { person: LIA }, visibility: { people: [LIA] } });
    const hers = readAs(LIA, { bots: [own] });
    expect(placesOf(hers, "bot:own")).toEqual([{ node: "bot:own", parent: `person:${LIA}` }]);
    expect(canOf(hers, "bot:own", "move_bot")).toEqual({ op: "move_bot", allowed: false, reason: "personal" });
    const his = JSON.stringify(readAs(RUI, { bots: [own], permissions: ["bots.manage", "org.manage"] }));
    for (const trace of ["bot:own", "Lia"]) expect(his).not.toContain(trace);
  });

  it("leaves no trace of a bot the reader does not see", () => {
    const secret = bot("hr", { name: "Payroll Zebra", unitId: "ops", visibility: { people: [RUI] } });
    const units = [unit("ops")];
    const seen = readAs(LIA, { bots: [bot("a"), secret], units, held: ["hr"] });
    expect(JSON.stringify(seen)).not.toMatch(/hr|Zebra/u);
    expect(seen).toEqual(readAs(LIA, { bots: [bot("a")], units }));
  });

  it("leaves out an archived bot", () => {
    expect(JSON.stringify(readAs(LIA, { bots: [bot("old", { hidden: true })] }))).not.toContain("old");
  });

  it("says that a group is being put together, and may be activated, only to who manages it: to others its bots are paused", () => {
    const read = (manages: boolean) => {
      const view = readAs(LIA, { units: [unit("ops", manages ? { manages, assembling: true } : {})], bots: [bot("a", { unitId: "ops" })], assembling: { a: "ops" } });
      return { states: ["unit:ops", "bot:a"].map((id) => view.nodes.find((one) => one.id === id)?.state), can: canOf(view, "unit:ops", "activate_unit") };
    };
    expect(read(true)).toEqual({ states: ["assembling", "assembling"], can: { op: "activate_unit", allowed: true } });
    expect(read(false)).toEqual({ states: [undefined, "paused"], can: undefined });
  });

  it("says what is paused: a bot to who sees it, a group to who manages it", () => {
    const units = [unit("ops", { manages: true }), unit("tax")];
    const view = readAs(LIA, { bots: [bot("a")], units, held: ["a", "ops", "tax"] });
    const state = (id: string) => view.nodes.find((node) => node.id === id)?.state;
    expect([state("bot:a"), state("unit:ops"), state("unit:tax")]).toEqual(["paused", "paused", undefined]);
  });
});

describe("what the reader may do", () => {
  const responsible = [{ id: "lia", name: "Lia", role: "responsible" as const, active: true }];

  it("lets who manages every bot move one, and who answers for its group", () => {
    const bots = [bot("a", { unitId: "ops" }), bot("free")], units = [unit("ops")];
    expect(canOf(readAs(LIA, { bots, units, permissions: ["bots.manage"] }), "bot:free", "move_bot")).toEqual({ op: "move_bot", allowed: true });
    readBotResponsibilityWith((id) => bots.find((one) => one.id === id), (person, unitId) => person === LIA && unitId === "ops");
    const answering = readAs(LIA, { bots, units: [unit("ops", { manages: true, people: responsible })] });
    expect(canOf(answering, "bot:a", "move_bot")).toEqual({ op: "move_bot", allowed: true });
    expect(canOf(answering, "bot:free", "move_bot")).toEqual({ op: "move_bot", allowed: false, reason: "bots.manage" });
  });

  it("says why a bot is not theirs to move", () => {
    const view = readAs(LIA, { bots: [bot("a", { unitId: "ops" })], units: [unit("ops")] });
    expect(canOf(view, "bot:a", "move_bot")).toEqual({ op: "move_bot", allowed: false, reason: "manages-bot" });
  });

  it("says who manages a bot, which editing it does not give, nor answering for the group of someone's own", () => {
    const bots = [bot("a", { unitId: "ops", visibility: { people: [LIA] }, access: { everyone: "none", people: { [LIA]: "edit" } } } as never), bot("own", { unitId: "ops", defaultBot: { person: LIA } })];
    const says = (more: Partial<Parameters<typeof readAs>[1]> = {}) => ["bot:a", "bot:own"].map((node) => canOf(readAs(LIA, { bots, units: [unit("ops")], ...more }), node, "manage_bot"));
    const yes = { op: "manage_bot", allowed: true }, no = { op: "manage_bot", allowed: false, reason: "manages-bot" };
    expect(canOf(readAs(LIA, { bots, units: [unit("ops")] }), "bot:a", "set_bot_servers")).toEqual({ op: "set_bot_servers", allowed: true });
    expect(says()).toEqual([no, no]);
    readBotResponsibilityWith((id) => bots.find((one) => one.id === id), (person) => person === LIA);
    expect(says()).toEqual([yes, no]);
    expect(says({ permissions: ["bots.manage"] })).toEqual([yes, yes]);
  });

  it("offers a new person on the company and on every group, to who manages people", () => {
    const units = [unit("ops")], offers = (permissions: Permission[]) => ["company", "unit:ops"].map((node) => canOf(readAs(LIA, { units, permissions }), node, "new_person"));
    expect(offers(["people.manage"])).toEqual(Array(2).fill({ op: "new_person", allowed: true }));
    expect(offers(["org.manage", "bots.manage"])).toEqual(Array(2).fill({ op: "new_person", allowed: false, reason: "people.manage" }));
  });

  it("says which places may receive a bot: a group for who manages it, and the company for who manages every bot", () => {
    const units = [unit("ops", { manages: true }), unit("tax")];
    const receives = (view: ReturnType<typeof readStructure>) => ["company", "unit:ops", "unit:tax"].map((node) => canOf(view, node, "receive_bot"));
    const op = "receive_bot", yes = { op, allowed: true }, everyBots = { op, allowed: false, reason: "bots.manage" }, managers = { op, allowed: false, reason: "manages-group" };
    expect(receives(readAs(LIA, { bots: [], units, permissions: ["bots.manage"] }))).toEqual([yes, yes, yes]);
    expect(receives(readAs(LIA, { bots: [], units }))).toEqual([everyBots, yes, managers]);
    expect(receives(readAs(LIA, { bots: [], units: [unit("ops"), unit("tax")], permissions: ["connectors.manage"] }))).toEqual([everyBots, managers, managers]);
  });

  it("keeps the structure for org.manage, and the arrangement of a branch also for who answers for it", () => {
    const units = [unit("ops", { manages: true, people: responsible }), unit("desk", { parentId: "ops", manages: true }), unit("tax")];
    const answering = readAs(LIA, { units });
    expect(canOf(answering, "unit:ops", "archive_group")).toEqual({ op: "archive_group", allowed: false, reason: "org.manage" });
    expect(canOf(answering, "unit:desk", "add_person")).toEqual({ op: "add_person", allowed: true });
    expect(canOf(answering, "unit:tax", "add_person")).toEqual({ op: "add_person", allowed: false, reason: "manages-group" });
    expect(["unit:desk", "unit:tax", "company"].map((node) => canOf(answering, node, "arrange")?.allowed)).toEqual([true, false, false]);
    const structure = readAs(LIA, { units, permissions: ["org.manage"] });
    expect(["unit:tax", "company"].map((node) => canOf(structure, node, "arrange")?.allowed)).toEqual([true, true]);
    expect(canOf(structure, "company", "create_group")).toEqual({ op: "create_group", allowed: true });
  });
});
