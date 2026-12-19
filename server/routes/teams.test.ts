import { expect, it } from "vitest";
import { ownerTestSession } from "../testing/session.ts";

import { personKeyOf } from "../person-key.ts";
import { callRoute } from "./call-route.ts";
import { createTeamRoutes, type TeamRouteDeps } from "./teams.ts";

const ANA = personKeyOf("ana");

/** The answer to an import that names who may see its bots; the file itself is no package, so nothing is ever made. */
async function imported(people: string[], serverPeople: TeamRouteDeps["serverPeople"]) {
  const routes = createTeamRoutes({ serverPeople, routines: () => null, orgLibrary: () => null } as unknown as TeamRouteDeps);
  const query = new URLSearchParams({ visibility: JSON.stringify({ people }) });
  const path = `/api/teams/import?${query}`;
  return String((await callRoute(routes, { method: "POST", path, body: {}, auth: ownerTestSession() })).body.error);
}

it("in server mode names who sees the imported bots by the key of someone active here, never by address", async () => {
  const here = { isActive: (key: string) => key === ANA };
  expect(await imported([ANA], here)).not.toMatch(/is not (?:an email|someone)/);
  expect(await imported(["ana@acme.test"], here)).toContain("is not someone with an active account here");
  expect(await imported([personKeyOf("gone")], here)).toContain("is not someone with an active account here");
});

it("in local mode names them by address", async () => {
  expect(await imported(["ana@acme.test"], null)).not.toMatch(/is not (?:an email|someone)/);
  expect(await imported([ANA], null)).toContain("is not an email address");
});
