// The F9 acceptance of 2026-12-13-11, item by item: what a bot used to get from the grouping in the sidebar, it now gets
// from its group (ADR 0014, ADR 0033). One proof per item, each through the function the server uses; the full rules of
// each live in that module's own tests. A `todo` names the slice whose removal the item still waits for.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { removeTempDir } from "./testing/cleanup.ts";

// config.ts resolves DATA_DIR at import time; isolate before importing.
const dir = mkdtempSync(join(tmpdir(), "dmz-group-takes-over-"));
process.env.DMZ_DATA_DIR = dir;

const { configureUnitAccess } = await import("./unit-access.ts");
const { createUnitContexts } = await import("./unit-context.ts");
const { createUnitDefaults } = await import("./unit-defaults.ts");
const { TeamMemory, teamScopeOf } = await import("./team-memory.ts");
const library = await import("./skill-library.ts");
const skills = await import("./skills.ts");
const { createBotHolds } = await import("./host/bot-holds.ts");
const { TeamComputers } = await import("./team-computers.ts");
const { createUsageAttribution, bookingGroup } = await import("./usage-attribution.ts");
const { checkConfirmed, intoGroup } = await import("./routes/share.ts");
const { groupDirectoryPrompt } = await import("./section-context.ts");
const { membersOf } = await import("./event-channels/groups.ts");
const { createUnitRooms } = await import("./unit-rooms.ts");
const { coordinates, holdsTeamTools } = await import("./unit-chief.ts");
const { chiefLevel } = await import("./chief-level.ts");
const { createUnitWall, unitWall } = await import("./unit-wall.ts");
const { canReach, setUnitWall } = await import("./peer-roster.ts");
type BotRecord = import("./store.ts").BotRecord;
type GroupRecord = import("./store.ts").GroupRecord;

// "company" holds "south" and "ops"; Gina answers for "ops".
const node = (name: string, parentId: string | null) => ({ name, parentId, defaultLevel: "chat" as const, archived: false });
const units = new Map([["company", node("Company", null)], ["south", node("South", "company")], ["ops", node("Ops", "company")]]);
const people = new Map([["ops", new Map([["gina", "responsible" as const]])]]);
const coordinators = new Map([["south", "lead"]]);
configureUnitAccess({ read: () => ({ units, people, coordinators }), active: () => new Set(["gina"]), name: () => "Gina" } as never);
afterAll(async () => { configureUnitAccess(null); await removeTempDir(dir); });

const bot = (id: string, unitId?: string) => ({ id, name: id, ...(unitId ? { unitId } : {}) });
const lead = bot("lead", "south"), clerk = bot("clerk", "south"), buyer = bot("buyer", "ops"), loose = bot("loose");
const all = [lead, clerk, buyer, loose];

describe("what a group gives its bots (F9, item by item)", () => {
  it("context: the group's text and the ones above reach the prompt", () => {
    const contexts = createUnitContexts(join(dir, "contexts.json"), join(dir, "contexts.jsonl"));
    contexts.write("company", "We ship on Fridays.", "gina");
    contexts.write("south", "Speak Portuguese.", "gina");
    const prompt = contexts.prompt(units, "south");
    expect(prompt).toContain("We ship on Fridays.");
    expect(prompt).toContain("Speak Portuguese.");
    expect(contexts.prompt(units, "ops")).not.toContain("Speak Portuguese.");
  });

  it("defaults for new bots: they come down the tree, the nearest winning", () => {
    const defaults = createUnitDefaults(join(dir, "defaults.json"));
    defaults.write("company", { soul: "Be brief.", approvalMode: "ask" });
    defaults.write("south", { soul: "Be kind." });
    expect(defaults.effective(units, "south")).toEqual({ soul: "Be kind.", approvalMode: "ask" });
  });

  it("team memory: a group's facts stay with the group", () => {
    const memory = new TeamMemory(join(dir, "memory.json"));
    const scope = teamScopeOf(clerk);
    const { entry } = memory.propose(scope, { kind: "term", name: "Till", detail: "Count twice." }, { botId: clerk.id, botName: clerk.name, threadId: "", at: 1 });
    memory.resolve(scope, entry.id, "accept");
    expect(memory.systemPrompt(teamScopeOf(lead))).toContain("Count twice.");
    expect(memory.systemPrompt(teamScopeOf(buyer))).not.toContain("Count twice.");
  });

  it("skills: a library skill given to the group reaches its bots and no other", () => {
    library.installLibrarySkill({ name: "expense", instructions: "---\nname: expense\ndescription: File an expense.\n---\n\nFile it.\n", source: "lib", reviewState: "approved" });
    library.setLibrarySkillGroups("expense", ["south"]);
    const has = (one: ReturnType<typeof bot>) => skills.resolveBotSkills(one, []).some((skill) => skill.name === "expense");
    expect([clerk, buyer, loose].map(has)).toEqual([true, false, false]);
  });

  it("pause: pausing a group holds its bots, and those of the groups below", () => {
    const holds = createBotHolds({ dataDir: dir, bots: () => all, units: () => units, line: () => "paused", changed: () => {} });
    holds.set("unit", "south", true);
    expect(holds.heldBots()).toEqual(["lead", "clerk"]);
    holds.set("unit", "south", false);
    holds.set("unit", "company", true);
    expect(holds.heldBots()).toEqual(["lead", "clerk", "buyer"]);
    holds.set("unit", "company", false);
  });

  it("computer: the group's shared computer is the one its bots use on Auto", () => {
    const registry = new TeamComputers(join(dir, "computers.json"), "environment");
    const computer = registry.create("South desktop");
    registry.assignUnit(computer.id, "south");
    expect(registry.forBot(clerk)?.id).toBe(computer.id);
    expect(registry.forBot(buyer)).toBeUndefined();
    expect(registry.forBot(loose)).toBeUndefined();
  });

  it("usage: a row is booked to the group the bot is in at that moment", () => {
    const attribute = createUsageAttribution({ group: (botId) => bookingGroup(all.find((one) => one.id === botId)), threadTrigger: () => undefined });
    expect(attribute({ botId: "clerk", turnId: "t1", trigger: { kind: "user" } })).toMatchObject({ unit: "south", unitName: "South" });
    expect(attribute({ botId: "loose", turnId: "t2", trigger: { kind: "user" } })).not.toHaveProperty("unit");
  });

  // The export side (the group's bots, context and coordinator, never people): identity/group-template.e2e.test.ts.
  it("templates: an imported team lands in a group, with the context and coordinator the person confirmed", () => {
    const team = { brief: "Answer within a day.", leader: "desk" };
    expect(() => checkConfirmed(team, team, false)).toThrow(/manage groups/);
    const taken: unknown[] = [];
    intoGroup({ id: "new", name: "Desk", take: (botIds, agreed) => taken.push([botIds, agreed]), drop: () => {} },
      [{ id: "b1", installedPackage: { agentKey: "desk" } } as unknown as BotRecord], { brief: team.brief, leader: team.leader });
    expect(taken).toEqual([[["b1"], { context: team.brief, coordinator: "b1" }]]);
  });

  it("directory: the prompt names the people of the group and who answers for each group it reaches", () => {
    const prompt = groupDirectoryPrompt(clerk, [lead, buyer]);
    expect(prompt).toContain("You can reach 1 other group");
    expect(prompt).toContain("Gina (Ops)");
    expect(groupDirectoryPrompt(buyer, [])).toContain("People in your group (Ops): Gina (Lead).");
  });

  it("event channel: a group fills a slot with the bots in it at that moment", () => {
    const world = { units: new Map([["south", "South"]]), bots: all };
    expect(membersOf({ unit: "south" }, world)).toEqual(["lead", "clerk"]);
  });

  it("room: the group has a room of its own bots, led by its coordinator", () => {
    const rooms: GroupRecord[] = [];
    const store = {
      bots: all as unknown as BotRecord[],
      get groups() { return rooms; },
      createGroup: (name: string, memberIds: string[], _dm: unknown, _folder: unknown, setup: Partial<GroupRecord>) => {
        rooms.push({ id: "room", name, memberIds, ...setup } as GroupRecord);
        return rooms[0]!;
      },
      patchGroup: (_id: string, patch: Partial<GroupRecord>) => Object.assign(rooms[0]!, patch),
    };
    const opened = createUnitRooms({ store: () => store as never, units: () => units }).open("south");
    expect(opened).toMatchObject({ group: { name: "South", memberIds: ["lead", "clerk"], defaultResponder: { kind: "member", botId: "lead" } } });
  });

  it("chief: the group's coordinator leads its bots, and no other group's", () => {
    expect([clerk, buyer, loose].map((one) => coordinates(lead, one))).toEqual([true, false, false]);
  });
  it("chief: nothing else names one, on a bot or on the server", () => {
    // A bot still carrying the old fields has no say: only its group's coordinator and the DmzBot look after a team.
    const old = { ...loose, chiefOfStaff: true, managedSections: ["South"] };
    expect([chiefLevel(old as never), holdsTeamTools(old as never), coordinates(old, clerk)]).toEqual([false, false, false]);
    expect([holdsTeamTools(lead), chiefLevel({ defaultBot: {} } as never)]).toEqual([true, true]);
  });

  it("coordination: bots of one group reach each other; across groups only as the reach setting allows", () => {
    const rule = (reach: "open" | "closed") => ({ reach: () => reach, units: () => units, coordinators: () => coordinators });
    expect(unitWall(clerk, lead, rule("closed"))).toBeNull();
    expect(unitWall(clerk, buyer, rule("closed"))).toBe("closed");
    expect(unitWall(clerk, buyer, rule("open"))).toBeNull();
  });

  it("coordination: the sidebar grouping walls nobody off any more, and nothing bridges two audiences", () => {
    setUnitWall(createUnitWall({ reach: () => "coordinators", units: () => units, coordinators: () => new Map() }));
    const sales = { ...loose, id: "sales", section: "Sales" }, support = { ...loose, id: "support", section: "Support" };
    expect(canReach(sales, support)).toBe(true);
    // A group with no coordinator reaches no other group, and no setting of the sidebar opens it.
    expect(canReach(clerk, buyer)).toBe(false);
    expect(canReach({ ...sales, visibility: { people: ["ana"] } }, support)).toBe(false);
    setUnitWall(null);
  });
});
