// Whom a reader finds on the map (2026-12-27-90, T10): the rule by which the routes that take the key of a person answer
// for that person, or as for someone who does not exist. It follows the reading of the Studio: who administers people is
// shown everyone; anyone else, the people of their own groups and of the groups they answer for, above included.
import { may, type RequestAuth } from "../request-auth.ts";
import type { OrgSnapshot } from "./org.ts";

export function seesPerson({ units, people }: Pick<OrgSnapshot, "units" | "people">, auth: RequestAuth, reader: string, person: string): boolean {
  if (may(auth, "people.manage") || reader === person) return true;
  const answers = (unit: string | null): boolean => unit !== null && (people.get(unit)?.get(reader) === "responsible" || answers(units.get(unit)?.parentId ?? null));
  return [...units].some(([id, { archived }]) => !archived && people.get(id)?.has(person) === true && (people.get(id)!.has(reader) || answers(id)));
}
