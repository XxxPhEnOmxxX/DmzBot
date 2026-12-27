import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createManages } from "../identity/manages.ts";
import { createOrg, OrgError } from "../identity/org.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { createUnitReach } from "../unit-reach.ts";
import { createUnitContexts } from "../unit-context.ts";
import { createUnitDefaults } from "../unit-defaults.ts";
import { createOrgHost } from "./org-host.ts";
import { createAutomationLog } from "./automation-log.ts";
import { personKeyOf } from "../person-key.ts";

let identity: ReturnType<typeof temporaryIdentity>, dir: string;
let bots = new Map<string, number>();
let told: Array<{ person: string; unit: string }> = [];
let log: ReturnType<typeof createAutomationLog>;
let host: ReturnType<typeof createOrgHost>;

beforeEach(() => {
  identity = temporaryIdentity();
  dir = mkdtempSync(join(tmpdir(), "dmz-org-host-"));
  bots = new Map();
  told = [];
  const org = createOrg(identity.db);
  log = createAutomationLog({ file: join(dir, "log.json") });
  host = createOrgHost({
    contexts: createUnitContexts(join(dir, "unit-contexts.json")),
    defaults: createUnitDefaults(join(dir, "unit-defaults.json")),
    org,
    manages: createManages(identity.db, org.read),
    people: createPeopleDirectory(identity.db),
    botUnit: () => undefined, reach: createUnitReach(join(dir, "unit-reach.json")), botsIn: (unit) => bots.get(unit) ?? 0,
    log,
    tell: (person, news) => told.push({ person, unit: news.unit }),
  });
});
afterEach(() => { identity.close(); rmSync(dir, { recursive: true, force: true }); });

const person = (email: string, profile = "member") => { const id = activePerson(identity.db, email, profile).id; return { id, key: personKeyOf(id) }; };
const disable = (id: string) => identity.db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(id);
const codeOf = (fn: () => unknown) => { try { fn(); } catch (error) { return error instanceof OrgError ? error.code : String(error); } return "none"; };

describe("who sees and changes the structure", () => {
  it("lets a responsible put a member in their branch and nowhere else", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), ana = person("ana@x.test");
    const south = host.createUnit(boss.key, { name: "Sul" }).id;
    const money = host.createUnit(boss.key, { name: "Financeiro", parentId: south }).id;
    const north = host.createUnit(boss.key, { name: "Norte" }).id;
    host.setPerson(boss.key, south, gina.id, "responsible");
    host.setPerson(gina.key, money, ana.id, "member");
    expect(codeOf(() => host.setPerson(gina.key, north, ana.id, "member"))).toBe("denied");
    expect(codeOf(() => host.createUnit(gina.key, { name: "X" }))).toBe("denied");
  });

  it("shows the whole tree to anyone active, people only of the groups one is in or manages, candidates only to who manages", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), ana = person("ana@x.test"), caio = person("caio@x.test");
    const south = host.createUnit(boss.key, { name: "Sul" }).id;
    const north = host.createUnit(boss.key, { name: "Norte" }).id;
    host.setPerson(boss.key, south, gina.id, "responsible");
    host.setPerson(boss.key, north, ana.id, "member");
    const seenBy = (key: string) => host.view(key);
    const anas = seenBy(ana.key);
    expect(anas.units.map((unit) => unit.name)).toEqual(["Sul", "Norte"]);
    expect(anas.units.map((unit) => unit.people !== undefined)).toEqual([false, true]);
    expect(anas.candidates).toBeUndefined();
    expect(anas.structure).toBe(false);
    const ginas = seenBy(gina.key);
    expect(ginas.units[0]).toMatchObject({ manages: true, people: [{ id: gina.id, role: "responsible" }] });
    expect(ginas.candidates!.map((one) => one.id)).toContain(caio.id);
    expect(seenBy(boss.key).structure).toBe(true);
  });
});

describe("groups with bots only (Q769)", () => {
  it("keeps a responsible while the group has bots and no members", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), ana = person("ana@x.test");
    const unit = host.createUnit(boss.key, { name: "Robôs" }).id;
    host.setPerson(boss.key, unit, gina.id, "responsible");
    bots.set(unit, 4);
    expect(codeOf(() => host.removePerson(boss.key, unit, gina.id))).toBe("responsible");
    expect(codeOf(() => host.setPerson(boss.key, unit, gina.id, "member"))).toBe("responsible");
    expect(host.view(boss.key).units[0]!.people).toMatchObject([{ id: gina.id, role: "responsible" }]);
    host.setPerson(boss.key, unit, ana.id, "member");
    expect(codeOf(() => host.setPerson(boss.key, unit, gina.id, "member"))).toBe("none");
    host.setPerson(boss.key, unit, gina.id, "responsible");
    expect(codeOf(() => host.removePerson(boss.key, unit, gina.id))).toBe("none");
    expect(codeOf(() => host.removePerson(boss.key, unit, ana.id))).toBe("responsible");
  });

  it("does not count a disabled responsible as the one who remains", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), rui = person("rui@x.test");
    const unit = host.createUnit(boss.key, { name: "Robôs" }).id;
    host.setPerson(boss.key, unit, gina.id, "responsible");
    host.setPerson(boss.key, unit, rui.id, "responsible");
    bots.set(unit, 1);
    disable(rui.id);
    expect(codeOf(() => host.removePerson(boss.key, unit, gina.id))).toBe("responsible");
    expect(codeOf(() => host.setPerson(boss.key, unit, gina.id, "member"))).toBe("responsible");
    expect(codeOf(() => host.removePerson(boss.key, unit, rui.id))).toBe("none");
  });

  it("does not archive a group that still has bots", () => {
    const boss = person("admin@x.test", "admin");
    const unit = host.createUnit(boss.key, { name: "Fila" }).id;
    bots.set(unit, 1);
    expect(codeOf(() => host.archiveUnit(boss.key, unit))).toBe("not-empty");
  });
});

describe("a group left with no active responsible (Q772)", () => {
  it("tells whoever has org.manage once, records it and leaves the group to them", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), ana = person("ana@x.test");
    const unit = host.createUnit(boss.key, { name: "Sul" }).id;
    host.setPerson(boss.key, unit, gina.id, "responsible");
    expect(codeOf(() => host.setPerson(boss.key, unit, ana.id, "member"))).toBe("none");
    host.noticeOrphans();
    expect(told).toEqual([]);
    disable(gina.id);
    host.noticeOrphans();
    host.noticeOrphans();
    expect(told).toEqual([{ person: boss.key, unit }]);
    expect(log.events()).toMatchObject([{ type: "group-without-responsible", subject: { kind: "group", id: unit }, needsAttention: true }]);
    expect(codeOf(() => host.removePerson(boss.key, unit, ana.id))).toBe("none");
  });

  it("tells of a group with bots and no responsible of its own, unless one above covers it", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), ana = person("ana@x.test");
    const alone = host.createUnit(boss.key, { name: "Solto" }).id;
    const top = host.createUnit(boss.key, { name: "Topo" }).id;
    const below = host.createUnit(boss.key, { name: "Baixo", parentId: top }).id;
    host.setPerson(boss.key, alone, ana.id, "member");
    host.setPerson(boss.key, below, ana.id, "member");
    host.setPerson(boss.key, top, gina.id, "responsible");
    bots.set(alone, 2);
    bots.set(below, 1);
    host.noticeOrphans();
    host.noticeOrphans();
    expect(told).toEqual([{ person: boss.key, unit: alone }]);
    disable(gina.id);
    host.noticeOrphans();
    expect(told).toEqual([{ person: boss.key, unit: alone }, { person: boss.key, unit: top }, { person: boss.key, unit: below }]);
  });

  it("says nothing of a group without bots that never had a responsible, or has one above", () => {
    const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), rui = person("rui@x.test");
    host.createUnit(boss.key, { name: "Solto" });
    const top = host.createUnit(boss.key, { name: "Topo" }).id;
    const below = host.createUnit(boss.key, { name: "Baixo", parentId: top }).id;
    host.setPerson(boss.key, top, gina.id, "responsible");
    host.setPerson(boss.key, below, rui.id, "responsible");
    disable(rui.id);
    host.noticeOrphans();
    expect(told).toEqual([]);
  });
});
