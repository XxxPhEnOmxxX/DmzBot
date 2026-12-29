// The people no group shows (2026-12-27-90, S-Q15): in no group, in one whose people the reader is not sent, turned off or
// invited. Security invariant: it is the list of the People screen, so without its permission there is no node, no name
// and no count. What an invitation asked for is not read here: the group somebody is to join is told to nobody.
import type { PersonState } from "../../shared/identity/types.ts";
import { nodeId, STUDIO_ROOT, type StudioNode, type StudioPlace } from "../../shared/studio.ts";
import type { DirectoryPerson } from "../identity/people-directory.ts";
import { may } from "../request-auth.ts";
import { action, type StudioViewer } from "./structure.ts";

export const OTHER_PEOPLE = nodeId("people", "others");

export interface PeopleDeps { everyone(): readonly (DirectoryPerson & { state: PersonState })[] }

/** What a node says of an account that is not active. */
export const PERSON_STATE: Partial<Record<PersonState, string>> = { invited: "invited", disabled: "inactive" };

/** `places`: the ones the rest of the tree gives. */
export function readPeople({ auth }: Pick<StudioViewer, "auth">, deps: PeopleDeps, places: readonly StudioPlace[]): { nodes: StudioNode[]; places: StudioPlace[] } {
  if (!may(auth, "people.manage")) return { nodes: [], places: [] };
  const placed = new Set(places.map((place) => place.node));
  const others = deps.everyone().flatMap(({ key, name, email, state }): StudioNode[] => {
    const id = nodeId("person", key), said = PERSON_STATE[state];
    return placed.has(id) ? [] : [{ id, kind: "person", name: state === "invited" ? email : name, ...(said ? { state: said } : {}), can: [] }];
  });
  if (!others.length) return { nodes: [], places: [] };
  return {
    // The screen has its own words for it; the name is for one that does not know the kind.
    nodes: [{ id: OTHER_PEOPLE, kind: "people", name: "Other people", can: [action("new_person", true, "people.manage")] }, ...others],
    places: [{ node: OTHER_PEOPLE, parent: STUDIO_ROOT }, ...others.map(({ id }) => ({ node: id, parent: OTHER_PEOPLE }))],
  };
}
