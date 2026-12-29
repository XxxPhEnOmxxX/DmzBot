import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { botTarget, groupTarget, mcpResource } from "../../shared/resource-grants.ts";
import type { AgentLink } from "../../shared/agent-link.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { temporaryIdentity } from "../identity/test-fixtures.ts";
import "../server-line-packs.ts";
import { createImpact, type ImpactBot, type ImpactDeps, type ImpactViewer } from "./impact.ts";

// Operações > (Contas a pagar, Fiscal > Notas). Conciliador is in Contas a pagar.
let identity: ReturnType<typeof temporaryIdentity>;
let grants: ReturnType<typeof createResourceGrants>;
let units: Map<string, { name: string; parentId: string | null; archived: boolean; defaultLevel: "view" | "chat"; assembling?: boolean }>;
let bots: ImpactBot[];
let coordinators: Map<string, string>;
let people: Map<string, Map<string, "member" | "responsible">>;
let skills: Record<string, string[]>, own: Record<string, string[]>, computers: Record<string, string>;
let contexts: Set<string | null>, paused: Set<string>;
let links: Pick<AgentLink, "id" | "from" | "to">[], seenLinks: Set<string>;
let managed: Set<string | null>, visible: Set<string>, answersFor: Set<string>;
let permissions: Set<string>;
let language: string | undefined;

beforeEach(() => {
  identity = temporaryIdentity();
  grants = createResourceGrants(identity.db);
  const unit = (name: string, parentId: string | null) => ({ name, parentId, archived: false, defaultLevel: "chat" as const });
  units = new Map([["ops", unit("Operações", null)], ["pay", unit("Contas a pagar", "ops")], ["tax", unit("Fiscal", "ops")], ["notes", unit("Notas", "tax")]]);
  bots = [{ id: "recon", name: "Conciliador", unitId: "pay" }];
  coordinators = new Map(); people = new Map();
  skills = {}; own = {}; computers = {};
  contexts = new Set(); paused = new Set();
  links = []; seenLinks = new Set();
  managed = new Set([null, "ops", "pay", "tax", "notes"]);
  visible = new Set(["recon", "scribe", "stamp"]);
  answersFor = new Set();
  permissions = new Set(["bots.manage", "bots.trust"]);
  language = undefined;
});
afterEach(() => identity.close());

const viewer = (): ImpactViewer => ({
  person: "p_rui",
  auth: { kind: "session", session: {}, principal: { permissions } } as unknown as ImpactViewer["auth"],
  visible: { bot: (id) => visible.has(id), responsibleFor: (id) => answersFor.has(id) },
});
const deps = (): ImpactDeps => ({
  units: () => units,
  bots: () => bots,
  coordinatorOf: (unitId) => coordinators.get(unitId),
  peopleOf: () => people,
  grants,
  skills: (bot) => [...(own[bot.id] ?? []), ...(bot.unitId ? skills[bot.unitId] ?? [] : [])],
  computer: (bot) => (computers[bot.unitId ?? ""] ? { id: bot.unitId ?? "", name: computers[bot.unitId ?? ""]! } : undefined),
  hasContext: (unitId) => contexts.has(unitId),
  pausedByName: (unitId) => paused.has(unitId),
  pausedItself: (botId) => paused.has(botId),
  manages: (_viewer, unitId) => managed.has(unitId),
  activeLinks: () => links,
  seenLink: (_viewer, id) => {
    const link = seenLinks.has(id) ? links.find((one) => one.id === id) : undefined;
    const named = (end: AgentLink["from"]) => (end.kind === "group" ? units.get(end.id)!.name : `${end.kind} ${end.id}`);
    return link ? { from: named(link.from), to: named(link.to) } : null;
  },
  language: () => language,
});
const impact = (move: Parameters<ReturnType<typeof createImpact>>[1]) => createImpact(deps())(viewer(), move);
const toTax = { bot: "recon", to: "tax" } as const;
const of = (lines: { family: string; text: string }[], family: string) => lines.filter((line) => line.family === family).map((line) => line.text);
/** Everything but who talks to the bot, which every move changes. */
const things = ({ gains, losses }: ReturnType<typeof impact>) => ({ gains: gains.filter((one) => one.family !== "people"), losses: losses.filter((one) => one.family !== "people") });

describe("the company's resources", () => {
  it("a release to the new group is gained and one to the old group is lost", () => {
    grants.grant(mcpResource("notas"), groupTarget("tax"), "p1");
    grants.grant(mcpResource("planilha"), groupTarget("pay"), "p1");
    expect(things(impact(toTax))).toEqual({
      gains: [{ family: "mcp", meaning: "granted", text: "Starts to apply to Conciliador: the tools of \"notas\"." }],
      losses: [{ family: "mcp", meaning: "granted", text: "Stops applying to Conciliador: the tools of \"planilha\"." }],
    });
  });

  it("what both groups have is neither, and what is the bot's own is not lost", () => {
    for (const group of ["pay", "tax"]) grants.grant(mcpResource("erp"), groupTarget(group), "p1");
    grants.grant(mcpResource("planilha"), groupTarget("pay"), "p1");
    grants.grant(mcpResource("planilha"), botTarget("recon"), "p1");
    own.recon = ["fechamento"];
    skills.pay = ["fechamento"];
    expect(things(impact(toTax))).toEqual({ gains: [], losses: [] });
  });

  it("the skills and the computer of the old group are lost, and those of the new one gained", () => {
    skills = { pay: ["conciliar"], tax: ["apurar"] };
    computers = { pay: "Mesa 1", tax: "Mesa 2" };
    const { gains, losses } = impact(toTax);
    expect([of(losses, "skill"), of(losses, "computer")].flat().join()).toMatch(/conciliar.*Mesa 1/);
    expect([of(gains, "skill"), of(gains, "computer")].flat().join()).toMatch(/apurar.*Mesa 2/);
  });

  it("a computer's name is for who may see computers", () => {
    computers = { pay: "Mesa 1" };
    permissions.delete("bots.trust");
    const seen = impact(toTax);
    expect(of(seen.losses, "computer")).toEqual([]);
    expect(seen.hidden).toBe(true);
  });
});

describe("what comes down from the groups", () => {
  it("compares the contexts of the two lines of groups, by the group's name alone", () => {
    contexts = new Set(["ops", "pay", "tax"]);
    const { gains, losses, hidden } = impact(toTax);
    expect(of(gains, "context")).toEqual(["Starts to apply to Conciliador: the context of \"Fiscal\"."]);
    expect(of(losses, "context")).toEqual(["Stops applying to Conciliador: the context of \"Contas a pagar\"."]);
    expect(hidden).toBe(false);
  });

  it("a bot taken out of its groups reads the company's general context instead", () => {
    contexts = new Set([null, "pay"]);
    expect(of(impact({ bot: "recon", to: null }).gains, "context")).toEqual(["Starts to apply to Conciliador: the company's general context."]);
  });

  it("entering a paused group pauses the bot, and going between two paused ones changes nothing", () => {
    paused = new Set(["tax"]);
    expect(of(impact(toTax).gains, "pause")).toEqual(["Starts to apply to Conciliador: the pause of the group \"Fiscal\"."]);
    paused = new Set(["tax", "pay"]);
    expect(things(impact(toTax))).toEqual({ gains: [], losses: [] });
  });

  it("does not name what a group above has to who does not manage it", () => {
    units.set("lab", { name: "Laboratório", parentId: null, archived: false, defaultLevel: "chat" });
    contexts = new Set(["ops"]);
    paused = new Set(["ops"]);
    managed.delete("ops");
    const seen = impact({ bot: "recon", to: "lab" });
    expect(things(seen)).toEqual({ gains: [], losses: [] });
    expect(seen.hidden).toBe(true);
  });
});

describe("a group being put together", () => {
  it("says nothing of what goes with a bot, for none of them moves", () => {
    units.set("tax", { ...units.get("tax")!, assembling: true });
    for (const on of [true, false]) expect(impact({ activate: "tax", on })).not.toHaveProperty("stays");
    expect(impact(toTax).stays).toBeTruthy();
  });

  const assemble = (...ids: string[]) => { for (const id of ids) units.set(id, { ...units.get(id)!, assembling: true }); };
  const told = (seen: ReturnType<typeof impact>) => [of(seen.gains, "assembling"), of(seen.losses, "assembling")];

  it("holds a bot that enters it, which is a loss, and lets go of one that leaves", () => {
    assemble("tax");
    expect(told(impact(toTax))).toEqual([[], ["Conciliador: no new work until \"Fiscal\" is activated."]]);
    bots = [{ id: "recon", name: "Conciliador", unitId: "tax" }];
    expect(told(impact({ bot: "recon", to: "pay" }))).toEqual([["Starts to take work: Conciliador."], []]);
  });

  it("names who starts to work when it is activated: nobody a pause or a group of its own still holds", () => {
    assemble("tax", "notes");
    bots = [{ id: "recon", name: "Conciliador", unitId: "tax" }, { id: "scribe", name: "Escriba", unitId: "tax" }, { id: "stamp", name: "Carimbo", unitId: "notes" }];
    paused = new Set(["scribe"]);
    const seen = impact({ activate: "tax", on: true });
    expect(seen).toMatchObject({ gains: [{ family: "assembling", text: "Starts to take work: Conciliador." }], losses: [], hidden: false });
    units.set("tax", { ...units.get("tax")!, assembling: false });
    expect(told(impact({ activate: "tax", on: false }))).toEqual([[], ["Conciliador: no new work until \"Fiscal\" is activated."]]);
  });

  it("is not told to who does not manage it, only that something changes", () => {
    assemble("tax");
    managed.delete("tax");
    const seen = impact(toTax);
    expect(told(seen)).toEqual([[], []]);
    expect(seen.hidden).toBe(true);
  });
});

describe("the coordination", () => {
  it("is lost by a coordinator that leaves the group, and it is the bot's own", () => {
    coordinators.set("pay", "recon");
    expect(impact(toTax).losses).toContainEqual({ family: "coordination", meaning: "assigned", text: "Conciliador stops coordinating \"Contas a pagar\"." });
  });

  it("stays when the bot stays, even if it opens to the groups below", () => {
    coordinators.set("pay", "recon");
    expect(of(impact({ bot: "recon", to: "pay", subgroups: true }).losses, "coordination")).toEqual([]);
  });
});

describe("the people", () => {
  it("are said by their group: who starts to talk to the bot and who stops", () => {
    const { gains, losses } = impact(toTax);
    expect(of(gains, "people")).toEqual(["The people of \"Fiscal\" get to chat with Conciliador.", "Who answers for \"Fiscal\" gets to manage Conciliador."]);
    expect(of(losses, "people")).toEqual(["The people of \"Contas a pagar\" stop chatting with Conciliador through the group.", "Who answers for \"Contas a pagar\" stops managing Conciliador."]);
  });

  it("only see it where the group's level is to see, and those of the groups below come with an open bot", () => {
    units.get("tax")!.defaultLevel = "view";
    expect(of(impact({ ...toTax, subgroups: true }).gains, "people")).toEqual([
      "The people of \"Fiscal\" get to see Conciliador.", "The people of \"Notas\" get to see Conciliador.", "Who answers for \"Fiscal\" gets to manage Conciliador.",
    ]);
  });

  it("an open bot moved without a word about it closes, and one that stays where it is changes nothing", () => {
    bots[0] = { ...bots[0]!, unitId: "tax", unitSubgroups: true };
    expect(of(impact({ bot: "recon", to: "pay" }).gains, "people").join()).not.toMatch(/Notas/);
    expect(impact({ bot: "recon", to: "tax" })).toMatchObject({ gains: [], losses: [], hidden: false });
  });
});

describe("the links between groups", () => {
  const link = (id: string, from: string, to: string, scope: "bots-all" | "bots-coordinator" | "people" = "bots-all") =>
    ({ id, from: { kind: "group" as const, id: from, scope }, to: { kind: "group" as const, id: to, scope: "bots-all" as const } });

  it("of the old group stop applying to the bot and those of the new one start, each by its side", () => {
    links = [link("l1", "pay", "notes"), link("l2", "notes", "tax")];
    seenLinks = new Set(["l1", "l2"]);
    const { gains, losses } = impact(toTax);
    expect(of(losses, "link")).toEqual(["Stops applying to Conciliador: the link that lets \"Contas a pagar\" ask \"Notas\"."]);
    expect(of(gains, "link")).toEqual(["Starts to apply to Conciliador: the link that lets \"Notas\" ask \"Fiscal\"."]);
  });

  it("of the coordinators are only the coordinator's, and those of the people are no bot's", () => {
    links = [link("l1", "pay", "notes", "bots-coordinator"), link("l2", "pay", "notes", "people")];
    seenLinks = new Set(["l1", "l2"]);
    expect(of(impact(toTax).losses, "link")).toEqual([]);
    coordinators.set("pay", "recon");
    expect(of(impact(toTax).losses, "link")).toHaveLength(1);
  });

  it("are named by the other end too when it is a bot or a person", () => {
    links = [{ id: "l1", from: { kind: "group", id: "pay", scope: "bots-all" }, to: { kind: "bot", id: "helper" } }];
    seenLinks = new Set(["l1"]);
    const seen = impact(toTax);
    expect(of(seen.losses, "link")).toEqual(["Stops applying to Conciliador: the link that lets \"Contas a pagar\" ask \"bot helper\"."]);
    expect(seen.hidden).toBe(false);
  });

  it("one the mover does not see is warned of and not said (P4)", () => {
    links = [link("l1", "tax", "notes")];
    const seen = impact(toTax);
    expect(seen.hidden).toBe(true);
    expect(things(seen)).toEqual({ gains: [], losses: [] });
    expect(JSON.stringify(seen)).not.toMatch(/Notas|l1/);
  });
});

describe("the three meanings", () => {
  const link = (scope: "bots-all" | "bots-coordinator") => ({ id: "l1", from: { kind: "group" as const, id: "pay", scope }, to: { kind: "group" as const, id: "notes", scope: "bots-all" as const } });

  it("a link reaches a bot by its work, and what comes from the groups is granted", () => {
    links = [link("bots-all")]; seenLinks = new Set(["l1"]);
    grants.grant(mcpResource("planilha"), groupTarget("pay"), "p1");
    const { losses } = impact(toTax);
    expect(losses.map(({ family, meaning }) => [family, meaning])).toEqual([["mcp", "granted"], ["people", "granted"], ["people", "granted"], ["link", "routed"]]);
  });

  describe("another coordinator", () => {
    beforeEach(() => {
      bots.push({ id: "stamp", name: "Carimbo", unitId: "pay" });
      coordinators.set("pay", "recon");
      links = [link("bots-coordinator")]; seenLinks = new Set(["l1"]);
    });

    it("gives the coordination and its links to one and takes them from the other", () => {
      const { gains, losses, hidden } = impact({ coordinate: "pay", bot: "stamp" });
      expect(gains).toEqual([
        { family: "coordination", meaning: "assigned", text: "Carimbo starts to coordinate \"Contas a pagar\"." },
        { family: "link", meaning: "routed", text: "Starts to apply to Carimbo: the link that lets \"Contas a pagar\" ask \"Notas\"." },
      ]);
      expect(losses.map(({ family, meaning, text }) => [family, meaning, text.includes("Conciliador")])).toEqual([["coordination", "assigned", true], ["link", "routed", true]]);
      expect(hidden).toBe(false);
    });

    it("leaves a link of every bot out, for it changes nothing", () => {
      links = [link("bots-all")];
      expect(of(impact({ coordinate: "pay", bot: "stamp" }).gains, "link")).toEqual([]);
    });

    it("only takes when the group is left with none, and says nothing when it is the same", () => {
      const none = impact({ coordinate: "pay", bot: null });
      expect([none.gains, none.losses.length]).toEqual([[], 2]);
      expect(impact({ coordinate: "pay", bot: "recon" })).toMatchObject({ gains: [], losses: [], hidden: false });
    });

    it("the one before is only something else when the reader does not see it (P4)", () => {
      visible.delete("recon");
      const seen = impact({ coordinate: "pay", bot: "stamp" });
      expect([seen.losses, seen.hidden]).toEqual([[], true]);
      expect(JSON.stringify(seen)).not.toMatch(/Conciliador|recon/);
    });
  });

  describe("the work of a group", () => {
    const work = (bot: string | null, types: { type: string; bots: string[] }[] = [], pick: "load" | "order" | "type" = "type") => ({ bot, types, pick });
    beforeEach(() => { bots.push({ id: "stamp", name: "Carimbo", unitId: "pay" }); });

    it("the resource bot is assigned, and a type of work is routed", () => {
      const { gains, losses } = impact({ work: "pay", was: work("recon", [{ type: "boleto", bots: ["recon"] }]), is: work("stamp", [{ type: "boleto", bots: ["stamp"] }]) });
      expect(gains).toEqual([
        { family: "resource", meaning: "assigned", text: "Carimbo becomes the resource bot of \"Contas a pagar\"." },
        { family: "work", meaning: "routed", text: "Work of the type \"boleto\" in \"Contas a pagar\" starts to go to Carimbo." },
      ]);
      expect(losses).toEqual([
        { family: "resource", meaning: "assigned", text: "Conciliador stops being the resource bot of \"Contas a pagar\"." },
        { family: "work", meaning: "routed", text: "Work of the type \"boleto\" in \"Contas a pagar\" stops going to Conciliador." },
      ]);
    });

    it("types say nothing while the group does not pick by them", () => {
      const types = [{ type: "boleto", bots: ["stamp"] }];
      expect(impact({ work: "pay", was: work(null, [], "load"), is: work(null, types, "load") })).toMatchObject({ gains: [], losses: [] });
      expect(of(impact({ work: "pay", was: work(null, types, "load"), is: work(null, types) }).gains, "work")).toHaveLength(1);
    });

    it("has no word of a bot the reader does not see (P4)", () => {
      visible.delete("stamp");
      const seen = impact({ work: "pay", was: work(null), is: work("stamp", [{ type: "boleto", bots: ["stamp"] }]) });
      expect(seen).toMatchObject({ gains: [], losses: [], hidden: true });
    });
  });

  describe("a person of a group", () => {
    const ana = { id: "ana", name: "Ana" };
    beforeEach(() => { bots.push({ id: "scribe", name: "Escriba", unitId: "notes" }, { id: "stamp", name: "Carimbo", unitId: "ops", unitSubgroups: true }); });

    it("who enters talks to its bots and to the open ones above, and who leaves stops", () => {
      const enters = impact({ person: ana, group: "pay", role: "member" });
      expect(enters.gains).toEqual([{ family: "people", meaning: "granted", text: "Through the group, Ana gets to chat with Conciliador, Carimbo." }]);
      people.set("pay", new Map([["ana", "member"]]));
      expect(impact({ person: ana, group: "pay", role: null }).losses).toEqual([{ family: "people", meaning: "granted", text: "Through the group, Ana stops chatting with Conciliador, Carimbo." }]);
    });

    it("a responsible manages the bots of the group and of those below, and a member again only talks", () => {
      expect(of(impact({ person: ana, group: "tax", role: "responsible" }).gains, "people")).toEqual([
        "Through the group, Ana gets to chat with Escriba, Carimbo.", "Through the group, Ana gets to manage Escriba.",
      ]);
      people.set("tax", new Map([["ana", "responsible"]]));
      const again = impact({ person: ana, group: "tax", role: "member" });
      expect(again.gains).toEqual([]);
      expect(of(again.losses, "people")).toEqual(["Through the group, Ana stops chatting with Escriba.", "Through the group, Ana stops managing Escriba."]);
    });

    it("says only what another group does not give already, and to see where the level is to see", () => {
      people.set("ops", new Map([["ana", "responsible"]]));
      expect(impact({ person: ana, group: "pay", role: "member" })).toMatchObject({ gains: [], losses: [], hidden: false });
      people.clear();
      units.get("pay")!.defaultLevel = "view";
      expect(of(impact({ person: ana, group: "pay", role: "member" }).gains, "people")).toContain("Through the group, Ana gets to see Conciliador.");
    });

    it("counts no bot the reader does not see (P4)", () => {
      visible.delete("stamp");
      const seen = impact({ person: ana, group: "pay", role: "member" });
      expect([of(seen.gains, "people"), seen.hidden]).toEqual([["Through the group, Ana gets to chat with Conciliador."], true]);
    });
  });
});

describe("a group moved", () => {
  beforeEach(() => {
    units.set("lab", { name: "Laboratório", parentId: null, archived: false, defaultLevel: "chat" });
    bots = [{ id: "stamp", name: "Carimbo", unitId: "tax" }, { id: "scribe", name: "Escriba", unitId: "notes" }, { id: "recon", name: "Conciliador", unitId: "pay" }];
    grants.grant(mcpResource("erp"), groupTarget("ops"), "p1");
    grants.grant(mcpResource("bancada"), groupTarget("lab"), "p1");
  });

  it("counts the bots below it, and says each thing once", () => {
    grants.grant(mcpResource("erp"), botTarget("scribe"), "p1");
    const { gains, losses } = impact({ group: "tax", parent: "lab" });
    expect(of(gains, "mcp")).toEqual(["Starts to apply to Carimbo, Escriba: the tools of \"bancada\"."]);
    expect(of(losses, "mcp")).toEqual(["Stops applying to Carimbo: the tools of \"erp\"."]);
  });

  it("keeps what is of the group itself", () => {
    skills = { tax: ["apurar"] };
    computers = { tax: "Mesa 2" };
    coordinators.set("tax", "stamp");
    const { gains, losses } = impact({ group: "tax", parent: "lab" });
    expect([...gains, ...losses].filter((one) => ["skill", "computer", "coordination"].includes(one.family))).toEqual([]);
  });

  it("changes who talks to a bot of the group above that is open to those below", () => {
    bots = [{ id: "recon", name: "Conciliador", unitId: "ops", unitSubgroups: true }];
    expect(of(impact({ group: "tax", parent: "lab" }).losses, "people")).toEqual([
      "The people of \"Fiscal\" stop chatting with Conciliador through the group.", "The people of \"Notas\" stop chatting with Conciliador through the group.",
    ]);
  });

  it("names no bot the mover cannot see, nor the things of one they only chat with", () => {
    visible.delete("scribe");
    permissions.delete("bots.manage");
    answersFor.add("stamp");
    const seen = impact({ group: "tax", parent: "lab" });
    expect(of(seen.gains, "mcp")).toEqual(["Starts to apply to Carimbo: the tools of \"bancada\"."]);
    expect(seen.hidden).toBe(true);
    expect(JSON.stringify(seen)).not.toContain("Escriba");
  });

  it("many bots are said by the first ones and how many more", () => {
    bots = Array.from({ length: 8 }, (_, i) => ({ id: `b${i}`, name: `Bot ${i}`, unitId: "tax" }));
    visible = new Set(bots.map((bot) => bot.id));
    expect(of(impact({ group: "tax", parent: "lab" }).gains, "mcp")).toEqual(["Starts to apply to Bot 0, Bot 1, Bot 2, Bot 3, Bot 4 and 3 more: the tools of \"bancada\"."]);
  });
});

it("says that what is the bot's own goes with it, in the reader's language", () => {
  language = "pt-BR";
  const seen = impact(toTax);
  expect(seen.stays).toBe("O que foi dado ao próprio bot vai com ele.");
  expect(impact({ group: "tax", parent: "lab" }).stays, "a group brings more than one").toBe("O que foi dado a cada bot vai com ele.");
  expect(of(seen.gains, "people")[0]).toBe("Quem é de \"Fiscal\" passa a conversar com Conciliador.");
});

it("leaves alone a person's own bot, and a bot that is gone", () => {
  bots = [{ id: "recon", name: "DmzBot", defaultBot: { person: "p_x" } }];
  expect(impact(toTax)).toMatchObject({ gains: [], losses: [], hidden: false });
  bots = [];
  expect(impact(toTax)).toMatchObject({ gains: [], losses: [], hidden: false });
});
