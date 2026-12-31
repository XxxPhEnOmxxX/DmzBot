import { afterEach, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { appResource, botTarget, groupTarget, mcpResource, type GrantTarget, type ResourceKey } from "../../shared/resource-grants.ts";
import type { StudioItem } from "../../shared/studio.ts";
import { readBotResponsibilityWith } from "../bot-responsibility.ts";
import { VisibleSet } from "../bot-visibility.ts";
import type { AppConfig } from "../config.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createResourceRelease } from "../resource-release.ts";
import { shownSkills } from "../routes/bot-skills.ts";
import { installLibrarySkill, setLibrarySkillEveryBot, setLibrarySkillGroups, setLibrarySkillOptOut } from "../skill-library.ts";
import { installSkill, listSkills } from "../skills.ts";
import type { BotRecord } from "../store.ts";
import { configureUnitAccess } from "../unit-access.ts";
import { unitLine } from "../unit-grants.ts";
import { readItems, type ItemsDeps } from "./items.ts";

const LIA = personKeyOf("lia"), RUI = personKeyOf("rui");
const UNITS = new Map([["ops", null], ["desk", "ops"], ["tax", null]].map(([id, parentId]) => [id!, { parentId, name: `Group ${id}`, archived: false, defaultLevel: "chat" as const }]));
const SERVERS = {
  sheets: { type: "http", url: "https://sheets.example/secret-path", enabled: true },
  erp: { type: "stdio", command: "/opt/erp-secret-binary", args: ["--token-file"], enabled: false },
  mine: { type: "http", url: "https://mine.example/mcp", enabled: true, bot: "a" },
};
const closes: (() => void)[] = [];
afterEach(() => {
  for (const close of closes.splice(0)) close();
  readBotResponsibilityWith(() => undefined, () => false);
  configureUnitAccess(null);
});

const bot = (id: string, more: Partial<BotRecord> = {}) => ({ id, name: `Bot ${id}`, threadId: `t-${id}`, visibility: "everyone", createdBy: LIA, ...more }) as BotRecord;
const skillText = (name: string) => `---\nname: ${name}\ndescription: Does ${name}.\n---\n\n# ${name}\nSECRET-BODY\n`;

interface World { bots: BotRecord[]; grants?: [ResourceKey, GrantTarget][]; coordinators?: Record<string, string>; computer?: { id: string; name: string; general: boolean; unit?: string } }
function readAs(key: string, world: World, permissions: Permission[] = [], over: Partial<ItemsDeps> = {}) {
  const { bots } = world, may = new Set(permissions);
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const grants = createResourceGrants(db);
  const lineOf = (botId: string) => unitLine(UNITS, bots.find((one) => one.id === botId)?.unitId);
  grants.readGroupsWith({ botIds: () => bots.map((one) => one.id), lineOf, nameOf: (id) => id });
  for (const [resource, target] of world.grants ?? []) grants.grant(resource, target, "cli");
  configureUnitAccess({ read: () => ({ units: UNITS, people: new Map(), coordinators: new Map(Object.entries(world.coordinators ?? {})) }), active: () => new Set(["lia", "rui"]) });
  const auth = { kind: "session", via: "cookie", session: { id: "s", userId: key === LIA ? "lia" : "rui", identityPerson: true }, principal: { permissions: may } } as unknown as RequestAuth;
  const visible = new VisibleSet(bots, [], { kind: "member", person: key, org: true, ...(may.has("bots.manage") ? { manages: true as const } : {}) }, undefined, { of: () => undefined, person: key, ownerActive: () => true });
  const release = createResourceRelease({ grants, mcpServers: () => SERVERS, connectedApps: async () => [], personApps: () => [], bot: () => null, cutTakesEffect: () => "now" });
  const deps: ItemsDeps = {
    bots: () => bots, servers: release.servers, apps: ["gmail", "slack"], grants, lineOf,
    appReleased: (botId, slug) => grants.granted(botId, appResource(slug)),
    skills: (one, who, names) => shownSkills({ cfg: { features: { skillsLibrary: true } } as AppConfig, listBotSkills: (each) => listSkills(each.id) }, one, who, one.threadId, names),
    profileOff: () => [],
    memory: () => [{ path: "memory/clients.md", name: "clients.md", bytes: 1, modifiedAt: 1 }],
    computer: () => world.computer,
    units: () => [...UNITS].map(([id, unit]) => ({ id, name: unit.name })),
    ...over,
  };
  return readItems({ person: key, auth, visible }, deps);
}
type Read = ReturnType<typeof readItems>;
const item = (read: Read, holder: string, family: string, name: string): StudioItem | undefined => read.items.find((one) => one.holder === holder && one.family === family && one.name === name);
const has = (read: Read, family: string, name: string, holder = "bot:a") => { const found = item(read, holder, family, name); return found && { meaning: found.meaning, origin: found.origin, ...(found.state ? { state: found.state } : {}) }; };

const own = { meaning: "assigned", origin: { kind: "own" } };

describe("where a company resource of a bot came from", () => {
  const releasedTo = (...targets: GrantTarget[]): World => ({ bots: [bot("a", { unitId: "desk" })], grants: targets.map((target) => [mcpResource("sheets"), target]) });

  it("is granted and inherited when released to all or to a group of the bot's line", () => {
    expect(has(readAs(LIA, releasedTo("all"), ["connectors.manage"]), "mcp", "sheets")).toEqual({ meaning: "granted", origin: { kind: "inherited", from: "company" } });
    for (const group of ["desk", "ops"]) {
      expect(has(readAs(LIA, releasedTo(groupTarget(group)), ["connectors.manage"]), "mcp", "sheets")).toEqual({ meaning: "granted", origin: { kind: "inherited", from: `unit:${group}` } });
    }
    expect(has(readAs(LIA, releasedTo(groupTarget("tax"))), "mcp", "sheets")).toBeUndefined();
  });

  it("is assigned and the bot's own when released to the bot, whoever else has it", () => {
    expect(has(readAs(LIA, releasedTo(botTarget("a"))), "mcp", "sheets")).toEqual(own);
    expect(has(readAs(LIA, releasedTo("all", botTarget("a")), ["connectors.manage"]), "mcp", "sheets")).toEqual(own);
  });

  it("names no origin to who doesn't manage connectors", () => {
    expect(has(readAs(LIA, releasedTo(groupTarget("ops"))), "mcp", "sheets")).toEqual({ meaning: "granted", origin: { kind: "inherited" } });
  });

  it("is blocked when inherited and left out by the bot itself", () => {
    const grants: World["grants"] = [[mcpResource("sheets"), "all"], [appResource("gmail"), groupTarget("ops")], [appResource("slack"), "all"]];
    const chosen = readAs(LIA, { bots: [bot("a", { unitId: "desk", mcpServers: [], connectorTools: { slack: { tools: "*" } } })], grants });
    expect(has(chosen, "mcp", "sheets")).toEqual({ meaning: "granted", origin: { kind: "blocked" } });
    expect(has(chosen, "app", "gmail")).toEqual({ meaning: "granted", origin: { kind: "blocked" } });
    expect(has(chosen, "app", "slack")).toEqual({ meaning: "granted", origin: { kind: "inherited" } });
    const off = readAs(LIA, { bots: [bot("a", { composio: false })], grants });
    expect(has(off, "app", "slack")).toEqual({ meaning: "granted", origin: { kind: "blocked" } });
    // The window of today leaves an app out by its level alone.
    const levels = readAs(LIA, { bots: [bot("a", { unitId: "desk", connectorScopes: { apps: { slack: "read" } } })], grants });
    expect([has(levels, "app", "gmail")?.origin.kind, has(levels, "app", "slack")?.origin.kind]).toEqual(["blocked", "inherited"]);
  });

  it("offers leaving an app out to who edits the bot, while its apps are on", () => {
    const grants: World["grants"] = [[appResource("gmail"), "all"]], can = (more: Partial<BotRecord>) => item(readAs(LIA, { bots: [bot("a", more)], grants }), "bot:a", "app", "gmail")?.can;
    expect(can({})).toEqual([{ op: "set_bot_app", allowed: true }]);
    expect(can({ composio: false })).toEqual([{ op: "set_bot_app", allowed: false, reason: "apps-off" }]);
  });

  it("counts a server kept by the bot as its own, and no other bot's", () => {
    const read = readAs(LIA, { bots: [bot("a"), bot("b")] });
    expect(has(read, "mcp", "mine")).toEqual(own);
    expect(has(read, "mcp", "mine", "bot:b")).toBeUndefined();
  });

  it("says a server turned off for everyone, and never its address or command", () => {
    const read = readAs(LIA, { bots: [bot("a")], grants: [[mcpResource("erp"), "all"], [mcpResource("sheets"), "all"]] });
    expect(has(read, "mcp", "erp")).toEqual({ meaning: "granted", origin: { kind: "inherited" }, state: "disabled" });
    expect(JSON.stringify(read)).not.toMatch(/https:|secret|token-file/u);
  });
});

describe("the skills, memory, folders, computer and coordination of a bot", () => {
  const library = (...names: string[]) => { for (const name of names) installLibrarySkill({ name, instructions: skillText(name), source: "test", reviewState: "approved" }); };

  it("inherits a skill of every bot and of its own group, and none of the group above", () => {
    const world = { bots: [bot("a", { unitId: "desk", assignedSkills: ["given"] })] };
    configureUnitAccess({ read: () => ({ units: UNITS, people: new Map() }), active: () => new Set() });
    library("all-round", "desk-only", "ops-only", "given", "refused");
    setLibrarySkillEveryBot("all-round", true);
    setLibrarySkillEveryBot("refused", true);
    setLibrarySkillGroups("desk-only", ["desk"]);
    setLibrarySkillGroups("ops-only", ["ops"]);
    setLibrarySkillOptOut("a", "refused", true);
    expect("error" in installSkill("a", "test", [{ path: "SKILL.md", content: skillText("homemade") }])).toBe(false);
    const read = readAs(LIA, world, ["connectors.manage"]);
    expect(has(read, "skill", "all-round")).toEqual({ meaning: "granted", origin: { kind: "inherited", from: "company" } });
    expect(has(read, "skill", "desk-only")).toEqual({ meaning: "granted", origin: { kind: "inherited", from: "unit:desk" } });
    expect(has(read, "skill", "ops-only")).toBeUndefined();
    expect(has(read, "skill", "given")).toEqual(own);
    expect(has(read, "skill", "homemade")).toMatchObject(own);
    expect(has(read, "skill", "refused")).toEqual({ meaning: "granted", origin: { kind: "blocked", from: "company" } });
    // One given to this bot alone is taken away from it, not left out by it.
    expect(["refused", "all-round", "given"].map((name) => item(read, "bot:a", "skill", name)?.can)).toEqual([[{ op: "set_bot_skill", allowed: true }], [{ op: "set_bot_skill", allowed: true }], []]);
    expect(has(readAs(LIA, world), "skill", "refused")).toEqual({ meaning: "granted", origin: { kind: "blocked" } });
    expect(JSON.stringify(read)).not.toContain("SECRET-BODY");
  });

  it("names the library's skills as they are in each answer, for a bot told only the names", () => {
    const world = { bots: [bot("a")] }, names = () => readAs(LIA, world, [], { open: new Set() });
    library("before-read");
    setLibrarySkillEveryBot("before-read", true);
    expect(has(names(), "skill", "before-read")).toBeDefined();
    library("after-read");
    setLibrarySkillEveryBot("after-read", true);
    expect(has(names(), "skill", "after-read")).toBeDefined();
    setLibrarySkillEveryBot("before-read", false);
    expect(has(names(), "skill", "before-read")).toBeUndefined();
  });

  it("assigns memory, folder and coordination to the bot itself", () => {
    const read = readAs(LIA, { bots: [bot("a", { unitId: "desk", cwd: "/work/books", memoryEnabled: false })], coordinators: { desk: "a" } });
    expect(has(read, "memory", "MEMORY.md")).toEqual({ ...own, state: "off" });
    expect(has(read, "memory", "clients.md")).toEqual({ ...own, state: "off" });
    expect(has(read, "folder", "/work/books")).toEqual(own);
    expect(has(read, "coordination", "Group desk")).toEqual(own);
    expect(JSON.stringify(read)).not.toContain("secret-place");
  });

  it("inherits the group's computer, told only to who may see computers", () => {
    const world: World = { bots: [bot("a", { unitId: "desk" })], computer: { id: "c1", name: "Workshop PC", general: false, unit: "desk" } };
    expect(has(readAs(LIA, world, ["bots.trust", "connectors.manage"]), "computer", "Workshop PC")).toEqual({ meaning: "granted", origin: { kind: "inherited", from: "unit:desk" } });
    expect(has(readAs(LIA, world), "computer", "Workshop PC")).toBeUndefined();
  });
});

describe("who is told what a bot has", () => {
  const world: World = { bots: [bot("a", { unitId: "desk" })], grants: [[mcpResource("sheets"), groupTarget("ops")]] };

  it("withholds it from who only chats", () => {
    const read = readAs(RUI, world);
    expect(read).toMatchObject({ items: [], unavailable: [] });
    expect([...read.withheld]).toEqual(["a"]);
  });

  it("tells its owner, who manages bots and who answers for its group", () => {
    expect(has(readAs(LIA, world), "mcp", "sheets")).toBeDefined();
    expect(has(readAs(RUI, world, ["bots.manage"]), "mcp", "sheets")).toBeDefined();
    readBotResponsibilityWith((id) => world.bots.find((one) => one.id === id), (person, unitId) => person === RUI && unitId === "desk");
    expect(has(readAs(RUI, world), "mcp", "sheets")).toBeDefined();
  });

  it("neither tells nor withholds one the reader doesn't see", () => {
    const read = readAs(RUI, { bots: [bot("a", { visibility: { people: [LIA] } })] });
    expect(read.items).toEqual([]);
    expect(read.withheld.size).toBe(0);
  });

  it("tells what is released to a group or to the company only to who manages connectors", () => {
    const grants: World["grants"] = [[mcpResource("sheets"), groupTarget("ops")], [appResource("gmail"), "all"]];
    const read = readAs(RUI, { bots: [], grants }, ["connectors.manage"]);
    expect(has(read, "mcp", "sheets", "unit:ops")).toEqual({ meaning: "granted", origin: { kind: "own" } });
    expect(has(read, "app", "gmail", "company")).toEqual({ meaning: "granted", origin: { kind: "own" } });
    expect(readAs(RUI, { bots: [], grants }).items).toEqual([]);
  });

  it("names the family it could not read and keeps the others", () => {
    const read = readAs(LIA, world, [], { memory: () => { throw new Error("disk"); }, apps: null });
    expect(read.unavailable).toEqual(["app", "memory"]);
    expect(has(read, "mcp", "sheets")).toBeDefined();
    expect(read.items.some((one) => one.family === "memory")).toBe(false);
  });
});

describe("turning on what a bot goes without", () => {
  const canOf = (read: Read, family: string, name: string) => item(read, "bot:a", family, name)?.can.find((one) => one.op === (family === "mcp" ? "set_bot_servers" : "set_bot_app"));
  const grants: World["grants"] = [[mcpResource("sheets"), botTarget("a")], [appResource("slack"), botTarget("a")]];
  const out = { mcpServers: [], connectorScopes: { apps: {} } } satisfies Partial<BotRecord>;
  const each = (more: Partial<BotRecord>, permissions: Permission[] = []) => {
    const read = readAs(LIA, { bots: [bot("a", more)], grants }, permissions);
    return [canOf(read, "mcp", "sheets"), canOf(read, "app", "slack")];
  };
  const both = (more: object) => [{ op: "set_bot_servers", ...more }, { op: "set_bot_app", ...more }];

  it("takes managing connections, and leaving it out does not", () => {
    expect(each({})).toEqual(both({ allowed: true }));
    expect(each(out)).toEqual(both({ allowed: false, reason: "connectors.manage" }));
    expect(each(out, ["bots.manage"])).toEqual(both({ allowed: false, reason: "connectors.manage" }));
    expect(each(out, ["connectors.manage"])).toEqual(both({ allowed: true }));
  });

  it("is the person's on their own DmzBot", () => {
    expect(each({ ...out, defaultBot: { person: LIA } })).toEqual(both({ allowed: true }));
  });

  it("is of who manages the bot, whoever the owner is, when they closed it", () => {
    for (const more of [{}, { defaultBot: { person: LIA } }]) expect(each({ ...out, ...more, managerLimits: out }, ["connectors.manage"])).toEqual(both({ allowed: false, reason: "manages-bot" }));
    expect(each({ ...out, managerLimits: out }, ["connectors.manage", "bots.manage"])).toEqual(both({ allowed: true }));
  });
});

describe("what is connected to a bot", () => {
  const world = { bots: [bot("a", { connections: ["images", "browser", "computer"], toolsOff: ["images"] }), bot("b")] };
  const capabilities = (read: Read) => read.items.filter((one) => one.family === "capability").map(({ holder, name, state, can, meaning }) => [holder, name, state, meaning, can.map(({ op, allowed }) => `${op} ${allowed}`)]);

  it("is on the map, said to be off when a limit still closes it, and nothing is there for what is not connected", () => {
    const can = ["disconnect_bot true"];
    expect(capabilities(readAs(LIA, world))).toEqual([["bot:a", "images", "off", "assigned", can], ["bot:a", "browser", undefined, "assigned", can], ["bot:a", "computer", undefined, "assigned", can]]);
  });

  it("is only for who is told the bot's items", () => {
    expect(capabilities(readAs(RUI, world))).toEqual([]);
    expect(capabilities(readAs(RUI, world, ["bots.manage"]))).toHaveLength(3);
  });
});
