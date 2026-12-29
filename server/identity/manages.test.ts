import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { personKeyOf } from "../person-key.ts";
import { createManages } from "./manages.ts";
import { createOrg } from "./org.ts";
import { createProfile } from "./profiles.ts";
import { activePerson, temporaryIdentity } from "./test-fixtures.ts";

let identity: ReturnType<typeof temporaryIdentity>;
let db: DatabaseSync;
let org: ReturnType<typeof createOrg>;
let manages: ReturnType<typeof createManages>;
beforeEach(() => {
  identity = temporaryIdentity();
  db = identity.db;
  org = createOrg(db);
  manages = createManages(db, org.read);
});
afterEach(() => identity.close());

const make = (name: string, parentId?: string) => org.createUnit("cli", { name, parentId }).id;
const person = (email: string, profile = "member") => activePerson(db, email, profile).id;
const profileWith = (name: string, permissions: Parameters<typeof createProfile>[2]["permissions"]) =>
  createProfile(db, "cli", { name, requiresCode: true, permissions }).id;
const disable = (id: string) => db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(id);
const unit = (id: string, personId: string) => manages.managesUnit(personKeyOf(personId), id);
const bot = (personId: string, unitId: string | null, personal = false) => manages.managesBot(personKeyOf(personId), { unitId, personal });

/** How many rows of people an answer takes from the database. */
function peopleRead(ask: (counted: ReturnType<typeof createManages>) => void): number {
  let read = 0;
  const counting = { prepare: (sql: string) => {
    const statement = db.prepare(sql), count = <T>(rows: T): T => { if (/ FROM people\b/.test(sql)) read += Array.isArray(rows) ? rows.length : rows ? 1 : 0; return rows; };
    return { all: (...values: never[]) => count(statement.all(...values)), get: (...values: never[]) => count(statement.get(...values)) };
  } } as unknown as DatabaseSync;
  const counted = createManages(counting, org.read);
  ask(counted);
  read = 0;
  ask(counted);
  return read;
}

describe("who manages", () => {
  it("does not read everyone to answer for one", () => {
    const a = make("A"), ana = person("ana@example.test"), ask = (one: typeof manages) => { expect(one.managesUnit(personKeyOf(ana), a)).toBe(true); };
    org.setPerson("cli", a, ana, "responsible");
    const few = peopleRead(ask);
    for (let at = 0; at < 20; at++) person(`other${at}@example.test`);
    expect(peopleRead(ask)).toBe(few);
  });

  it("tells a group's responsibility apart from the permission over every bot", () => {
    const a = make("A"), ana = person("ana@example.test"), boss = person("boss@example.test", "admin");
    org.setPerson("cli", a, ana, "responsible");
    expect(manages.respondsFor(personKeyOf(ana), a)).toBe(true);
    expect(manages.respondsFor(personKeyOf(boss), a)).toBe(false);
    expect(bot(boss, a)).toBe(true);
  });

  it("is the responsible of the group or of one above, never of a sibling, and not a member", () => {
    const top = make("Top"), mid = make("Mid", top), leaf = make("Leaf", mid), side = make("Side", top);
    const up = person("up@example.test"), here = person("here@example.test"), sib = person("sib@example.test"), member = person("member@example.test");
    org.setPerson("cli", top, up, "responsible");
    org.setPerson("cli", mid, here, "responsible");
    org.setPerson("cli", side, sib, "responsible");
    org.setPerson("cli", mid, member, "member");
    for (const who of [up, here]) {
      expect(unit(leaf, who)).toBe(true);
      expect(bot(who, leaf)).toBe(true);
    }
    expect(unit(top, here)).toBe(false);
    expect(unit(mid, sib)).toBe(false);
    expect(bot(sib, mid)).toBe(false);
    expect(unit(mid, member)).toBe(false);
    expect(bot(up, null)).toBe(false);
  });

  it("is never a disabled responsible, who stays listed, nor the responsible of an archived group", () => {
    const a = make("A"), ana = person("ana@example.test");
    org.setPerson("cli", a, ana, "responsible");
    expect(unit(a, ana)).toBe(true);
    org.archiveUnit("cli", a, { bots: 0 });
    expect(unit(a, ana)).toBe(false);
    expect(bot(ana, a)).toBe(false);
    const b = make("B");
    org.setPerson("cli", b, ana, "responsible");
    disable(ana);
    expect(unit(b, ana)).toBe(false);
    expect(bot(ana, b)).toBe(false);
    expect(org.read().people.get(b)!.get(ana)).toBe("responsible");
  });

  it("never lets a responsible manage a person's own DmzBot, which bots.manage does", () => {
    const a = make("A"), ana = person("ana@example.test"), admin = person("admin@example.test", "admin");
    org.setPerson("cli", a, ana, "responsible");
    expect(bot(ana, a, true)).toBe(false);
    expect(bot(admin, a, true)).toBe(true);
  });

  it("is everyone's with bots.manage, in a group or out of it", () => {
    const a = make("A"), admin = person("m@example.test", profileWith("Bots", ["bots.manage"]));
    expect(unit(a, admin)).toBe(true);
    expect(bot(admin, a)).toBe(true);
    expect(bot(admin, null)).toBe(true);
  });

  it("gives org.manage the people of a group with no active responsible, not its bots (Q772)", () => {
    const top = make("Top"), a = make("A", top);
    const boss = person("boss@example.test", profileWith("Org", ["org.manage"])), ana = person("ana@example.test");
    expect(unit(a, boss)).toBe(true);
    expect(bot(boss, a)).toBe(false);
    org.setPerson("cli", top, ana, "responsible");
    expect(unit(a, boss)).toBe(false);
    disable(ana);
    expect(unit(a, boss)).toBe(true);
    expect(unit(top, boss)).toBe(true);
    expect(bot(boss, a)).toBe(false);
  });

  it("is nobody for an unknown person or group", () => {
    const a = make("A"), admin = person("admin@example.test", "admin");
    expect(manages.managesUnit("p_unknown", a)).toBe(false);
    expect(manages.managesBot("p_unknown", { unitId: a, personal: false })).toBe(false);
    expect(unit("nothing", admin)).toBe(false);
  });
});
