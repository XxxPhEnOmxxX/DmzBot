// Moving a bot between groups changes which group computer it works on (2026-12-13-11 F6b): refused while that would
// change the computer of work under way, on the screen's route.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createManages } from "../identity/manages.ts";
import { createOrg } from "../identity/org.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKey, personKeyOf } from "../person-key.ts";
import { PASS } from "../routes/pass.ts";
import { configureUnitAccess, unitReaders } from "../unit-access.ts";
import { createChanges } from "../studio/changes.ts";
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
    identity: { org, manages: createManages(identity.db, org.read), people, onPersonChanged: () => {}, resourceGrants: createResourceGrants(identity.db), studio: { changes: createChanges(identity.db) } },
    store: () => ({ groups: [], bots: [bot], bot: () => bot, patchBot: (_id: string, patch: object) => Object.assign(bot, patch) }),
    assertIdle: (before: { unitId?: string }, after: { unitId?: string }) => {
      asked.push([before.unitId, after.unitId]);
      if (busy) throw Object.assign(new Error("Stop the affected team's work"), { status: 409 });
    },
    accessChanged: () => {}, announce: () => {},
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
  expect(rows()).toMatchObject([{ by: boss, via: "screen", undo: JSON.stringify([{ op: "move_bot", bot: "till", group: "none", subgroups: false }]) }]);
});

const rows = () => identity.db.prepare("SELECT * FROM org_changes").all();

it("makes a template's group with its bots at once, for who may change the structure, and leaves nothing of one that failed", () => {
  const boss = activePerson(identity.db, "admin@x.test", "admin").id, gina = activePerson(identity.db, "gina@x.test", "member").id;
  const org = createOrg(identity.db), frames: unknown[] = [];
  org.createUnit(boss, { name: "Sul" });
  const bots = [{ id: "a", name: "A" }, { id: "b", name: "B" }] as { id: string; name: string; unitId?: string }[], bot = (id: string) => bots.find((one) => one.id === id);
  let full = true;
  const host = createOrgSetupHost({
    dataDir: dir,
    identity: { org, manages: createManages(identity.db, org.read), people: createPeopleDirectory(identity.db), onPersonChanged: () => {}, resourceGrants: createResourceGrants(identity.db), studio: { changes: createChanges(identity.db) } },
    store: () => ({ groups: [], bots, bot, patchBot: (id: string, patch: object) => { if (id === "b" && full) throw new Error("disk full"); return Object.assign(bot(id)!, patch); } }),
    assertIdle: () => {}, accessChanged: () => {}, announce: (frame: unknown) => frames.push(frame),
  } as unknown as Parameters<typeof createOrgSetupHost>[0]);
  const key = (id: string) => personKey({ id: "", userId: id, identityPerson: true }), units = () => [...org.read().units.values()].map((unit) => unit.name);

  expect(host.templateGroup(key(gina))).toBeNull();
  const made = host.templateGroup(key(boss))!("Sul");
  expect(made.name).toBe("Sul 2");
  expect(units(), "nothing is made before its bots are here").toEqual(["Sul"]);
  expect(() => made.take(["a", "b"], { coordinator: "a" })).toThrow("disk full");
  expect([units(), bots.map((one) => one.unitId), rows(), frames]).toEqual([["Sul"], [undefined, undefined], [], []]);
  full = false;
  made.take(["a", "b"], { coordinator: "a", context: "Aberto aos domingos." });
  const unit = [...org.read().units.values()].find((one) => one.name === "Sul 2")!;
  expect(bots.map((one) => one.unitId)).toEqual([unit.id, unit.id]);
  expect([...org.read().people.get(unit.id)!]).toEqual([[boss, "responsible"]]);
  expect(org.read().coordinators.get(unit.id)).toBe("a");
  expect(rows()).toMatchObject([{ by: boss, via: "screen", undo: null }]);
  expect(JSON.stringify(rows())).not.toContain("domingos");
  expect(frames.at(-1)).toMatchObject({ kind: "org" });
});

it("tells who reads a group's room without reading everyone on the server, and as they are now", () => {
  const boss = activePerson(identity.db, "admin@x.test", "admin").id, gina = activePerson(identity.db, "gina@x.test", "member").id, rui = activePerson(identity.db, "rui@x.test", "member").id;
  const org = createOrg(identity.db), people = createPeopleDirectory(identity.db), unit = org.createUnit(boss, { name: "Sul" }).id;
  for (const one of [gina, rui]) org.setPerson(boss, unit, one, "member");
  createOrgSetupHost({
    dataDir: dir,
    identity: { org, manages: createManages(identity.db, org.read), people, onPersonChanged: () => {}, resourceGrants: createResourceGrants(identity.db) },
    store: () => ({ groups: [], bots: [], bot: () => undefined, patchBot: () => {} }), assertIdle: () => {}, accessChanged: () => {}, announce: () => {},
  } as unknown as Parameters<typeof createOrgSetupHost>[0]);
  try {
    const everyone = [vi.spyOn(people, "active"), vi.spyOn(people, "everyone")];
    expect(unitReaders(unit).sort()).toEqual([personKeyOf(gina), personKeyOf(rui)].sort());
    identity.db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(rui);
    expect(unitReaders(unit)).toEqual([personKeyOf(gina)]);
    for (const one of everyone) expect(one).not.toHaveBeenCalled();
  } finally { configureUnitAccess(null); }
});
