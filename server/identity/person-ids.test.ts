import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";

import { personKeyOf } from "../person-key.ts";
import { createPersonIds } from "./person-ids.ts";
import { activePerson, temporaryIdentity } from "./test-fixtures.ts";

let one: ReturnType<typeof temporaryIdentity>, other: ReturnType<typeof temporaryIdentity>;
beforeEach(() => { one = temporaryIdentity(); other = temporaryIdentity(); });
afterEach(() => { one.close(); other.close(); });

const remove = (db: DatabaseSync, id: string) => db.prepare("DELETE FROM people WHERE id = ?").run(id);
const insert = (db: DatabaseSync, id: string, email: string) =>
  db.prepare("INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES (?, ?, '', 'member', 'active', 1, 1)").run(id, email);

it("finds who has a key, also someone who came after it was first asked", () => {
  const ids = createPersonIds(one.db), ana = activePerson(one.db, "ana@example.test", "member").id;
  expect(ids.idOf(personKeyOf(ana))).toBe(ana);
  const late = activePerson(one.db, "late@example.test", "member").id;
  expect(ids.idOf(personKeyOf(late))).toBe(late);
  expect(ids.keyOf(late)).toBe(personKeyOf(late));
  expect(ids.idOf(personKeyOf("nobody"))).toBeNull();
});

it("has nobody for someone removed, and the same key for the same id made again", () => {
  const ids = createPersonIds(one.db), ana = "person-ana", key = personKeyOf(ana);
  insert(one.db, ana, "ana@example.test");
  expect(ids.idOf(key)).toBe(ana);
  remove(one.db, ana);
  expect(ids.idOf(key)).toBeNull();
  insert(one.db, ana, "ana.again@example.test");
  expect([ids.idOf(key), ids.keyOf(ana)]).toEqual([ana, personKeyOf(ana)]);
});

it("knows nothing of the people of another server", () => {
  const ids = createPersonIds(one.db), others = createPersonIds(other.db), ana = activePerson(one.db, "ana@example.test", "member").id;
  expect(ids.idOf(personKeyOf(ana))).toBe(ana);
  ids.keyOf(ana);
  expect(others.idOf(personKeyOf(ana))).toBeNull();
});
