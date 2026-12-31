import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAutomationLog } from "../host/automation-log.ts";
import { createOrgHost } from "../host/org-host.ts";
import { readAudit } from "../identity/audit.ts";
import { createManages } from "../identity/manages.ts";
import { createOrg } from "../identity/org.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import { createUnitContexts } from "../unit-context.ts";
import { createUnitDefaults } from "../unit-defaults.ts";
import { createUnitReach } from "../unit-reach.ts";
import { createOperations, OPERATION_PATHS, type OperationsDeps } from "./operations.ts";

let identity: ReturnType<typeof temporaryIdentity>, dir: string;
let org: ReturnType<typeof createOrgHost>;
let bots: { id: string; name: string; unitId?: string; unitSubgroups?: boolean }[];
let boss: string;
const staged = new Map<string, string | null>();
const at = (bot: { id: string; unitId?: string }) => (staged.has(bot.id) ? staged.get(bot.id) ?? undefined : bot.unitId);
const make = (more: Partial<OperationsDeps> = {}) => createOperations({
  org,
  bots: {
    all: () => bots,
    may: () => true,
    stage: (botId, unitId) => void staged.set(botId, unitId),
    unstage: () => staged.clear(),
    place: (_person, botId, to) => void Object.assign(bots.find((one) => one.id === botId)!, { unitId: to.unitId ?? undefined, unitSubgroups: to.subgroups || undefined }),
  },
  ...more,
});
/** Everything an operation writes: the structure and its version, the bots, the groups' texts and the audit. */
const stored = () => structuredClone({
  version: org.version(), units: org.units(), view: org.view(boss), bots, staged: [...staged],
  texts: org.units().map((unit) => [org.context(boss, unit.id).text, org.defaults(boss, unit.id).own]),
  audit: readAudit(identity.db, {}).events,
});

beforeEach(() => {
  identity = temporaryIdentity();
  dir = mkdtempSync(join(tmpdir(), "dmz-studio-operations-"));
  staged.clear();
  bots = [{ id: "till", name: "Caixa" }];
  boss = personKeyOf(activePerson(identity.db, "admin@x.test", "admin").id);
  const structure = createOrg(identity.db);
  org = createOrgHost({
    org: structure, manages: createManages(identity.db, structure.read), people: createPeopleDirectory(identity.db),
    contexts: createUnitContexts(join(dir, "contexts.json")), defaults: createUnitDefaults(join(dir, "defaults.json")), reach: createUnitReach(join(dir, "reach.json")),
    botUnit: (id) => at(bots.find((one) => one.id === id)!), botsIn: (unit) => bots.filter((bot) => at(bot) === unit).length,
    log: createAutomationLog({ file: join(dir, "log.json") }), tell: () => {},
  });
});
afterEach(() => { identity.close(); rmSync(dir, { recursive: true, force: true }); });

describe("a rehearsal", () => {
  it("says what would happen and keeps none of it", () => {
    const south = org.createUnit(boss, { name: "Sul" }).id;
    org.setPerson(boss, south, activePerson(identity.db, "gina@x.test", "member").id, "responsible");
    const before = stored();

    const seen = make().rehearse(boss, [{ op: "create_group", name: "Norte" }, { op: "move_bot", bot: "till", group: "Sul" }], "screen");

    expect(seen).toMatchObject({ confirm: true, undoable: true, undo: [{ op: "move_bot", bot: "till", group: "none" }, { op: "archive_group" }] });
    expect(seen.lines).toHaveLength(3);
    expect(stored()).toEqual(before);
  });

  it("keeps none of a group's text or defaults either", () => {
    org.createUnit(boss, { name: "Sul" });
    const before = stored();
    make().rehearse(boss, [{ op: "set_group_context", group: "Sul", text: "Atende até as 18h." }], "screen");
    make().rehearse(boss, [{ op: "set_group_defaults", group: "Sul", defaults: { approvalMode: "ask" } }], "screen");
    expect(stored()).toEqual(before);
  });

  it("keeps nothing of the first operation when the second is refused", () => {
    org.createUnit(boss, { name: "Sul" });
    const before = stored();
    const refused = () => make().rehearse(boss, [{ op: "create_group", name: "Norte" }, { op: "archive_group", group: "Nada" }], "screen");
    expect(refused).toThrow(/no such group/);
    expect(stored()).toEqual(before);
  });
});

describe("a run", () => {
  it("does what the rehearsal said, and its undo takes it back", () => {
    const operations = make(), asked = [{ op: "create_group" as const, name: "Sul" }];
    const seen = operations.rehearse(boss, asked, "screen"), done = operations.run(boss, asked, "screen");
    expect(done.lines).toEqual(seen.lines);
    expect(org.units().map((unit) => unit.name)).toEqual(["Sul"]);
    operations.run(boss, done.undo, "screen");
    expect(org.units()).toEqual([]);
  });
});

describe("a bot missing a connection", () => {
  const warnings = (unconnected: OperationsDeps["bots"]["unconnected"]) => {
    const id = org.createUnit(boss, { name: "Sul" }).id;
    bots[0]!.unitId = id;
    org.setAssembling(boss, id, true);
    return make({ bots: { all: () => bots, may: () => true, stage: () => {}, unstage: () => {}, place: () => {}, unconnected } })
      .rehearse(boss, [{ op: "activate_unit", group: id }], "screen");
  };

  it("is told, by name and by bot, when the group is about to work", () => {
    const seen = warnings((_person, botId) => botId === "till");
    expect(seen.warnings).toContainEqual(expect.objectContaining({ code: "no-connection", bot: "till" }));
    expect(seen.lines.join("\n")).toContain("Caixa");
  });
  it("is not told where the gate says no", () => {
    const seen = warnings(() => false);
    expect(seen.warnings.map(({ code }) => code)).not.toContain("no-connection");
  });
});

describe("taking back a move of the bot that coordinated its group", () => {
  const setUp = () => {
    const [south, north] = ["Sul", "Norte"].map((name) => org.createUnit(boss, { name }).id) as [string, string];
    for (const unit of [south, north]) org.setPerson(boss, unit, activePerson(identity.db, `${unit}@x.test`, "member").id, "responsible");
    bots = [{ id: "till", name: "Caixa", unitId: south }, { id: "desk", name: "Mesa", unitId: south }];
    org.setCoordinator(boss, south, "till");
    return { south, north, leads: (unit: string) => org.view(boss).units.find((one) => one.id === unit)?.coordinatorId ?? null };
  };

  it("makes it the coordinator again, whether it went to another group or to none", () => {
    const { south, leads } = setUp(), operations = make();
    for (const group of ["Norte", "none"]) {
      const done = operations.run(boss, [{ op: "move_bot", bot: "till", group }], "screen");
      expect(leads(south), group).toBeNull();
      expect(operations.run(boss, done.undo, "screen").notices).toEqual([]);
      expect([bots[0]!.unitId, leads(south)], group).toEqual([south, "till"]);
    }
  });

  it("puts the bot back and says the group has no coordinator, for who may not choose one", () => {
    const { south, leads } = setUp(), operations = make();
    const mover = personKeyOf(activePerson(identity.db, "mover@x.test", "member").id);
    const done = operations.run(mover, [{ op: "move_bot", bot: "till", group: "Norte" }], "screen");
    const { notices } = operations.run(mover, done.undo, "screen");
    expect([bots[0]!.unitId, leads(south)]).toEqual([south, null]);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(/Caixa.*"Sul".*no coordinator.*responsible/);
  });

  it("leaves whoever coordinates the group by then", () => {
    const { south, leads } = setUp(), operations = make();
    const done = operations.run(boss, [{ op: "move_bot", bot: "till", group: "Norte" }], "screen");
    org.setCoordinator(boss, south, "desk");
    operations.run(boss, done.undo, "screen");
    expect([bots[0]!.unitId, leads(south)]).toEqual([south, "desk"]);
  });

  it("gives no coordination to a bot that had none", () => {
    const { south, leads } = setUp(), operations = make();
    org.setCoordinator(boss, south, null);
    const done = operations.run(boss, [{ op: "move_bot", bot: "till", group: "Norte" }], "screen");
    expect(operations.run(boss, done.undo, "screen").notices).toEqual([]);
    expect(leads(south)).toBeNull();
  });
});

describe("the path an operation comes by", () => {
  const screenOnly = { ...OPERATION_PATHS, create_group: ["screen"] as const };

  it("refuses by the bot what is declared for the screen alone, before anything runs", () => {
    const operations = make({ paths: screenOnly }), before = stored();
    const asked = [{ op: "create_group" as const, name: "Sul" }];
    for (const call of [operations.rehearse, operations.run]) {
      expect(() => call(boss, asked, "bot")).toThrow(expect.objectContaining({ code: "wrong-path", status: 403 }));
    }
    expect(stored()).toEqual(before);
    operations.run(boss, asked, "screen");
    expect(org.units().map((unit) => unit.name)).toEqual(["Sul"]);
  });

  it("refuses an operation nobody declared", () => {
    expect(() => make().run(boss, [{ op: "connect_channel" } as never], "screen")).toThrow(expect.objectContaining({ code: "wrong-path" }));
  });
});

describe("a group being put together", () => {
  const assembling = (name: string) => org.units().find((unit) => unit.name === name)?.assembling;

  it("is how every group is made, and what makes it says so", () => {
    const done = make().run(boss, [{ op: "create_group", name: "Sul" }], "bot");
    expect(assembling("Sul")).toBe(true);
    expect(done.lines.join("\n")).toContain("being put together");
  });

  it("starts with a yes, and undoing it puts the mark back", () => {
    const operations = make();
    operations.run(boss, [{ op: "create_group", name: "Sul" }, { op: "create_group", name: "Balcão", parent: "Sul" }], "screen");
    const id = org.units()[0]!.id;
    const moves: unknown[] = [];
    const done = operations.run(boss, [{ op: "activate_unit", group: "Sul" }], "screen", { moving: (move) => void moves.push(move) });
    expect(done).toMatchObject({ confirm: true, gives: true, undoable: true, kept: [{ op: "activate_unit", group: id }] });
    expect(moves).toEqual([{ activate: id, on: true }]);
    expect([assembling("Sul"), assembling("Balcão")]).toEqual([false, true]);
    expect(operations.valueOf(`unit:${id}.assembling`)).toBe(false);

    const back = operations.run(boss, done.undo, "screen", { moving: (move) => void moves.push(move) });
    expect(back).toMatchObject({ gives: false, takes: true });
    expect(moves.at(-1)).toEqual({ activate: id, on: false });
    expect(assembling("Sul")).toBe(true);
  });

  it("changes nothing in a group that is already active", () => {
    const operations = make();
    operations.run(boss, [{ op: "create_group", name: "Sul" }, { op: "activate_unit", group: "Sul" }], "screen");
    expect(operations.run(boss, [{ op: "activate_unit", group: "Sul" }], "screen")).toMatchObject({ kept: [], undo: [], confirm: false });
  });

  it("is activated by who manages it alone", () => {
    const operations = make();
    operations.run(boss, [{ op: "create_group", name: "Sul" }, { op: "create_group", name: "Norte" }], "screen");
    const [gina, rui] = ["gina@x.test", "rui@x.test"].map((email) => activePerson(identity.db, email, "member").id) as [string, string];
    const [south] = org.units();
    org.setPerson(boss, south!.id, gina, "responsible");
    org.setPerson(boss, south!.id, rui, "member");
    for (const [who, group] of [[rui, "Sul"], [gina, "Norte"]] as const) {
      expect(() => operations.run(personKeyOf(who), [{ op: "activate_unit", group }], "screen")).toThrow(expect.objectContaining({ code: "denied" }));
    }
    operations.run(personKeyOf(gina), [{ op: "activate_unit", group: "Sul" }], "screen");
    expect([assembling("Sul"), assembling("Norte")]).toEqual([false, true]);
  });
});
