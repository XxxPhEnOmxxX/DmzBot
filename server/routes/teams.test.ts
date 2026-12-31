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

/** The shelf's add, on a library that only says what it was asked. */
function shelf(mayGroup: boolean, agents: object[] = []) {
  const team = { name: "Sales desk", brief: "Sell what was asked for.", leader: "lead" };
  const asked: unknown[] = [], took: unknown[] = [], connecting: unknown[] = [], whoever = {};
  const bots = [{ id: "b-scout", installedPackage: { agentKey: "scout" } }, { id: "b-lead", installedPackage: { agentKey: "lead" } }];
  const routes = createTeamRoutes({
    store: { bot: () => undefined, group: () => undefined },
    routines: () => null,
    orgLibrary: () => ({
      preview: () => ({ ok: true, status: 200, value: { package: {}, document: { package: { team, agents } } } }),
      add: (_id: string, deps: { connect?: unknown }, agreed: unknown) => {
        asked.push(agreed);
        connecting.push(deps.connect);
        return { ok: true, status: 201, value: { alreadyAdded: false, result: { name: "Sales desk", section: "", bots, groups: [], routines: [], brief: false } } };
      },
    }),
    personOf: () => ANA,
    restoring: () => whoever,
    templateGroup: () => (mayGroup ? (name: string) => ({ name, take: (ids: readonly string[], agreed: unknown) => void took.push({ name, ids, agreed }) }) : null),
    packageImportDeps: () => ({}), defaultSelection: async () => ({}), publicBot: (bot: unknown) => bot, publicGroupState: (group: unknown) => group, broadcast: () => {}, authorName: () => undefined,
  } as unknown as TeamRouteDeps);
  const packageId = "0f0e0d0c-0b0a-4900-8807-060504030201";
  const add = (body: object) => callRoute(routes, { method: "POST", path: "/api/org-library/add", body: { packageId, ...body }, auth: ownerTestSession() });
  const look = () => callRoute(routes, { method: "GET", path: `/api/org-library/packages/${packageId}`, auth: ownerTestSession() });
  return { add, look, asked, took, team, connecting, whoever };
}

it("adds a team from the shelf to a new group with only what was confirmed, and never to a department", async () => {
  const { add, look, asked, took, team } = shelf(true);
  expect((await look()).body.creates).toBe(true);
  expect((await add({ brief: "Something else.", leader: "lead" })).status).toBe(409);
  expect((await add({ leader: "scout" })).status).toBe(409);
  expect((await add({ brief: 4 })).status).toBe(400);
  expect(asked).toEqual([]);
  const plain = await add({});
  expect(plain.body).toMatchObject({ group: "Sales desk", brief: false, briefLeftOut: true });
  const agreed = await add({ brief: team.brief, leader: team.leader });
  expect(agreed.body).toMatchObject({ group: "Sales desk", brief: true });
  expect(asked, "the shelf is told nothing about groups: the group is made after").toEqual([undefined, undefined]);
  expect(took).toEqual([
    { name: "Sales desk", ids: ["b-scout", "b-lead"], agreed: {} },
    { name: "Sales desk", ids: ["b-scout", "b-lead"], agreed: { context: team.brief, coordinator: "b-lead" } },
  ]);
});

it("brings a team from the shelf in loose for who may not manage groups, and takes no confirmation from them", async () => {
  const { add, look, asked, took, team } = shelf(false);
  expect((await look()).body.creates).toBe(false);
  expect((await add({ brief: team.brief })).status).toBe(403);
  expect(asked).toEqual([]);
  expect((await add({})).body).toMatchObject({ loose: true, brief: false, briefLeftOut: true });
  expect(took).toEqual([]);
});

it("takes the yes to what the shelf's package asks to have connected only for the list that was shown, and passes it on", async () => {
  const { add, look, asked, connecting, whoever } = shelf(false, [{ key: "lead", name: "Lead", needs: ["web"] }]);
  expect((await look()).body.needs).toEqual([{ agent: "lead", name: "Lead", needs: ["web"] }]);
  expect((await add({ needs: { lead: ["web", "browser"] } })).status).toBe(409);
  expect((await add({ needs: "all" })).status).toBe(400);
  expect(asked).toEqual([]);
  expect((await add({})).status).toBe(201);
  expect((await add({ needs: { lead: ["web"] } })).status).toBe(201);
  // Without a yes nothing is agreed; with one, the list itself goes on, to be asked again of the release imported.
  expect(asked).toEqual([undefined, { lead: ["web"] }]);
  expect(connecting).toEqual([whoever, whoever]);
  expect(connecting[0]).toBe(whoever);
});
