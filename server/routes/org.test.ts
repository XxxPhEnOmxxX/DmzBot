import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { createManages } from "../identity/manages.ts";
import { createOrg } from "../identity/org.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { createAutomationLog } from "../host/automation-log.ts";
import { createUnitContexts } from "../unit-context.ts";
import { createUnitReach } from "../unit-reach.ts";
import { createUnitDefaults } from "../unit-defaults.ts";
import { createOrgHost } from "../host/org-host.ts";
import { ownerTestSession } from "../testing/session.ts";
import { createOrgRoutes } from "./org.ts";
import { PASS, type RouteContext } from "./pass.ts";
import type { RequestAuth } from "../request-auth.ts";

let identity: ReturnType<typeof temporaryIdentity>, dir: string;
beforeEach(() => { identity = temporaryIdentity(); dir = mkdtempSync(join(tmpdir(), "dmz-org-routes-")); });
afterEach(() => { identity.close(); rmSync(dir, { recursive: true, force: true }); });

function fixture() {
  const placed = new Map<string, string>();
  const org = createOrg(identity.db);
  const host = createOrgHost({ contexts: createUnitContexts(join(dir, "unit-contexts.json")), defaults: createUnitDefaults(join(dir, "unit-defaults.json")), org, manages: createManages(identity.db, org.read), people: createPeopleDirectory(identity.db), botsIn: () => 0, botUnit: (botId) => placed.get(botId), reach: createUnitReach(join(dir, "unit-reach.json")), log: createAutomationLog({ file: join(dir, "log.json") }), tell: () => {} });
  const changed: number[] = [];
  const handler = createOrgRoutes({ org: host, changed: () => changed.push(1) });
  const session = (id: string): RequestAuth => { const base = ownerTestSession(); return base.kind === "session" ? { ...base, session: { ...base.session, userId: id } } : base; };
  const ask = (auth: RequestAuth) => async (method: string, path: string, body?: unknown) => {
    let answer: { status: number; body: any } | undefined;
    const out = await handler({ req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://localhost${path}`), path, method, auth,
      json: ((_res: ServerResponse, status: number, said: unknown) => { answer = { status, body: said }; }) as RouteContext["json"], readBody: (async () => body) as RouteContext["readBody"] });
    return out === PASS ? PASS : answer!;
  };
  return { ask, session, changed, placed };
}
const person = (email: string, profile = "member") => activePerson(identity.db, email, profile).id;

it("lets the structure's holder build the tree and name a responsible, who adds a member in the branch only", async () => {
  const { ask, session, changed } = fixture();
  const admin = ask(session(person("admin@x.test", "admin"))), ginaId = person("gina@x.test"), gina = ask(session(ginaId)), ana = person("ana@x.test");
  const south = (await admin("POST", "/api/org/units", { name: "Sul", label: "Filial" }) as any).body.unit.id as string;
  const north = (await admin("POST", "/api/org/units", { name: "Norte" }) as any).body.unit.id as string;
  expect(await admin("PUT", `/api/org/units/${south}/people/${ginaId}`, { role: "responsible" })).toMatchObject({ status: 200 });
  expect(await gina("PUT", `/api/org/units/${south}/people/${ana}`, { role: "member" })).toMatchObject({ status: 200 });
  expect((await gina("PUT", `/api/org/units/${north}/people/${ana}`, { role: "member" }) as any).status).toBe(403);
  expect((await gina("POST", "/api/org/units", { name: "X" }) as any).status).toBe(403);
  expect((await gina("GET", "/api/org") as any).body.units.map((unit: any) => unit.name)).toEqual(["Sul", "Norte"]);
  expect(await gina("DELETE", `/api/org/units/${south}/people/${ana}`)).toMatchObject({ status: 200 });
  expect(changed.length).toBeGreaterThan(0);
});

it("answers a missing group, a cycle and a bad body in their own status", async () => {
  const { ask, session } = fixture(), admin = ask(session(person("admin@x.test", "admin")));
  const a = (await admin("POST", "/api/org/units", { name: "A" }) as any).body.unit.id as string;
  expect((await admin("PATCH", "/api/org/units/nope", { name: "B" }) as any).status).toBe(404);
  expect((await admin("PATCH", `/api/org/units/${a}`, { parentId: a }) as any).status).toBe(409);
  expect((await admin("POST", "/api/org/units", { name: "" }) as any).status).toBe(400);
  expect((await admin("POST", "/api/org/units", { name: "B", extra: 1 }) as any).status).toBe(400);
  expect((await admin("DELETE", `/api/org/units/${a}`) as any).status).toBe(200);
});

const script = (auth: RequestAuth): RequestAuth => (auth.kind === "session" ? { ...auth, session: { ...auth.session, token: true } } as RequestAuth : auth);

it("tells a script token each group's id, name and parent, and nothing else of the structure", async () => {
  const { ask, session } = fixture(), id = person("admin@x.test", "admin"), admin = ask(session(id)), token = ask(script(session(id)));
  const south = (await admin("POST", "/api/org/units", { name: "Sul", label: "Filial" }) as any).body.unit.id as string;
  const west = (await admin("POST", "/api/org/units", { name: "Oeste", parentId: south }) as any).body.unit.id as string;
  const gone = (await admin("POST", "/api/org/units", { name: "Velho" }) as any).body.unit.id as string;
  await admin("PUT", `/api/org/units/${south}/people/${id}`, { role: "responsible" });
  await admin("PUT", `/api/org/units/${south}/coordinator`, { botId: "kiwi" });
  expect((await admin("DELETE", `/api/org/units/${gone}`) as any).status).toBe(200);
  expect(await token("GET", "/api/org")).toEqual({ status: 200, body: { units: [
    { id: south, parentId: null, name: "Sul" }, { id: west, parentId: south, name: "Oeste" },
  ] } });
});

it("lets a script token change nothing and read nothing else of a group", async () => {
  const { ask, session, changed } = fixture(), id = person("admin@x.test", "admin"), token = ask(script(session(id)));
  const unit = (await ask(session(id))("POST", "/api/org/units", { name: "Sul" }) as any).body.unit.id as string;
  const made = changed.length;
  for (const [method, path, body] of [
    ["POST", "/api/org/units", { name: "X" }], ["PATCH", `/api/org/units/${unit}`, { name: "X" }], ["DELETE", `/api/org/units/${unit}`],
    ["PUT", `/api/org/units/${unit}/people/${id}`, { role: "member" }], ["PUT", "/api/org/reach", { reach: "closed" }],
    ["PUT", `/api/org/units/${unit}/coordinator`, { botId: null }], ["GET", `/api/org/units/${unit}/context`],
    ["GET", `/api/org/units/${unit}/defaults`], ["GET", `/api/org/units/${unit}/gains`], ["GET", `/api/org/units/${unit}/pause`], ["GET", "/api/org/x"],
  ] as const) expect([method, path, (await token(method, path, body) as any).status]).toEqual([method, path, 403]);
  expect(changed.length).toBe(made);
});

it("answers no turn, and passes what is not its own", async () => {
  const { ask } = fixture();
  const turn = ask({ kind: "turn" });
  expect((await turn("GET", "/api/org") as any).status).toBe(403);
  expect(await turn("GET", "/api/bots")).toBe(PASS);
});

it("lets the structure's holder or the group's responsible choose a coordinator among the group's bots, and shows it", async () => {
  const { ask, session, placed } = fixture();
  const admin = ask(session(person("admin@x.test", "admin"))), ginaId = person("gina@x.test"), gina = ask(session(ginaId)), outsider = ask(session(person("otto@x.test")));
  const south = (await admin("POST", "/api/org/units", { name: "Sul" }) as any).body.unit.id as string;
  placed.set("kiwi", south);
  expect((await outsider("PUT", `/api/org/units/${south}/coordinator`, { botId: "kiwi" }) as any).status).toBe(403);
  await admin("PUT", `/api/org/units/${south}/people/${ginaId}`, { role: "responsible" });
  expect((await gina("PUT", `/api/org/units/${south}/coordinator`, { botId: "other" }) as any).status).toBe(409);
  expect(await gina("PUT", `/api/org/units/${south}/coordinator`, { botId: "kiwi" })).toMatchObject({ status: 200 });
  expect((await gina("GET", "/api/org") as any).body.units[0].coordinatorId).toBe("kiwi");
  expect((await outsider("GET", "/api/org") as any).body.units[0]).not.toHaveProperty("coordinatorId");
  expect(await gina("PUT", `/api/org/units/${south}/coordinator`, { botId: null })).toMatchObject({ status: 200 });
  expect((await gina("GET", "/api/org") as any).body.units[0]).not.toHaveProperty("coordinatorId");
});

it("lets only the structure's holder change what bots of different groups may do, starting at coordinators only", async () => {
  const { ask, session, changed } = fixture();
  const admin = ask(session(person("admin@x.test", "admin"))), ginaId = person("gina@x.test"), gina = ask(session(ginaId));
  expect((await gina("GET", "/api/org") as any).body.reach).toBe("coordinators");
  expect((await gina("PUT", "/api/org/reach", { reach: "open" }) as any).status).toBe(403);
  expect((await admin("PUT", "/api/org/reach", { reach: "sideways" }) as any).status).toBe(400);
  const before = changed.length;
  expect(await admin("PUT", "/api/org/reach", { reach: "closed" })).toMatchObject({ status: 200 });
  expect(changed.length).toBe(before + 1);
  expect((await gina("GET", "/api/org") as any).body.reach).toBe("closed");
  const audit = identity.db.prepare("SELECT event FROM audit WHERE event = 'org.reach-changed'").all();
  expect(audit).toHaveLength(1);
});
