// GET /api/seats: how many people can sign in to this server. A number and nothing about who: the DmzBot connector on
// a connected server reads it from the server's own loopback and reports it, so a plan's seats can be counted.
import type { SignInLists } from "../admin-activity.ts";
import type { PublicSession } from "../identity/session-record.ts";
import { PASS, type RouteHandler } from "./table.ts";

export type SeatSession = Pick<PublicSession, "email" | "token">;

/**
 * People, not devices: each address on the sign-in list, and each address that holds a session (someone let in by an
 * `@domain` entry counts once they have signed in). A session without an address is no one's seat. API tokens are not people.
 */
export function seatCount(list: SignInLists, sessions: readonly SeatSession[]): number {
  const people = new Set<string>();
  for (const entry of [...list.admins, ...list.members]) if (!entry.startsWith("@")) people.add(entry.trim().toLowerCase());
  for (const session of sessions) if (!session.token && session.email) people.add(session.email.trim().toLowerCase());
  return people.size;
}

export interface SeatsRouteDeps {
  signInList(): SignInLists;
  sessions(): readonly SeatSession[];
}

export function createSeatsRoutes(deps: SeatsRouteDeps): RouteHandler {
  return async ({ res, path, method, json }) => {
    if (path !== "/api/seats" || method !== "GET") return PASS;
    return json(res, 200, { seats: seatCount(deps.signInList(), deps.sessions()) });
  };
}
