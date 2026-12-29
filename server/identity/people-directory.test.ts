import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { nameFromEmail } from "../../shared/bot-owner.ts";
import { personKeyOf } from "../person-key.ts";
import { enterRequest, narrowRequest } from "../request-context.ts";
import { createPeopleDirectory } from "./people-directory.ts";
import { createPerson, type Person } from "./people.ts";
import { createProfile } from "./profiles.ts";
import { temporaryIdentity } from "./test-fixtures.ts";

let db: DatabaseSync;
let close: () => void;
let owner: Person, ana: Person, carla: Person, diego: Person;

const add = (email: string, profileId: string, name = "", state: Person["state"] = "active") => createPerson(db, { email, profileId, name, state }, "cli");

beforeEach(() => {
  ({ db, close } = temporaryIdentity());
  owner = add("owner@acme.test", "owner", "Olga");
  ana = add("ana@acme.test", "member", "Ana Souza");
  carla = add("carla@acme.test", "admin");
  diego = add("diego@acme.test", "member", "Diego");
});
afterEach(() => close());

const disable = (person: Person) => db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(person.id);
const entry = (person: Person, name: string) => ({ key: personKeyOf(person.id), id: person.id, name, email: person.email });

describe("the people of this server, for the other contexts", () => {
  it("lists only active people, by the key their sessions have", () => {
    add("invited@acme.test", "member", "Iris", "invited");
    disable(diego);
    expect(createPeopleDirectory(db).active()).toEqual([entry(ana, "Ana Souza"), entry(carla, nameFromEmail("carla@acme.test")), entry(owner, "Olga")]);
  });

  it("finds a person by key whatever their state, and says which it is", () => {
    const directory = createPeopleDirectory(db);
    const key = personKeyOf(ana.id);
    expect(directory.byKey(key)).toEqual({ ...entry(ana, "Ana Souza"), state: "active" });
    db.prepare("UPDATE people SET email = 'ana.souza@acme.test' WHERE id = ?").run(ana.id);
    expect(directory.byKey(key)?.email, "a new address keeps the key").toBe("ana.souza@acme.test");
    expect(directory.byKey(personKeyOf("nobody"))).toBeNull();
    expect(directory.nameOf(personKeyOf("nobody"))).toBeNull();
    expect(directory.isActive(personKeyOf("nobody"))).toBe(false);
  });

  it("reads one person to answer for one, however many there are, and as they are now", () => {
    let read = 0;
    const counting = { prepare: (sql: string) => {
      const statement = db.prepare(sql), count = <T>(rows: T): T => { read += Array.isArray(rows) ? rows.length : rows ? 1 : 0; return rows; };
      return { all: (...with_: never[]) => count(statement.all(...with_)), get: (...with_: never[]) => count(statement.get(...with_)) };
    } } as unknown as DatabaseSync;
    const directory = createPeopleDirectory(counting), key = personKeyOf(ana.id);
    directory.byKey(key);
    const asked = (ask: () => unknown) => { read = 0; const answer = ask(); return [answer, read]; };
    expect(asked(() => directory.isActive(key))).toEqual([true, 1]);
    expect(asked(() => directory.byId(ana.id))).toEqual([{ ...entry(ana, "Ana Souza"), state: "active" }, 1]);
    expect(asked(() => directory.byId("nobody"))).toEqual([null, 0]);
    expect(asked(() => directory.nameOf(key))).toEqual(["Ana Souza", 1]);
    expect(asked(() => directory.chosenNameOf(key))).toEqual(["Ana Souza", 1]);
    expect(asked(() => directory.languageOf(key))).toEqual(["", 1]);
    expect(asked(() => directory.keyOfEmail(" ANA@acme.test "))).toEqual([key, 1]);
    disable(ana);
    expect(asked(() => directory.isActive(key))).toEqual([false, 1]);
    const late = add("late@acme.test", "member", "Lara");
    expect(directory.nameOf(personKeyOf(late.id)), "someone who came later").toBe("Lara");
    db.prepare("DELETE FROM people WHERE id = ?").run(late.id);
    expect(directory.byKey(personKeyOf(late.id)), "someone deleted").toBeNull();
  });

  it("finds the key of an address, whatever its person's state, and none for an address nobody here has", () => {
    const directory = createPeopleDirectory(db);
    disable(diego);
    expect(directory.keyOfEmail(" Diego@Acme.test ")).toBe(personKeyOf(diego.id));
    expect(directory.keyOfEmail("nobody@acme.test")).toBeNull();
  });

  it("still names a disabled person, who is no longer active", () => {
    const directory = createPeopleDirectory(db);
    const key = personKeyOf(ana.id);
    expect(directory.isActive(key)).toBe(true);
    disable(ana);
    // The same directory: nothing is kept from the earlier calls.
    expect(directory.isActive(key)).toBe(false);
    expect(directory.byKey(key)?.state).toBe("disabled");
    expect(directory.nameOf(key)).toBe("Ana Souza");
  });

  it("reads an active person's effective permissions as they are now, and none for anyone else", () => {
    const directory = createPeopleDirectory(db);
    const publishers = createProfile(db, "cli", { name: "Publishers", permissions: ["publish.create", "webhooks.create"], requiresCode: false });
    const bia = add("bia@acme.test", publishers.id), key = personKeyOf(bia.id);
    expect([...directory.permissionsOf(key)!].sort(), "the profile's own, with no discount").toEqual(["mandate.own", "publish.create", "webhooks.create"]);
    expect(directory.permissionsOf(personKeyOf(owner.id))?.has("server.manage")).toBe(true);
    db.prepare("DELETE FROM profile_permissions WHERE profile_id = ?").run(publishers.id);
    expect(directory.permissionsOf(key)?.size).toBe(0);
    db.prepare("UPDATE people SET profile_id = NULL WHERE id = ?").run(bia.id);
    expect(directory.permissionsOf(key)).toBeNull();
    disable(ana);
    expect(directory.permissionsOf(personKeyOf(ana.id))).toBeNull();
    expect(directory.permissionsOf(personKeyOf(add("iris@acme.test", "member", "", "invited").id))).toBeNull();
    expect(directory.permissionsOf(personKeyOf("nobody"))).toBeNull();
  });

  it("says who manages bots: the active people whose profile has bots.manage, the owner included", () => {
    const manager = createProfile(db, "cli", { name: "Bot keepers", permissions: ["bots.manage"], requiresCode: false });
    const other = createProfile(db, "cli", { name: "Auditors", permissions: ["audit.view"], requiresCode: false });
    const bia = add("bia@acme.test", manager.id);
    add("edu@acme.test", other.id);
    add("gone@acme.test", manager.id, "", "disabled");
    const directory = createPeopleDirectory(db);
    expect(directory.managersOfBots().sort()).toEqual([bia, carla, owner].map((person) => personKeyOf(person.id)).sort());
    disable(carla);
    expect(directory.managersOfBots()).not.toContain(personKeyOf(carla.id));
  });

  it("answers for one person whether they manage bots now: active, and bots.manage in the profile as it is", () => {
    const manager = createProfile(db, "cli", { name: "Bot keepers", permissions: ["bots.manage"], requiresCode: false });
    const bia = add("bia@acme.test", manager.id);
    const directory = createPeopleDirectory(db);
    expect([bia, owner, carla, ana].map((person) => directory.canManageBots(personKeyOf(person.id)))).toEqual([true, true, true, false]);
    expect(directory.canManageBots(personKeyOf("nobody"))).toBe(false);
    db.prepare("DELETE FROM profile_permissions WHERE profile_id = ?").run(manager.id);
    expect(directory.canManageBots(personKeyOf(bia.id)), "after losing the permission").toBe(false);
    disable(owner);
    expect(directory.canManageBots(personKeyOf(owner.id)), "a disabled person has none").toBe(false);
  });
});

describe("a request of a turn asked for through a messenger", () => {
  it("has nothing of that person that asks for a code at sign-in, but the trust in their bot, and only while it lasts", async () => {
    const directory = createPeopleDirectory(db), key = personKeyOf(carla.id), other = personKeyOf(owner.id), all = directory.permissionsOf(key)!;
    expect(all.has("connectors.manage") && all.has("bots.trust")).toBe(true);
    let close = () => {};
    await Promise.resolve().then(async () => {
      enterRequest("POST", "/api/internal/x");
      narrowRequest(key, (ended) => { close = ended; });
      await Promise.resolve();
      const held = directory.permissionsOf(key)!;
      expect(["connectors.manage", "bots.manage", "org.manage", "people.manage"].filter((one) => held.has(one as "bots.manage"))).toEqual([]);
      expect(["bots.trust", "bots.create", "routines.create"].filter((one) => !held.has(one as "bots.trust"))).toEqual([]);
      expect(directory.canManageBots(key)).toBe(false);
      expect(directory.canManageBots(other), "someone else").toBe(true);
      close();
      expect(directory.canManageBots(key), "what goes on after the request").toBe(true);
    });
    expect(directory.permissionsOf(key)).toEqual(all);
  });

  it("is refused where there is no request to narrow", async () => {
    const { AsyncResource } = await import("node:async_hooks");
    const outside = new AsyncResource("outside");
    expect(() => outside.runInAsyncScope(() => narrowRequest(personKeyOf(carla.id), () => {}))).toThrow();
  });
});
