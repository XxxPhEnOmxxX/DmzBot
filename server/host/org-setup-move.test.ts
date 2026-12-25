// Moving a bot between groups changes which group computer it works on (2026-12-13-11 F6b): refused while that would
// change the computer of work under way, on the screen's route.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { createManages } from "../identity/manages.ts";
import { createOrg } from "../identity/org.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { PASS } from "../routes/pass.ts";
import { createOrgSetupHost } from "./org-setup-host.ts";

let identity: ReturnType<typeof temporaryIdentity>, dir: string;
beforeEach(() => { identity = temporaryIdentity(); dir = mkdtempSync(join(tmpdir(), "dmz-org-move-")); });
afterEach(() => { identity.close(); rmSync(dir, { recursive: true, force: true }); });

it("asks whether the move may happen before the bot changes group", async () => {
  const boss = activePerson(identity.db, "admin@x.test", "admin").id, gina = activePerson(identity.db, "gina@x.test", "member").id;
  const org = createOrg(identity.db), people = createPeopleDirectory(identity.db);
  const bot = { id: "till", name: "Caixa" } as Record<string, unknown> & { id: string; name: string; unitId?: string };
  const asked: Array<[string | undefined, string | undefined]> = [];
  let busy = true;
  const host = createOrgSetupHost({
    dataDir: dir,
    identity: { org, manages: createManages(identity.db, org.read), people, onPersonChanged: () => {} },
    store: () => ({ bots: [bot], bot: () => bot, patchBot: (_id: string, patch: object) => Object.assign(bot, patch) }),
    assertIdle: (before: { unitId?: string }, after: { unitId?: string }) => {
      asked.push([before.unitId, after.unitId]);
      if (busy) throw Object.assign(new Error("Stop the affected team's work"), { status: 409 });
    },
    accessChanged: () => {},
  } as unknown as Parameters<typeof createOrgSetupHost>[0]);
  const unit = org.createUnit(boss, { name: "Sul" });
  org.setPerson(boss, unit.id, gina, "responsible");
  const move = async () => {
    let status: number | undefined;
    const result = await host.routes({ req: {} as never, res: {} as never, method: "PUT", path: "/api/bots/till/unit",
      auth: { kind: "session", via: "cookie", session: { id: "s", userId: boss, identityPerson: true }, principal: { permissions: new Set(["bots.manage"]) } },
      readBody: async () => ({ unitId: unit.id }), json: (_res: unknown, code: number) => { status = code; } } as never);
    expect(result).not.toBe(PASS);
    return status;
  };

  await expect(move()).rejects.toMatchObject({ status: 409 });
  expect(bot.unitId).toBeUndefined();
  busy = false;
  expect(await move()).toBe(200);
  expect(bot.unitId).toBe(unit.id);
  expect(asked).toEqual([[undefined, unit.id], [undefined, unit.id]]);
});
