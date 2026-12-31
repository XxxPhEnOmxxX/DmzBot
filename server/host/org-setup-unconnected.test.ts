// The screen of the groups marks a bot as missing a connection only where its reader manages the group and sees the bot.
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
import { personKeyOf } from "../person-key.ts";
import { PASS } from "../routes/pass.ts";
import { createOperations } from "../studio/operations.ts";
import { configureUnitAccess } from "../unit-access.ts";
import { createOrgSetupHost } from "./org-setup-host.ts";

let identity: ReturnType<typeof temporaryIdentity>, dir: string;
beforeEach(() => { identity = temporaryIdentity(); dir = mkdtempSync(join(tmpdir(), "dmz-org-unconnected-")); });
afterEach(() => { configureUnitAccess(null); identity.close(); rmSync(dir, { recursive: true, force: true }); });

/** Two groups, the reader responsible for one, and a bot of each kind. */
function setup() {
  const boss = activePerson(identity.db, "admin@x.test", "admin").id, gina = activePerson(identity.db, "gina@x.test", "member").id, org = createOrg(identity.db);
  const mine = org.createUnit(boss, { name: "Sul" }).id, other = org.createUnit(boss, { name: "Norte" }).id;
  org.setPerson(boss, mine, gina, "responsible");
  const bot = (id: string, unitId: string) => ({ id, name: id, unitId, hidden: false });
  const bots = [bot("asks", mine), bot("unseen", mine), bot("fine", mine), bot("elsewhere", other)];
  const host = createOrgSetupHost({
    dataDir: dir, singleLine: false,
    identity: { org, manages: createManages(identity.db, org.read), people: createPeopleDirectory(identity.db), onPersonChanged: () => {}, resourceGrants: createResourceGrants(identity.db), unitWork: createUnitWork(identity.db, org) },
    store: () => ({ groups: [], bots, bot: (id: string) => bots.find((one) => one.id === id), patchBot: () => {} }), assertIdle: () => {}, accessChanged: () => {}, announce: () => {},
  } as unknown as Parameters<typeof createOrgSetupHost>[0]);
  host.studio.forBots({
    family: undefined, impact: undefined, reads: () => true,
    viewer: () => ({ person: "", auth: {}, visible: { bot: (id: string) => id !== "unseen" } }),
    asks: (id: string) => id !== "fine",
  } as never);
  return { host, gina: personKeyOf(gina), ginaId: gina, assemble: () => org.setAssembling(boss, mine, true), mine };
}

it("marks only the bot asking, in a group the reader manages, that they see", async () => {
  const { host, ginaId: gina } = setup();
  let sent: { movable?: { id: string; unconnected?: boolean }[] } | undefined;
  const result = await host.routes({ req: {} as never, res: {} as never, method: "GET", path: "/api/org",
    auth: { kind: "session", via: "cookie", session: { id: "s", userId: gina, identityPerson: true }, principal: { permissions: new Set() } },
    readBody: async () => ({}), json: (_res: unknown, _code: number, body: never) => { sent = body; } } as never);
  expect(result).not.toBe(PASS);
  expect(sent!.movable!.filter((one) => one.unconnected).map((one) => one.id)).toEqual(["asks"]);
});

it("tells the same bot when the group is about to be activated", () => {
  const { host, gina, assemble, mine } = setup();
  const { host: org, bots } = host.studio;
  assemble();
  const seen = createOperations({ org, bots }).rehearse(gina, [{ op: "activate_unit", group: mine }], "screen");
  expect(seen.warnings.filter(({ code }) => code === "no-connection").map(({ bot }) => bot)).toEqual(["asks"]);
});
