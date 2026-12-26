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
import { activePerson, temporaryIdentity } from "./identity/test-fixtures.ts";
import { personKeyOf } from "./person-key.ts";
import { RoutineManager } from "./routines.ts";
import { Store } from "./store.ts";
import { teamBackupStructure, type BackupStructure } from "./team-backup-structure.ts";
import { createTeamBackup, importTeamBackup } from "./team-backup.ts";
import { createUnitContexts } from "./unit-context.ts";
import { createUnitDefaults } from "./unit-defaults.ts";
import { createUnitReach } from "./unit-reach.ts";

const selection = () => ({ instanceId: "fixture", model: "fixture-model" });

let identity: ReturnType<typeof temporaryIdentity>, dir: string, host: OrgHost, store: Store, routines: RoutineManager;

beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
  identity = temporaryIdentity();
  dir = mkdtempSync(join(tmpdir(), "dmz-backup-groups-"));
  store = new Store(selection);
  routines = new RoutineManager({ botState: (id) => (store.bot(id) ? "ready" : "missing"), goalState: () => "missing", createTask: (id, title) => store.createTask(id, title), startTurn: async () => { throw new Error("never"); } });
  const org = createOrg(identity.db);
  host = createOrgHost({
    contexts: createUnitContexts(join(dir, "unit-contexts.json")), defaults: createUnitDefaults(join(dir, "unit-defaults.json")), org,
    manages: createManages(identity.db, org.read), people: createPeopleDirectory(identity.db), reach: createUnitReach(join(dir, "unit-reach.json")),
    botUnit: (id) => store.bot(id)?.unitId, botsIn: (unit) => store.bots.filter((bot) => bot.unitId === unit).length,
    log: createAutomationLog({ file: join(dir, "log.json") }), tell: () => {},
  });
});
afterEach(() => { identity.close(); rmSync(dir, { recursive: true, force: true }); });

const person = (email: string, profile = "admin") => { const id = activePerson(identity.db, email, profile).id; return { id, key: personKeyOf(id), email }; };
const structureOf = (who: { id: string; key: string }): BackupStructure => teamBackupStructure({
  host, person: who.key, personId: who.id,
  bot: (id) => store.bot(id),
  place: (botId, unitId, subgroups) => void store.patchBot(botId, { unitId, unitSubgroups: subgroups || undefined }),
});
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
