// What a group still lacks to work well (2026-12-27-88, P8). It warns and stops nothing: a group is activated with all of
// it missing. The caller counts only the bots the person sees, and asks only for who manages the group.

export interface GroupFacts {
  /** A bot of the group itself, not of one below it. */
  bots: boolean;
  coordinator: boolean;
  /** A way to a person (server/identity/unit-work.ts); undefined while the server has none to give. */
  resource: boolean | undefined;
  /** A bot of the group, seen by who is told, has a connection it asked for and was not given. */
  unconnected: boolean;
}

export type MissingCode = "no-bots" | "no-coordinator" | "no-resource" | "no-connection";

/** `starting`: the group is being put together, or is about to work. One that already works is told only of a way to a
 * person, and only when it has bots to need it. */
export function missingOf({ bots, coordinator, resource, unconnected }: GroupFacts, starting: boolean): MissingCode[] {
  const missing: MissingCode[] = [];
  if (starting && !bots) missing.push("no-bots");
  if (starting && bots && !coordinator) missing.push("no-coordinator");
  if (resource === false && (starting || bots)) missing.push("no-resource");
  if (starting && unconnected) missing.push("no-connection");
  return missing;
}
