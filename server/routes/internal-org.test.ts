import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createManages } from "../identity/manages.ts";
import { createOrg } from "../identity/org.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { createAutomationLog } from "../host/automation-log.ts";
import { createUnitReach } from "../unit-reach.ts";
import { createUnitContexts } from "../unit-context.ts";
import { createUnitDefaults } from "../unit-defaults.ts";
import { createOrgHost } from "../host/org-host.ts";
import { createOrgSetupRequests } from "../org-setup-requests.ts";
import { personKeyOf } from "../person-key.ts";
import type { Message, Store } from "../store.ts";
import { createChanges } from "../studio/changes.ts";
import { createInternalOrgRoutes, type InternalOrgDeps, type OrgTurn } from "./internal-org.ts";
import { PASS, type RouteContext } from "./pass.ts";

let identity: ReturnType<typeof temporaryIdentity>, dir: string;
beforeEach(() => { identity = temporaryIdentity(); dir = mkdtempSync(join(tmpdir(), "dmz-internal-org-")); });
afterEach(() => { identity.close(); rmSync(dir, { recursive: true, force: true }); });

function fixture() {
  const org = createOrg(identity.db);
  const host = createOrgHost({ contexts: createUnitContexts(join(dir, "unit-contexts.json")), defaults: createUnitDefaults(join(dir, "unit-defaults.json")), org, manages: createManages(identity.db, org.read), people: createPeopleDirectory(identity.db), botUnit: () => undefined, reach: createUnitReach(join(dir, "unit-reach.json")), botsIn: () => 0, log: createAutomationLog({ file: join(dir, "log.json") }), tell: () => {} });
  const messages: Message[] = [];
  const store = { messagesFor: () => messages, appendMessage: (_t: string, message: Partial<Message>) => { const made = { id: `m${messages.length}`, ...message } as Message; messages.push(made); return made; }, patchMessage: () => {} } as unknown as Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">;
  const deny = vi.fn(), changed = vi.fn(), logged = vi.fn();
  const person = (email: string, profile = "member") => { const id = activePerson(identity.db, email, profile).id; return { id, key: personKeyOf(id), email }; };
  const ask = (turn: Partial<OrgTurn> & { actor?: string }, closed?: InternalOrgDeps["closed"]) => async (method: string, path: string, body?: unknown) => {
    const full: OrgTurn = { chief: false, unattended: false, owner: null, thread: "t1", botId: "b1", ...turn };
    const [path_, query] = path.split("?");
    const handler = createInternalOrgRoutes({ org: host, requests: createOrgSetupRequests({ org: host, store, bots: { all: () => [], may: () => false, stage: () => {}, unstage: () => {}, place: () => {} }, changes: createChanges(identity.db), personId: (key) => createPeopleDirectory(identity.db).byKey(key)!.id, studio: () => null }), bots: () => [], turn: () => full, closed, deny: () => deny(full.actor), changed, decided: logged, readBody: async () => body });
    let answer: { status: number; body: any } | undefined;
    const out = await handler({ req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://localhost${path_}${query ? `?${query}` : ""}`), path: path_!, method, auth: { kind: "turn" },
      json: ((_res: ServerResponse, status: number, said: unknown) => { answer = { status, body: said }; }) as RouteContext["json"], readBody: (async () => { throw new Error("the request is read once, by the internal block"); }) as RouteContext["readBody"] });
    return out === PASS ? PASS : answer!;
  };
  return { host, person, ask, deny, changed, messages };
}
const plan = (...org: unknown[]) => ({ plan: { reason: "asked", org } });

it("applies what the person may do, shows a card for access and refuses what they may not", async () => {
  const { host, person, ask } = fixture();
  const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), ana = person("ana@x.test");
  const admin = ask({ actor: boss.key });
  expect(await admin("POST", "/api/internal/team-setup-requests", plan({ op: "create_group", name: "Sul" }))).toMatchObject({ status: 201, body: { state: "applied" } });
  expect(await admin("POST", "/api/internal/team-setup-requests", plan({ op: "add_person", group: "Sul", person: gina.email, role: "responsible" }))).toMatchObject({ status: 201, body: { state: "pending" } });
  const ginas = ask({ actor: gina.key });
  expect((await ginas("POST", "/api/internal/team-setup-requests", plan({ op: "add_person", group: "Sul", person: ana.email })) as any).status).toBe(403);
  expect((await ginas("POST", "/api/internal/team-setup-requests", plan({ op: "create_group", name: "Y" })) as any).status).toBe(403);
  expect(host.units().map((unit) => unit.name)).toEqual(["Sul"]);
});

it("never shows a card with no person in the conversation: it refuses, records and tells", async () => {
  const { person, ask, deny, messages, host } = fixture();
  const boss = person("admin@x.test", "admin");
  const answer = await ask({ actor: boss.key, unattended: true })("POST", "/api/internal/team-setup-requests", plan({ op: "create_group", name: "Sul" })) as any;
  expect(answer.status).toBe(403);
  expect(deny).toHaveBeenCalledWith(boss.key);
  expect(messages).toEqual([]);
  expect(host.units()).toEqual([]);
  expect((await ask({ actor: undefined })("POST", "/api/internal/team-setup-requests", plan({ op: "create_group", name: "Sul" })) as any).status).toBe(403);
});

it("lists to a person who manages only their branch, and passes a Chief's catalog and bot plans on", async () => {
  const { host, person, ask } = fixture();
  const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), ana = person("ana@x.test");
  const south = host.createUnit(boss.key, { name: "Sul" }).id;
  host.createUnit(boss.key, { name: "Norte" });
  host.setPerson(boss.key, south, gina.id, "responsible");
  host.setPerson(gina.key, south, ana.id, "member");
  const list = await ask({ actor: gina.key })("GET", "/api/internal/team-setup-catalog") as any;
  expect(list.body.groups).toEqual([{ id: south, name: "Sul", parent: null, label: "", level: "chat", people: [{ id: gina.id, name: "Gina", email: gina.email, role: "responsible" }, { id: ana.id, name: "Ana", email: ana.email, role: "member" }] }]);
  expect(await ask({ actor: gina.key, chief: true })("GET", "/api/internal/team-setup-catalog")).toBe(PASS);
  expect((await ask({ actor: ana.key })("GET", "/api/internal/team-setup-catalog") as any).status).toBe(403);
  expect(await ask({ actor: boss.key })("POST", "/api/internal/team-setup-requests", { plan: { reason: "r", operations: [] } })).toBe(PASS);
  expect((await ask({ actor: boss.key })("POST", "/api/internal/team-setup-requests", { plan: { reason: "r", org: [], operations: [] } }) as any).status).toBe(400);
});

it("moves no bot into a group with nobody watching, whatever the group would bring it", async () => {
  const { host, person, ask } = fixture();
  const boss = person("admin@x.test", "admin");
  const south = host.createUnit(boss.key, { name: "Sul" }).id;
  const answer = await ask({ actor: boss.key, unattended: true })("POST", "/api/internal/team-setup-requests", plan({ op: "move_bot", bot: "Caixa", group: south })) as any;
  expect(answer.status).toBe(403);
});

it("reads one group's current text to who manages it, with the bot's owner under the same limit, and to nobody unattended", async () => {
  const { host, person, ask, messages } = fixture();
  const boss = person("admin@x.test", "admin"), gina = person("gina@x.test"), ana = person("ana@x.test");
  const south = host.createUnit(boss.key, { name: "Sul" }).id;
  host.createUnit(boss.key, { name: "Norte" });
  host.setPerson(boss.key, south, gina.id, "responsible");
  host.setContext(gina.key, south, "Opens at nine.");
  const read = (turn: Parameters<typeof ask>[0], group: string) => ask(turn)("GET", `/api/internal/team-setup-catalog?context_of=${group}`) as Promise<any>;
  for (const chief of [false, true]) expect(await read({ actor: gina.key, chief }, "sul")).toMatchObject({ status: 200, body: { group: { id: south, name: "Sul" }, context: "Opens at nine." } });
  expect((await read({ actor: gina.key }, "Norte")).status).toBe(403);
  expect((await read({ actor: gina.key, owner: ana.key }, south)).status).toBe(403);
  expect((await read({ actor: gina.key }, "nowhere")).status).toBe(404);
  expect((await read({ actor: gina.key, unattended: true }, south)).status).toBe(403);
  expect(messages).toEqual([]);
});

it("makes no plan, of groups or of bots, where the conversation is closed to them", async () => {
  const { host, person, ask } = fixture();
  const boss = person("admin@x.test", "admin"), refusal = { error: "Not from here.", errorKey: "serverError.line.botChange" as const };
  const bots = { plan: { reason: "asked", operations: [] } };
  for (const body of [plan({ op: "create_group", name: "Sales" }), bots]) expect(await ask({ actor: boss.key }, () => refusal)("POST", "/api/internal/team-setup-requests", body)).toEqual({ status: 403, body: refusal });
  expect(host.units()).toEqual([]);
  expect(await ask({ actor: boss.key }, () => null)("POST", "/api/internal/team-setup-requests", bots), "a lead's plan goes on to its own route").toBe(PASS);
});
