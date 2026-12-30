import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readAudit, verifyAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { createOrg, ORG_LIMITS, OrgError } from "./org.ts";
import { createProfile } from "./profiles.ts";
import { activePerson, temporaryIdentity } from "./test-fixtures.ts";

let identity: ReturnType<typeof temporaryIdentity>;
let db: DatabaseSync;
let org: ReturnType<typeof createOrg>;
beforeEach(() => { identity = temporaryIdentity(); db = identity.db; org = createOrg(db); });
afterEach(() => identity.close());

const codeOf = (fn: () => unknown) => { try { fn(); } catch (error) { return error instanceof OrgError ? error.code : String(error); } return "none"; };
const make = (name: string, parentId?: string) => org.createUnit("cli", { name, parentId }).id;
const person = (email: string, profile = "member") => activePerson(db, email, profile).id;
const profileWith = (name: string, permissions: Parameters<typeof createProfile>[2]["permissions"]) =>
  createProfile(db, "cli", { name, requiresCode: true, permissions }).id;
const disable = (id: string) => db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(id);
const version = () => org.read().version;

describe("the tree", () => {
  it("creates groups at the top and below, with a free label and the chat level by default", () => {
    const south = org.createUnit("cli", { name: "  Sul  ", label: "Filial" });
    const north = org.createUnit("cli", { name: "Norte", defaultLevel: "view" });
    const money = org.createUnit("cli", { name: "Financeiro", parentId: south.id });
    expect(south).toMatchObject({ name: "Sul", label: "Filial", parentId: null, defaultLevel: "chat", archived: false });
    expect(north.defaultLevel).toBe("view");
    expect(org.read().units.get(money.id)!.parentId).toBe(south.id);
  });

  it("renames, relabels, changes the level and moves", () => {
    const a = make("A"), b = make("B");
    org.changeUnit("cli", b, { name: "Beta", label: "Turno", defaultLevel: "view", parentId: a });
    expect(org.read().units.get(b)).toMatchObject({ name: "Beta", label: "Turno", defaultLevel: "view", parentId: a });
    org.changeUnit("cli", b, { parentId: null });
    expect(org.read().units.get(b)!.parentId).toBeNull();
  });

  it("refuses a name that is empty, too long or taken by a living sibling, and keeps it free elsewhere", () => {
    const a = make("Ágil");
    expect(codeOf(() => make("   "))).toBe("name");
    expect(codeOf(() => make("x".repeat(ORG_LIMITS.name + 1)))).toBe("name");
    expect(codeOf(() => org.createUnit("cli", { name: "B", label: "x".repeat(ORG_LIMITS.label + 1) }))).toBe("name");
    expect(codeOf(() => make("ágil"))).toBe("name");
    const child = make("Ágil", a);
    expect(codeOf(() => org.changeUnit("cli", child, { parentId: null }))).toBe("name");
    org.archiveUnit("cli", child, { bots: 0 });
    org.archiveUnit("cli", a, { bots: 0 });
    expect(codeOf(() => make("ágil"))).toBe("none");
  });

  it("refuses a cycle", () => {
    const a = make("A"), b = make("B", a), c = make("C", b);
    expect(codeOf(() => org.changeUnit("cli", a, { parentId: a }))).toBe("cycle");
    expect(codeOf(() => org.changeUnit("cli", a, { parentId: c }))).toBe("cycle");
  });

  it("goes five deep and no further, counting what a move carries with it", () => {
    let last = make("1");
    for (const name of ["2", "3", "4", "5"]) last = make(name, last);
    expect(codeOf(() => make("6", last))).toBe("depth");
    const a = make("a"), b = make("b", a);
    make("c", b);
    const three = [...org.read().units.values()].find((unit) => unit.name === "3")!.id;
    expect(codeOf(() => org.changeUnit("cli", a, { parentId: three }))).toBe("depth");
    const two = org.read().units.get(three)!.parentId!;
    expect(codeOf(() => org.changeUnit("cli", a, { parentId: two }))).toBe("none");
  });

  it("holds 500 living groups and 2000 people in one, and says which limit was met", () => {
    const insert = db.prepare("INSERT INTO org_units (id, name, created_at, updated_at) VALUES (?, ?, 0, 0)");
    withTransaction(db, () => { for (let i = 0; i < ORG_LIMITS.units; i++) insert.run(`u${i}`, `u${i}`); });
    expect(codeOf(() => make("one more"))).toBe("units");
    org.archiveUnit("cli", "u0", { bots: 0 });
    expect(codeOf(() => make("one more"))).toBe("none");

    const people = db.prepare("INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES (?, ?, '', 'member', 'active', 0, 0)");
    const join = db.prepare("INSERT INTO org_unit_people (unit_id, person_id, role, created_at) VALUES ('u1', ?, 'member', 0)");
    withTransaction(db, () => { for (let i = 0; i < ORG_LIMITS.people; i++) { people.run(`p${i}`, `p${i}@example.test`); join.run(`p${i}`); } });
    const extra = person("extra@example.test");
    expect(codeOf(() => org.setPerson("cli", "u1", extra, "member"))).toBe("people");
    expect(codeOf(() => org.setPerson("cli", "u1", "p0", "responsible"))).toBe("none");
  });

  it("archives only an empty group, which then takes nothing", () => {
    const a = make("A"), b = make("B", a);
    expect(codeOf(() => org.archiveUnit("cli", a, { bots: 0 }))).toBe("not-empty");
    expect(codeOf(() => org.archiveUnit("cli", b, { bots: 1 }))).toBe("not-empty");
    const ana = person("ana@example.test");
    org.setPerson("cli", b, ana, "member");
    org.setCoordinator("cli", b, "bot-1", { botUnitId: b });
    org.archiveUnit("cli", b, { bots: 0 });
    expect(org.read().units.get(b)!.archived).toBe(true);
    expect(org.read().people.get(b)!.get(ana)).toBe("member");
    expect(org.read().coordinators.has(b)).toBe(false);
    for (const refused of [
      () => org.changeUnit("cli", b, { name: "Z" }),
      () => org.setPerson("cli", b, ana, "responsible"),
      () => org.removePerson("cli", b, ana),
      () => make("C", b),
      () => org.changeUnit("cli", a, { parentId: b }),
      () => org.archiveUnit("cli", b, { bots: 0 }),
      () => org.archiveUnit("cli", "nothing", { bots: 0 }),
    ]) expect(codeOf(refused)).toBe("missing");
  });
});

describe("people", () => {
  it("holds one role per person in a group, and many groups per person", () => {
    const a = make("A"), b = make("B"), ana = person("ana@example.test");
    org.setPerson("cli", a, ana, "member");
    org.setPerson("cli", a, ana, "responsible");
    org.setPerson("cli", b, ana, "member");
    expect([...org.read().people.get(a)!]).toEqual([[ana, "responsible"]]);
    expect(org.read().people.get(b)!.get(ana)).toBe("member");
    org.removePerson("cli", a, ana);
    expect(org.read().people.get(a)?.has(ana) ?? false).toBe(false);
  });

  it("takes only an active person in, and keeps one who is disabled later on the list", () => {
    const a = make("A"), ana = person("ana@example.test"), bob = person("bob@example.test");
    org.setPerson("cli", a, ana, "responsible");
    disable(ana);
    disable(bob);
    expect(codeOf(() => org.setPerson("cli", a, bob, "member"))).toBe("person");
    expect(codeOf(() => org.setPerson("cli", a, "nobody", "member"))).toBe("person");
    expect(org.read().people.get(a)!.get(ana)).toBe("responsible");
  });

  it("lets org.manage demote a disabled responsible, but never make a disabled member responsible", () => {
    const a = make("A"), ana = person("ana@example.test"), bob = person("bob@example.test");
    org.setPerson("cli", a, ana, "responsible");
    org.setPerson("cli", a, bob, "member");
    disable(ana);
    disable(bob);
    expect(codeOf(() => org.setPerson("cli", a, bob, "responsible"))).toBe("person");
    expect(codeOf(() => org.setPerson("cli", a, ana, "member"))).toBe("none");
    expect(org.read().people.get(a)!.get(ana)).toBe("member");
  });

  it("accepts a group of bots only, with one responsible person and no members (Q769)", () => {
    const a = make("Robots"), rita = person("rita@example.test");
    org.setPerson("cli", a, rita, "responsible");
    org.setCoordinator("cli", a, "bot-1", { botUnitId: a });
    expect([...org.read().people.get(a)!]).toEqual([[rita, "responsible"]]);
  });
});

describe("coordinator", () => {
  it("is one bot of the group, and leaves the group it coordinated before", () => {
    const a = make("A"), b = make("B");
    expect(codeOf(() => org.setCoordinator("cli", a, "bot-1", { botUnitId: b }))).toBe("outside");
    expect(codeOf(() => org.setCoordinator("cli", a, "bot-1", { botUnitId: null }))).toBe("outside");
    org.setCoordinator("cli", a, "bot-1", { botUnitId: a });
    org.setCoordinator("cli", b, "bot-1", { botUnitId: b });
    expect([...org.read().coordinators]).toEqual([[b, "bot-1"]]);
    org.setCoordinator("cli", b, null);
    expect(org.read().coordinators.size).toBe(0);
  });
});

describe("who may write", () => {
  it("keeps the tree and the responsible to org.manage", () => {
    const a = make("A"), manager = person("m@example.test", profileWith("Bots", ["bots.manage"]));
    const boss = person("boss@example.test", profileWith("Org", ["org.manage"])), ana = person("ana@example.test");
    for (const actor of [manager, ana]) {
      expect(codeOf(() => org.createUnit(actor, { name: "B" }))).toBe("denied");
      expect(codeOf(() => org.changeUnit(actor, a, { name: "B" }))).toBe("denied");
      expect(codeOf(() => org.archiveUnit(actor, a, { bots: 0 }))).toBe("denied");
      expect(codeOf(() => org.setPerson(actor, a, ana, "responsible"))).toBe("denied");
    }
    expect(codeOf(() => org.createUnit(boss, { name: "B" }))).toBe("none");
    expect(codeOf(() => org.setPerson(boss, a, ana, "responsible"))).toBe("none");
  });

  it("lets who manages the group move members and the coordinator, never a responsible", () => {
    const a = make("A"), below = make("A1", a), other = make("B");
    const gina = person("gina@example.test"), hugo = person("hugo@example.test"), ana = person("ana@example.test");
    org.setPerson("cli", a, gina, "responsible");
    org.setPerson("cli", below, hugo, "responsible");
    expect(codeOf(() => org.setPerson(gina, below, ana, "member"))).toBe("none");
    expect(codeOf(() => org.setCoordinator(gina, below, "bot-1", { botUnitId: below }))).toBe("none");
    expect(codeOf(() => org.setPerson(gina, other, ana, "member"))).toBe("denied");
    expect(codeOf(() => org.setCoordinator(gina, other, "bot-2", { botUnitId: other }))).toBe("denied");
    expect(codeOf(() => org.setPerson(gina, below, hugo, "member"))).toBe("denied");
    expect(codeOf(() => org.removePerson(gina, below, hugo))).toBe("denied");
    expect(codeOf(() => org.removePerson(gina, below, ana))).toBe("none");
    disable(gina);
    expect(codeOf(() => org.setPerson(gina, a, ana, "member"))).toBe("denied");
  });
});

describe("version, snapshot and audit", () => {
  it("adds one to the version for each write, and nothing for a refusal or a write that changes nothing", () => {
    expect(version()).toBe(0);
    const a = make("A"), ana = person("ana@example.test");
    expect(version()).toBe(1);
    org.setPerson("cli", a, ana, "member");
    org.setPerson("cli", a, ana, "member");
    org.changeUnit("cli", a, { name: "A" });
    org.setCoordinator("cli", a, null);
    expect(version()).toBe(2);
    codeOf(() => make("A"));
    expect(version()).toBe(2);
  });

  it("answers from the last write, through another reader of the same file too", () => {
    const other = createOrg(db);
    expect(other.read().units.size).toBe(0);
    make("A");
    expect(other.read().units.size).toBe(1);
  });

  it("forgets what a rolled back transaction showed", () => {
    make("A");
    expect(() => withTransaction(db, () => {
      make("B");
      expect(org.read().units.size).toBe(2);
      throw new Error("undo");
    })).toThrow("undo");
    expect(org.read().units.size).toBe(1);
    make("C");
    expect([...org.read().units.values()].map((unit) => unit.name).sort()).toEqual(["A", "C"]);
  });

  it("writes one audit line per change, with the group's name", () => {
    const a = make("A"), ana = person("ana@example.test");
    org.setPerson("cli", a, ana, "member");
    org.changeUnit("cli", a, { name: "B", defaultLevel: "view" });
    org.setCoordinator("cli", a, "bot-1", { botUnitId: a });
    org.removePerson("cli", a, ana);
    org.archiveUnit("cli", a, { bots: 0 });
    const lines = readAudit(db, {}).events.filter((line) => line.event.startsWith("org.")).reverse();
    expect(lines.map((line) => [line.event, line.target, line.details])).toEqual([
      ["org.unit-created", a, { name: "A" }],
      ["org.person-set", ana, { name: "A", unit: a, role: "member" }],
      ["org.unit-changed", a, { name: "B", previousName: "A", level: "view" }],
      ["org.coordinator-changed", a, { name: "B", bot: "bot-1" }],
      ["org.person-removed", ana, { name: "B", unit: a }],
      ["org.unit-archived", a, { name: "B" }],
    ]);
    expect(verifyAudit(db).ok).toBe(true);
  });
});

describe("a bot that changes group", () => {
  it("stops coordinating the group it leaves, moves the version and is audited", () => {
    const a = make("A"), b = make("B");
    org.setCoordinator("cli", a, "bot-1", { botUnitId: a });
    const before = version();
    org.moveBot("cli", { id: "bot-1", name: "Caixa" }, b);
    expect([org.read().coordinators.size, version() > before]).toEqual([0, true]);
    expect(readAudit(db, {}).events.map((line) => [line.event, line.details.bot])).toContainEqual(["org.bot-moved", "Caixa"]);
    expect(verifyAudit(db)).toMatchObject({ ok: true });
  });
});

it("reads in a transaction what it wrote by then, and nothing of one that was taken back", () => {
  const identity = temporaryIdentity();
  try {
    const org = createOrg(identity.db), boss = activePerson(identity.db, "admin@x.test", "admin").id, names = () => [...org.read().units.values()].map((unit) => unit.name);
    const attempt = (name: string) => expect(() => org.transaction(() => {
      expect(names()).toEqual([]);
      org.createUnit(boss, { name });
      expect(names()).toEqual([name]);
      identity.db.prepare("UPDATE org_units SET name = 'raw'").run();
      expect(names(), "a write that moves no version").toEqual(["raw"]);
      throw new Error("back");
    })).toThrow("back");
    attempt("A"); attempt("B");
    expect(names()).toEqual([]);
  } finally { identity.close(); }
});

describe("one reading of many questions (2026-12-27-85)", () => {
  /** How many times `work` asks the database the structure's version. */
  const asked = (work: () => void) => {
    const spy = vi.spyOn(db, "prepare");
    try { work(); return spy.mock.calls.filter(([sql]) => String(sql).includes("org_version")).length; } finally { spy.mockRestore(); }
  };
  /** A change by another process: only the database knows of it. */
  const elsewhere = (id: string, name: string) => {
    db.prepare("UPDATE org_units SET name = ? WHERE id = ?").run(name, id);
    db.prepare("UPDATE org_version SET version = version + 1 WHERE id = 1").run();
  };

  it("asks the version once, also of a reading inside another", () => {
    make("A");
    expect(asked(() => org.reading(() => { org.read(); org.reading(() => org.read()); org.read(); }))).toBe(1);
  });

  it("holds nothing after it ends: the next reader sees what changed, also after one that failed or that waits", async () => {
    const a = make("A"), name = () => org.read().units.get(a)!.name;
    expect(org.reading(name)).toBe("A");
    elsewhere(a, "B");
    expect(org.reading(name)).toBe("B");
    expect(() => org.reading(() => { throw new Error("no"); })).toThrow("no");
    elsewhere(a, "C");
    expect(name()).toBe("C");
    let wake = () => {};
    const waiting = org.reading(async () => { await new Promise<void>((done) => { wake = done; }); });
    elsewhere(a, "D");
    expect(name()).toBe("D");
    wake();
    await waiting;
  });

  it("shows a write made inside it, after the write", () => {
    const a = make("A");
    org.reading(() => {
      org.changeUnit("cli", a, { name: "B" });
      expect(org.read().units.get(a)!.name).toBe("B");
    });
  });
});
