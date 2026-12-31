// Who each group's blocked work goes to is sent to the screens only with the single line on.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { createManages } from "../identity/manages.ts";
import { createOrg } from "../identity/org.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { createUnitWork } from "../identity/unit-work.ts";
import { PASS } from "../routes/pass.ts";
import { configureUnitAccess } from "../unit-access.ts";
import { createOrgSetupHost } from "./org-setup-host.ts";

let identity: ReturnType<typeof temporaryIdentity>, dir: string;
beforeEach(() => { identity = temporaryIdentity(); dir = mkdtempSync(join(tmpdir(), "dmz-org-work-")); });
afterEach(() => { configureUnitAccess(null); identity.close(); rmSync(dir, { recursive: true, force: true }); });

it.each([[false], [true]])("with the single line %s, sends the group's work to who manages it only when it is on", async (singleLine) => {
  const boss = activePerson(identity.db, "admin@x.test", "admin").id, org = createOrg(identity.db);
  org.createUnit(boss, { name: "Sul" });
  const host = createOrgSetupHost({
    dataDir: dir, singleLine,
    identity: { org, manages: createManages(identity.db, org.read), people: createPeopleDirectory(identity.db), onPersonChanged: () => {}, resourceGrants: createResourceGrants(identity.db), unitWork: createUnitWork(identity.db, org) },
    store: () => ({ groups: [], bots: [], bot: () => undefined, patchBot: () => {} }), assertIdle: () => {}, accessChanged: () => {}, announce: () => {},
  } as unknown as Parameters<typeof createOrgSetupHost>[0]);
  let sent: { units: { manages: boolean; work?: unknown }[] } | undefined;
  const result = await host.routes({ req: {} as never, res: {} as never, method: "GET", path: "/api/org",
    auth: { kind: "session", via: "cookie", session: { id: "s", userId: boss, identityPerson: true }, principal: { permissions: new Set(["bots.manage", "server.manage"]) } },
    readBody: async () => ({}), json: (_res: unknown, _code: number, body: never) => { sent = body; } } as never);
  expect(result).not.toBe(PASS);
  expect(sent!.units.map((unit) => [unit.manages, unit.work !== undefined])).toEqual([[true, singleLine]]);
});
