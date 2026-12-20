// GET /api/seats: how many people can sign in to this server. A number and nothing about who: the DmzBot connector on
// a connected server reads it from the server's own loopback and reports it, so a plan's seats can be counted.
import type { SignInLists } from "../admin-activity.ts";
import { PASS, type RouteHandler } from "./table.ts";

/**
 * People: each address on the sign-in list, once. An `@domain` entry is no one's seat.
 */
export function seatCount(list: SignInLists): number {
  const people = new Set<string>();
  for (const entry of [...list.admins, ...list.members]) if (!entry.startsWith("@")) people.add(entry.trim().toLowerCase());
  return people.size;
}

export interface SeatsRouteDeps {
  signInList(): SignInLists;
}

export function createSeatsRoutes(deps: SeatsRouteDeps): RouteHandler {
  return async ({ res, path, method, json }) => {
    if (path !== "/api/seats" || method !== "GET") return PASS;
    return json(res, 200, { seats: seatCount(deps.signInList()) });
  };
}
