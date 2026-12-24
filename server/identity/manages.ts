// The one answer to "does this person manage this group, or this bot?" (ADR 0014, items 2.5 and 2.6). The person's state
// and profile are read at each call; only the structure comes from the snapshot.
import type { DatabaseSync } from "node:sqlite";

import { personKeyOf } from "../person-key.ts";
import { authorityOf, holds, type Authority } from "./delegation.ts";
import type { OrgSnapshot } from "./org.ts";
import { getPerson } from "./people.ts";

const isActive = (db: DatabaseSync, personId: string): boolean => getPerson(db, personId)?.state === "active";

/** The group and the ones above it. */
function lineOf(snapshot: OrgSnapshot, unitId: string): string[] {
  const line: string[] = [];
  for (let id: string | null = unitId; id !== null; id = snapshot.units.get(id)!.parentId) line.push(id);
  return line;
}

const respondsFor = (snapshot: OrgSnapshot, personId: string, unitId: string): boolean =>
  lineOf(snapshot, unitId).some((id) => snapshot.people.get(id)?.get(personId) === "responsible");

/** Whether `by` manages the group: its people, coordinator and what it hands down. A group with no active responsible,
 * in it or above, falls to `org.manage` (Q772), which still gives no bot. */
export function managesUnitAs(db: DatabaseSync, snapshot: OrgSnapshot, by: Authority, unitId: string): boolean {
  const unit = snapshot.units.get(unitId);
  if (!unit || unit.archived) return false;
  if (holds(by, "bots.manage")) return true;
  if (!isActive(db, by.id)) return false;
  if (respondsFor(snapshot, by.id, unitId)) return true;
  return holds(by, "org.manage") && !lineOf(snapshot, unitId).some((id) =>
    [...(snapshot.people.get(id) ?? [])].some(([person, role]) => role === "responsible" && isActive(db, person)));
}

/** The same questions for the other contexts, which hold a person's key. */
export function createManages(db: DatabaseSync, read: () => OrgSnapshot) {
  const idOf = (key: string): string | null => {
    const row = db.prepare("SELECT id FROM people").all().find((person) => personKeyOf(String(person.id)) === key);
    return row ? String(row.id) : null;
  };
  return {
    /** The group's responsibility alone, an active person's: no permission over bots counts here. */
    respondsFor(key: string, unitId: string): boolean {
      const id = idOf(key);
      if (id === null || !isActive(db, id)) return false;
      const snapshot = read();
      const unit = snapshot.units.get(unitId);
      return Boolean(unit && !unit.archived) && respondsFor(snapshot, id, unitId);
    },
    managesUnit(key: string, unitId: string): boolean {
      const id = idOf(key);
      return id !== null && managesUnitAs(db, read(), authorityOf(db, id), unitId);
    },
    /** `personal` is a person's own DmzBot, which no responsible manages. */
    managesBot(key: string, bot: { unitId?: string | null; personal: boolean }): boolean {
      const id = idOf(key);
      if (id === null) return false;
      if (holds(authorityOf(db, id), "bots.manage")) return true;
      return !bot.personal && Boolean(bot.unitId) && this.respondsFor(key, bot.unitId!);
    },
  };
}
