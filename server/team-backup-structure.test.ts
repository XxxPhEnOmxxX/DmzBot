// The groups in a team backup (2026-12-13-11 R1c): names, tree, coordinator, context and defaults travel; people never do.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { parseTeamBackup, type TeamBackup } from "../shared/team-backup.ts";
import { DATA_DIR } from "./config.ts";
import { createAutomationLog } from "./host/automation-log.ts";
import { createOrgHost, type OrgHost } from "./host/org-host.ts";
import { createManages } from "./identity/manages.ts";
import { createPeopleDirectory } from "./identity/people-directory.ts";
import { createOrg } from "./identity/org.ts";
import { createUnitWork, type UnitWork } from "./identity/unit-work.ts";
import { activePerson, temporaryIdentity } from "./identity/test-fixtures.ts";
import { personKeyOf } from "./person-key.ts";
import { RoutineManager } from "./routines.ts";
import { Store } from "./store.ts";
import { createChanges } from "./studio/changes.ts";
import { createStructureWrites } from "./studio/structure-writes.ts";
import { teamBackupStructure, type BackupStructure } from "./team-backup-structure.ts";
import { createTeamBackup, importTeamBackup } from "./team-backup.ts";
import { createUnitContexts } from "./unit-context.ts";
import { createUnitDefaults } from "./unit-defaults.ts";
import { createUnitReach } from "./unit-reach.ts";

const selection = () => ({ instanceId: "fixture", model: "fixture-model" });

let identity: ReturnType<typeof temporaryIdentity>, dir: string, host: OrgHost, work: UnitWork, hosted: (single?: boolean) => OrgHost, store: Store, routines: RoutineManager;

beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
  identity = temporaryIdentity();
  dir = mkdtempSync(join(tmpdir(), "dmz-backup-groups-"));
  store = new Store(selection);
  routines = new RoutineManager({ botState: (id) => (store.bot(id) ? "ready" : "missing"), goalState: () => "missing", createTask: (id, title) => store.createTask(id, title), startTurn: async () => { throw new Error("never"); } });
  const org = createOrg(identity.db);
  work = createUnitWork(identity.db, org);
  work.readBotsWith((id) => { const one = store.bot(id); return one ? { name: one.name, unitId: unitOf(id), personal: Boolean(one.defaultBot) } : undefined; });
  hosted = (single = true) => createOrgHost({
    ...(single ? { work } : {}),
    contexts: createUnitContexts(join(dir, "unit-contexts.json")), defaults: createUnitDefaults(join(dir, "unit-defaults.json")), org,
    manages: createManages(identity.db, org.read), people: createPeopleDirectory(identity.db), reach: createUnitReach(join(dir, "unit-reach.json")),
    botUnit: unitOf, botsIn: (unit) => store.bots.filter((bot) => unitOf(bot.id) === unit).length,
    log: createAutomationLog({ file: join(dir, "log.json") }), tell: () => {},
  });
  host = hosted();
});
afterEach(() => { identity.close(); rmSync(dir, { recursive: true, force: true }); });

const person = (email: string, profile = "admin") => { const id = activePerson(identity.db, email, profile).id; return { id, key: personKeyOf(id), email }; };
const structureOf = (who: { id: string; key: string }): BackupStructure => teamBackupStructure({
  host, person: who.key, personId: who.id,
  bot: (id) => store.bot(id),
  write: createStructureWrites({
    org: host, changes: createChanges(identity.db), personId: () => who.id,
    bots: {
      all: () => store.bots, may: () => false, stage: (id, unitId) => void staged.set(id, unitId), unstage: () => staged.clear(),
      place: (_person, id, { unitId, subgroups }) => { placing(id); store.patchBot(id, { unitId: unitId ?? undefined, unitSubgroups: subgroups || undefined }); },
    },
  }),
});
const staged = new Map<string, string | null>(), unitOf = (id: string) => (staged.has(id) ? staged.get(id) ?? undefined : store.bot(id)?.unitId);
/** Stands for the disk: throws while a bot is put in its group. */
let placing: (botId: string) => void = () => {};
const rows = () => identity.db.prepare("SELECT * FROM org_changes").all();
const bot = (name: string, unitId?: string) => {
  const made = store.createBot({ name }, { seedMessages: false });
  if (unitId) store.patchBot(made.id, { unitId });
  return made;
};
const exported = (structure?: BackupStructure) => JSON.parse(JSON.stringify(createTeamBackup(store, routines.listRoutines(), "Groups", undefined, undefined, undefined, structure))) as TeamBackup;
const imported = (backup: unknown, structure?: BackupStructure) => importTeamBackup(store, routines, backup, selection(), { structure });
const unitNamed = (name: string) => host.units().find((unit) => unit.name === name)!;

function company() {
  const boss = person("boss@x.test"), ana = person("ana@x.test", "member");
  const south = host.createUnit(boss.key, { name: "South", label: "Branch", defaultLevel: "view" });
  const desk = host.createUnit(boss.key, { name: "Desk", parentId: south.id });
  host.setPerson(boss.key, south.id, ana.id, "responsible");
  const lead = bot("Lead", desk.id), helper = bot("Helper", south.id);
  bot("Loose");
  store.patchBot(helper.id, { unitSubgroups: true });
  host.setContext(boss.key, south.id, "Closed on Sundays.");
  host.setDefaults(boss.key, desk.id, { soul: "Answer briefly.", capabilityProfile: "support", approvalMode: "auto", modelSelection: selection() });
  host.setCoordinator(boss.key, desk.id, lead.id);
  return { boss, ana, south, desk, lead, helper };
}

describe("groups in a team backup", () => {
  it("goes out and comes back beside what is there, without people, models or approval settings", () => {
    const { boss, ana } = company();
    const backup = exported(structureOf(boss));
    const written = JSON.stringify(backup);
    for (const secret of [ana.id, ana.key, ana.email, boss.id, boss.email, "approvalMode\":\"auto", "modelSelection"]) expect(written).not.toContain(secret);

    const made = imported(backup, structureOf(boss));
    const copy = unitNamed("South 2");
    const below = host.units().find((unit) => unit.parentId === copy.id)!;
    expect(copy).toMatchObject({ label: "Branch", defaultLevel: "view", parentId: null });
    expect(below.name).toBe("Desk");
    expect(host.context(boss.key, copy.id).text).toBe("Closed on Sundays.");
    expect(host.defaults(boss.key, below.id).own).toEqual({ soul: "Answer briefly.", capabilityProfile: "support" });
    expect(made.warnings.join(" ")).toContain("responsible for 2 restored group(s)");
    const byName = (name: string) => made.bots.find((item) => item.name === name)!;
    expect(store.bot(byName("Lead 2").id)!.unitId).toBe(below.id);
    expect(store.bot(byName("Helper 2").id)).toMatchObject({ unitId: copy.id, unitSubgroups: true });
    expect(store.bot(byName("Loose 2").id)!.unitId).toBeUndefined();
    const view = host.view(boss.key).units;
    expect(view.find((unit) => unit.id === below.id)!.coordinatorId).toBe(byName("Lead 2").id);
    // Whoever restored answers for each group that got bots (Q769); nobody comes from the file.
    for (const id of [copy.id, below.id]) expect(view.find((unit) => unit.id === id)!.people?.map(({ id: who, role }) => [who, role])).toEqual([[boss.id, "responsible"]]);
  });

  it("carries no group for who may not create them, and restores the bots without one", () => {
    const { boss } = company();
    const file = exported(structureOf(boss));
    const without = exported();
    expect(without.units).toBeUndefined();
    expect(without.bots.some((item) => item.unitKey)).toBe(false);
    expect(without.warnings.join(" ")).toContain("Groups are not included");

    const before = host.units().length;
    const made = imported(file);
    expect(host.units()).toHaveLength(before);
    expect(made.bots.every((item) => store.bot(item.id)!.unitId === undefined)).toBe(true);
    expect(made.warnings.join(" ")).toContain("groups in this file were not restored");
  });

  it("leaves out the context of a group the exporter does not manage", () => {
    const { south } = company();
    const other = person("other@x.test");
    const view = host.view.bind(host);
    const context = host.context.bind(host);
    host.context = (key, id) => { if (id === south.id) throw new Error("not managed"); return context(key, id); };
    host.view = (key) => ({ ...view(key), units: view(key).units.map((unit) => ({ ...unit, manages: unit.id !== south.id && unit.manages })) });
    const backup = exported(structureOf(other));
    expect(JSON.stringify(backup)).not.toContain("Sundays");
    expect(backup.units!.map((unit) => unit.name)).toEqual(["South", "Desk"]);
    expect(backup.warnings.join(" ")).toContain("1 group(s) go without their context");
  });

  it("takes each group's resource bot and how it gives out work, and brings them back to the restored bots", () => {
    const { boss, ana, south, desk, lead, helper } = company();
    host.work!.change(boss.key, south.id, { bot: lead.id, person: ana.id, pick: "type", types: [{ type: "Order", bots: [lead.id, helper.id] }] });
    const file = exported(structureOf(boss));
    expect(file.units!.map((unit) => unit.work)).toEqual([{ botKey: lead.id, pick: "type", types: [{ type: "Order", botKeys: [lead.id, helper.id] }] }, undefined]);
    expect(JSON.stringify(file)).not.toContain(ana.id);

    const made = imported(file, structureOf(boss)), id = (name: string) => made.bots.find((one) => one.name === name)!.id;
    const copy = unitNamed("South 2"), below = host.units().find((unit) => unit.parentId === copy.id)!;
    expect(work.read(copy.id)).toEqual({ bot: id("Lead 2"), person: null, pick: "type", types: [{ type: "Order", bots: [id("Lead 2"), id("Helper 2")] }] });
    expect(work.resourceOf(below.id)).toEqual({ bot: id("Lead 2"), person: boss.key });
    expect(work.read(south.id), "the group it came from stays as it was").toMatchObject({ bot: lead.id, person: ana.id });
    expect(work.read(desk.id)).toBeNull();
  });

  it("leaves behind the bots of a group's work that the file does not carry", () => {
    const { boss, south, lead, helper } = company();
    host.work!.change(boss.key, south.id, { bot: lead.id, types: [{ type: "Order", bots: [lead.id] }, { type: "Visit", bots: [helper.id, lead.id] }] });
    // Every conversation of this bot is someone else's.
    const file = JSON.parse(JSON.stringify(createTeamBackup(store, [], "Groups", (thread) => store.bot(lead.id)!.threadId !== thread, undefined, undefined, structureOf(boss))));
    expect(file.units[0].work).toEqual({ types: [{ type: "Visit", botKeys: [helper.id] }] });
  });

  it("neither writes nor restores it while the single line is off", () => {
    const { boss, south, lead } = company();
    host.work!.change(boss.key, south.id, { bot: lead.id });
    const file = exported(structureOf(boss));
    host = hosted(false);
    expect(JSON.stringify(exported(structureOf(boss)))).not.toContain('"work"');
    imported(file, structureOf(boss));
    expect(work.read(unitNamed("South 2").id)).toBeNull();
  });

  const forged: Array<[string, (file: any) => void]> = [
    ["a bot in a group the file does not have", (file) => { file.bots[0].unitKey = "someone-elses-group"; }],
    ["a parent the file does not have", (file) => { file.units[0].parentKey = "someone-elses-group"; }],
    ["groups inside each other", (file) => { file.units[0].parentKey = file.units[1].key; }],
    ["two groups with one key", (file) => { file.units[1].key = file.units[0].key; }],
    ["a tree deeper than groups go", (file) => {
      for (let i = 0, parentKey = file.units[1].key; i < 4; i++) { file.units.push({ key: `deep${i}`, parentKey, name: `Deep ${i}`, label: "", defaultLevel: "chat" }); parentKey = `deep${i}`; }
    }],
    ["a context too large", (file) => { file.units[0].context = "x".repeat(24_001); }],
    ["instructions too large", (file) => { file.units[0].defaults = { soul: "é".repeat(12_001) }; }],
    ["a default that loosens approval", (file) => { file.units[0].defaults = { approvalMode: "auto" }; }],
    ["a coordinator that is not a bot of the group", (file) => { file.units[0].coordinatorKey = file.bots.find((item: any) => !item.unitKey).key; }],
    ["a resource bot from outside the group's branch", (file) => { file.units[1].work = { botKey: file.bots.find((item: any) => item.name === "Helper").key }; }],
    ["a bot named for a type that the file does not have", (file) => { file.units[0].work = { types: [{ type: "Order", botKeys: ["someone-elses-bot"] }] }; }],
    ["a type named twice", (file) => { const botKeys = [file.bots.find((item: any) => item.name === "Helper").key]; file.units[0].work = { types: [{ type: "Order", botKeys }, { type: "order", botKeys }] }; }],
    ["a coordinator the file does not have", (file) => { file.units[0].coordinatorKey = "a-bot-of-another-owner"; }],
  ];
  it.each(forged)("refuses %s, and writes nothing", (_case, forge) => {
    const { boss } = company();
    const file = exported(structureOf(boss));
    forge(file);
    const counts = () => [store.bots.length, store.groups.length, host.units().length];
    const before = counts();
    expect(() => imported(file, structureOf(boss))).toThrow("Invalid backup");
    expect(() => parseTeamBackup(file)).toThrow("Invalid backup");
    expect(counts()).toEqual(before);
  });

  it("leaves one line, that nothing undoes, and no text in it", () => {
    const { boss } = company();
    imported(exported(structureOf(boss)), structureOf(boss));
    expect(rows()).toMatchObject([{ by: boss.id, via: "screen", undo: null }]);
    const kept = JSON.parse(String(rows()[0]!.operations)) as { op: string }[];
    expect(kept.map((one) => one.op).sort()).toEqual(["add_person", "add_person", "create_group", "create_group", "move_bot", "move_bot", "set_coordinator", "set_group_context", "set_group_defaults"]);
    for (const text of ["Sundays", "briefly"]) expect(JSON.stringify(rows())).not.toContain(text);
  });

  it("leaves no group, bot nor line when a bot cannot be put in its group", () => {
    const { boss } = company(), file = exported(structureOf(boss)), before = [store.bots.length, host.units().length, rows().length];
    let left = 1;
    placing = () => { if (left-- === 0) throw new Error("disk full"); };
    try { expect(() => imported(file, structureOf(boss))).toThrow("disk full"); } finally { placing = () => {}; }
    expect([store.bots.length, host.units().length, rows().length]).toEqual(before);
  });

  it("undoes the bots when the groups cannot be made", () => {
    const { boss } = company();
    const file = exported(structureOf(boss));
    const counts = () => [store.bots.length, host.units().length];
    const before = counts();
    host.setCoordinator = () => { throw new Error("refused"); };
    expect(() => imported(file, structureOf(boss))).toThrow("refused");
    expect(counts()).toEqual(before);
  });
});
