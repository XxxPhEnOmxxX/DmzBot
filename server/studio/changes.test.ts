import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { groupTarget, mcpResource } from "../../shared/resource-grants.ts";
import { STUDIO_ROOT, type StudioNode } from "../../shared/studio.ts";
import { createAutomationLog } from "../host/automation-log.ts";
import { createOrgHost } from "../host/org-host.ts";
import { readAudit } from "../identity/audit.ts";
import { createManages } from "../identity/manages.ts";
import { createOrg } from "../identity/org.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import "../server-line-packs.ts";
import { createUnitContexts } from "../unit-context.ts";
import { createUnitDefaults } from "../unit-defaults.ts";
import { createUnitReach } from "../unit-reach.ts";
import { arrangeFamily } from "./arrange-operations.ts";
import { createChanges } from "./changes.ts";
import { createStudioOperations, StudioRefusal, type OperationFamily } from "./apply.ts";
import { groupFamily } from "./group-operations.ts";
import { createImpact } from "./impact.ts";
import { createLayout } from "./layout.ts";
import { createOperations } from "./operations.ts";
import type { StudioViewer } from "./structure.ts";

type Bot = { id: string; name: string; unitId?: string; unitSubgroups?: boolean };
let identity: ReturnType<typeof temporaryIdentity>, dir: string;
let structure: ReturnType<typeof createOrg>, org: ReturnType<typeof createOrgHost>;
let grants: ReturnType<typeof createResourceGrants>, changes: ReturnType<typeof createChanges>, layout: ReturnType<typeof createLayout>;
let bots: Bot[], hiddenBots: Set<string>, told: number, responders: string[];
let boss: StudioViewer, gina: StudioViewer, bossId: string, ginaId: string;
/** Stands for the disk: throws while the bot is saved. */
let saving: (botId: string) => void;
/** What happens between looking at a change and making it. */
let between: () => void;
/** Who may move a bot, as the structure has it now, and what each person may do now; null once they are gone. */
let movers: Set<string>, asNow: (viewer: StudioViewer) => StudioViewer | null;
const interrupted = (family: OperationFamily): OperationFamily => ({ ...family, rehearse: async (...args) => { const seen = await family.rehearse(...args); between(); return seen; } });
const staged = new Map<string, string | null>();
const now = (): Bot[] => bots.map((bot) => (staged.has(bot.id) ? { ...bot, unitId: staged.get(bot.id) ?? undefined } : bot));

const caller = (id: string, ...permissions: string[]): StudioViewer => ({
  person: personKeyOf(id),
  auth: { kind: "session", via: "cookie", session: { id: "s", userId: id }, principal: { permissions: new Set(permissions) } } as unknown as RequestAuth,
  visible: { bot: (one: string) => !hiddenBots.has(one), responsibleFor: () => false } as unknown as StudioViewer["visible"],
});
const tree = () => {
  const units = org.units();
  const node = (id: string, name: string): StudioNode => ({ id, kind: id.split(":")[0]!, name, can: [{ op: "arrange", allowed: true }] });
  return {
    nodes: [node(STUDIO_ROOT, "Office"), ...units.map((unit) => node(`unit:${unit.id}`, unit.name))],
    places: units.map((unit) => ({ node: `unit:${unit.id}`, parent: unit.parentId ? `unit:${unit.parentId}` : STUDIO_ROOT })),
  };
};
function make(more: OperationFamily[] = []) {
  const impact = createImpact({
    units: () => structure.read().units, bots: now, coordinatorOf: (unit) => structure.read().coordinators.get(unit), grants,
    skills: () => [], computer: () => undefined, hasContext: () => false, pausedByName: () => false, manages: () => true, activeLinks: () => [], seenLink: () => null,
  });
  const operations = createOperations({ org, bots: {
    all: () => bots, may: (person) => movers.has(person),
    stage: (botId, unitId) => void staged.set(botId, unitId), unstage: () => staged.clear(),
    place: (_person, botId, at) => { saving(botId); Object.assign(bots.find((one) => one.id === botId)!, { unitId: at.unitId ?? undefined, unitSubgroups: at.subgroups || undefined }); },
  } });
  return createStudioOperations({
    families: [groupFamily({ operations, impact, changed: () => { told += 1; } }), arrangeFamily({ layout, tree, transaction: org.transaction }), ...more].map(interrupted),
    asNow: (viewer) => asNow(viewer), changes, version: org.version, personId: (key) => ({ [boss.person]: bossId, [gina.person]: ginaId })[key]!,
  });
}
const refused = async (work: Promise<unknown>) => {
  try { await work; } catch (error) { if (error instanceof StudioRefusal) return { status: error.status, code: error.code, preview: error.preview }; throw error; }
  throw new Error("it was not refused");
};
const stored = () => structuredClone({ version: org.version(), units: org.units(), bots, changes: identity.db.prepare("SELECT * FROM org_changes").all(), layout: [...layout.read()], audit: readAudit(identity.db, {}).events, responders });
const group = (name: string, parentId?: string) => {
  const { id } = org.createUnit(boss.person, { name, parentId });
  org.setPerson(boss.person, id, ginaId, "responsible");
  return id;
};
/** Previews and applies with the yes of what was shown. */
const yes = async (service: ReturnType<typeof make>, who: StudioViewer, operations: object[]) =>
  service.apply(who, operations, (await service.preview(who, operations)).mark);

beforeEach(() => {
  identity = temporaryIdentity();
  dir = mkdtempSync(join(tmpdir(), "dmz-studio-changes-"));
  staged.clear();
  bots = [{ id: "till", name: "Caixa" }, { id: "desk", name: "Mesa" }];
  hiddenBots = new Set(); told = 0; responders = []; saving = () => {}; between = () => {}; asNow = (viewer) => viewer;
  bossId = activePerson(identity.db, "admin@x.test", "admin").id;
  ginaId = activePerson(identity.db, "gina@x.test", "member").id;
  boss = caller(bossId, "org.manage", "bots.manage", "bots.trust");
  gina = caller(ginaId);
  movers = new Set([boss.person]);
  structure = createOrg(identity.db);
  grants = createResourceGrants(identity.db); changes = createChanges(identity.db); layout = createLayout(identity.db);
  org = createOrgHost({
    org: structure, manages: createManages(identity.db, structure.read), people: createPeopleDirectory(identity.db),
    contexts: createUnitContexts(join(dir, "contexts.json"), join(dir, "history.jsonl")), defaults: createUnitDefaults(join(dir, "defaults.json")), reach: createUnitReach(join(dir, "reach.json")),
    botUnit: (id) => now().find((one) => one.id === id)?.unitId, botsIn: (unit) => now().filter((bot) => bot.unitId === unit).length,
    coordinatorChanged: (unit, _former, next) => void responders.push(`${unit}:${next}`),
    log: createAutomationLog({ file: join(dir, "log.json") }), tell: () => {},
  });
});
afterEach(() => { identity.close(); rmSync(dir, { recursive: true, force: true }); });

describe("a preview", () => {
  it("says what would happen, what is gained and lost, and keeps none of it", async () => {
    const pay = group("Contas"), tax = group("Fiscal");
    bots[0]!.unitId = pay;
    grants.grant(mcpResource("notas"), groupTarget(tax), "p");
    grants.grant(mcpResource("planilha"), groupTarget(pay), "p");
    const before = stored();
    const seen = await make().preview(boss, [{ op: "move_bot", bot: "till", group: tax }]);
    expect(seen).toMatchObject({ confirm: true, undoable: true, hidden: false, stays: expect.stringContaining("itself") });
    expect(seen.gains.map((line) => line.text).join()).toContain("notas");
    expect(seen.losses.map((line) => line.text).join()).toContain("planilha");
    expect(stored()).toEqual(before);
    expect(told).toBe(0);
  });

  it("names a coordinator without touching the rooms they would lead", async () => {
    const pay = group("Contas");
    bots[0]!.unitId = pay;
    const service = make(), asked = [{ op: "set_coordinator", group: pay, bot: "till" }];
    const { mark, confirm } = await service.preview(boss, asked);
    expect([confirm, responders]).toEqual([true, []]);
    await service.apply(boss, asked, mark);
    expect(responders).toEqual([`${pay}:till`]);
  });

  it("asks a yes for what takes access away on the screen, and none for a name", async () => {
    const pay = group("Contas"), service = make();
    org.setPerson(boss.person, pay, bossId, "member");
    const asks = async (operation: object) => (await service.preview(boss, [operation])).confirm;
    expect(await asks({ op: "remove_person", group: pay, person: bossId })).toBe(true);
    expect(await asks({ op: "change_group", group: pay, level: "view" })).toBe(true);
    expect(await asks({ op: "change_group", group: pay, name: "Pagar", label: "Setor" })).toBe(false);
    expect(await asks({ op: "create_group", name: "Sul" })).toBe(false);
    bots[0]!.unitId = pay;
    expect(await asks({ op: "move_bot", bot: "till", group: "none" })).toBe(true);
  });

  it("says something is hidden, and never its name, when the mover may not read it", async () => {
    const pay = group("Contas"), tax = group("Fiscal");
    bots[0]!.unitId = pay;
    grants.grant(mcpResource("segredo"), groupTarget(tax), "p");
    const seen = await make().preview(caller(bossId, "org.manage"), [{ op: "move_bot", bot: "till", group: tax }]);
    expect(seen.hidden).toBe(true);
    expect(JSON.stringify(seen)).not.toContain("segredo");
  });

  it("counts a bot into a group made in the same call", async () => {
    const seen = await make().preview(boss, [{ op: "create_group", name: "Sul" }, { op: "add_person", group: "Sul", person: ginaId, role: "responsible" }, { op: "move_bot", bot: "till", group: "Sul" }]);
    expect(seen.gains.map((line) => line.text).join()).toContain("Sul");
  });
});

describe("undoing the move of the bot that coordinated its group", () => {
  const setUp = async () => {
    const pay = group("Contas"), tax = group("Fiscal"), service = make();
    bots[0]!.unitId = pay;
    org.setCoordinator(boss.person, pay, "till");
    const { change } = await yes(service, boss, [{ op: "move_bot", bot: "till", group: tax }]);
    responders = [];
    return { pay, service, change: change!, leads: () => structure.read().coordinators.get(pay) };
  };

  it("restores the coordination in the same step, and tells the rooms", async () => {
    const { pay, service, change, leads } = await setUp();
    expect(await service.undo(boss, change)).toEqual({});
    expect([bots[0]!.unitId, leads(), responders]).toEqual([pay, "till", [`${pay}:till`]]);
    expect(changes.find(change)).toMatchObject({ undoneBy: bossId });
  });

  it("answers with what is missing when who undoes may not choose a coordinator", async () => {
    const { pay, service, change, leads } = await setUp();
    identity.db.prepare("UPDATE people SET profile_id = (SELECT profile_id FROM people WHERE id = ?) WHERE id = ?").run(ginaId, bossId);
    expect(await service.undo(boss, change)).toEqual({ notice: expect.stringMatching(/Caixa.*"Contas".*no coordinator.*responsible/) });
    expect([bots[0]!.unitId, leads(), responders]).toEqual([pay, undefined, []]);
    expect(changes.find(change)).toMatchObject({ undoneBy: bossId });
  });

  it("is not something a call may ask for", async () => {
    const pay = group("Contas");
    expect(await refused(make().preview(boss, [{ op: "move_bot", bot: "till", group: pay, led: true }]))).toMatchObject({ status: 400, code: "invalid" });
  });
});

describe("what a call may carry", () => {
  it("is refused when empty, over the limit, unknown or malformed", async () => {
    const service = make(), many = Array.from({ length: 41 }, (_, n) => ({ op: "create_group", name: `G${n}` }));
    for (const operations of [[], many, [{ op: "connect_channel" }], [{ op: "toString" }], [{ op: "create_group" }], [{ op: "create_group", name: "x", extra: 1 }], ["x"], "x"]) {
      expect(await refused(service.preview(boss, operations as never)), JSON.stringify(operations).slice(0, 60)).toMatchObject({ status: 400, code: "invalid" });
      expect(await refused(service.apply(boss, operations as never))).toMatchObject({ status: 400 });
    }
    expect(org.units()).toEqual([]);
  });

  it("is one kind of effect: a context, or another family, goes alone", async () => {
    const pay = group("Contas"), service = make();
    const create = { op: "create_group", name: "Sul" };
    for (const other of [{ op: "set_group_context", group: pay, text: "Oi" }, { op: "arrange", node: `unit:${pay}`, parent: STUDIO_ROOT, after: null }]) {
      expect(await refused(service.preview(boss, [create, other]))).toMatchObject({ status: 400, code: "mixed" });
    }
  });

  it("takes a new family without touching the others, by the paths it declares", async () => {
    const ran: string[] = [];
    const outcome = { lines: ["connected"], shown: [], undo: [], confirm: false, undoable: false, kept: [{ op: "add_channel" }], gains: [], losses: [], hidden: false };
    const input = { safeParse: (value: unknown) => ({ success: true as const, data: value as { op: string } }) };
    const channels = (paths: readonly ("screen" | "bot")[]): OperationFamily => ({ operations: { add_channel: { paths, input, alone: true } }, rehearse: () => outcome, run: async (_who, _operations, { expect: check, record }) => { check(outcome); record(outcome); ran.push("ran"); } });
    expect(await make([channels(["screen"])]).apply(boss, [{ op: "add_channel" }])).toMatchObject({ change: expect.any(String), undoable: false });
    expect(await refused(make([channels(["bot"])]).apply(boss, [{ op: "add_channel" }]))).toMatchObject({ status: 403, code: "wrong-path" });
    expect(ran).toEqual(["ran"]);
  });
});

describe("applying", () => {
  it("does at once what asks no yes, and records who, how and what takes it back", async () => {
    const done = await make().apply(boss, [{ op: "create_group", name: "Sul" }]);
    const [south] = org.units();
    expect(done).toEqual({ change: expect.any(String), undoable: true });
    expect(told).toBe(1);
    expect(changes.find(done.change!)).toMatchObject({
      by: bossId, via: "screen", botId: null, orgVersion: org.version(), undoneAt: null,
      operations: [{ op: "create_group", name: "Sul", id: south!.id }], undo: [{ op: "archive_group", group: south!.id }],
    });
  });

  it("without the yes it asks for, answers the preview and changes nothing", async () => {
    const pay = group("Contas"), before = stored();
    const answer = await refused(make().apply(boss, [{ op: "move_bot", bot: "till", group: pay }]));
    expect(answer).toMatchObject({ status: 409, code: "confirm", preview: { confirm: true, mark: expect.any(String) } });
    expect(stored()).toEqual(before);
  });

  it("a resource released to the group after the preview is shown again, not applied", async () => {
    const tax = group("Fiscal"), service = make(), asked = [{ op: "move_bot", bot: "till", group: tax }];
    const { mark } = await service.preview(boss, asked);
    grants.grant(mcpResource("notas"), groupTarget(tax), "p");
    const answer = await refused(service.apply(boss, asked, mark));
    expect(answer).toMatchObject({ status: 409, code: "changed" });
    expect(answer.preview!.gains.map((line) => line.text).join()).toContain("notas");
    expect(bots[0]!.unitId).toBeUndefined();
    await service.apply(boss, asked, answer.preview!.mark);
    expect(bots[0]!.unitId).toBe(tax);
  });

  it("what was already so leaves no change", async () => {
    const pay = group("Contas");
    bots[0]!.unitId = pay;
    expect(await make().apply(boss, [{ op: "move_bot", bot: "till", group: pay }])).toEqual({ change: null, undoable: false });
    expect(await make().apply(boss, [{ op: "change_group", group: pay, name: "Contas" }])).toEqual({ change: null, undoable: false });
  });

  it("keeps no text of a context or of instructions in the record", async () => {
    const pay = group("Contas"), service = make();
    const context = await yes(service, boss, [{ op: "set_group_context", group: pay, text: "ZEBRA fecha às 18h" }]);
    const defaults = await yes(service, boss, [{ op: "set_group_defaults", group: pay, defaults: { soul: "ZEBRA fala pouco", approvalMode: "ask" } }]);
    expect([context.undoable, defaults.undoable]).toEqual([false, false]);
    expect(org.context(boss.person, pay).text).toContain("ZEBRA");
    expect(changes.find(context.change!)!.operations).toEqual([{ op: "set_group_context", group: pay }]);
    expect(changes.find(defaults.change!)!.operations).toEqual([{ op: "set_group_defaults", group: pay, fields: ["approvalMode", "soul"] }]);
    expect(JSON.stringify(identity.db.prepare("SELECT * FROM org_changes").all())).not.toContain("ZEBRA");
  });

  it("a bot whose group could not be saved leaves nothing done, nor the ones saved before it", async () => {
    const pay = group("Contas"), service = make(), asked = [{ op: "move_bot", bot: "till", group: pay }, { op: "move_bot", bot: "desk", group: pay }];
    const { mark } = await service.preview(boss, asked), before = stored();
    saving = (botId) => { if (botId === "desk") throw new Error("disk full"); };
    await expect(service.apply(boss, asked, mark)).rejects.toThrow("disk full");
    expect(stored()).toEqual(before);
    expect(told).toBe(0);
  });

  it("answers for a bot the person does not see what it answers for none", async () => {
    const pay = group("Contas"), service = make();
    hiddenBots.add("till");
    const tries = (bot: string) => Promise.all([refused(service.preview(boss, [{ op: "move_bot", bot, group: pay }])), refused(service.preview(boss, [{ op: "set_coordinator", group: pay, bot }]))]);
    expect(await tries("till")).toEqual(await tries("nobody"));
    expect(await tries("Caixa")).toEqual(await tries("nobody"));
  });

  it("tells whoever manages nothing no more than that, whether the address has an account or not", async () => {
    const pay = group("Contas"), stranger = caller(activePerson(identity.db, "ana@x.test", "member").id);
    for (const person of ["gina@x.test", "nobody@x.test"]) {
      expect(await refused(make().preview(stranger, [{ op: "add_person", group: pay, person }]))).toMatchObject({ status: 403, code: "denied" });
    }
  });
});

describe("undoing", () => {
  it("puts it back once, and says who did", async () => {
    const pay = group("Contas"), service = make();
    const { change } = await yes(service, boss, [{ op: "move_bot", bot: "till", group: pay }]);
    await service.undo(boss, change!);
    expect(bots[0]!.unitId).toBeUndefined();
    expect(changes.find(change!)).toMatchObject({ undoneBy: bossId, undoneAt: expect.any(Number) });
    expect(await refused(service.undo(boss, change!))).toMatchObject({ status: 409, code: "undone" });
  });

  it("is refused after another change, for what has none and for what does not exist", async () => {
    const service = make();
    const { change } = await service.apply(boss, [{ op: "create_group", name: "Sul" }]);
    await service.apply(boss, [{ op: "create_group", name: "Norte" }]);
    expect(await refused(service.undo(boss, change!))).toMatchObject({ status: 409, code: "stale" });
    const archived = await yes(service, boss, [{ op: "archive_group", group: "Norte" }]);
    expect(archived.undoable).toBe(false);
    expect(await refused(service.undo(boss, archived.change!))).toMatchObject({ status: 409, code: "not-undoable" });
    expect(await refused(service.undo(boss, "nope"))).toMatchObject({ status: 404 });
  });

  it("is refused to who may not do it, and stays there for who may", async () => {
    const service = make(), { change } = await service.apply(boss, [{ op: "create_group", name: "Sul" }]);
    expect(await refused(service.undo(gina, change!))).toMatchObject({ status: 403, code: "denied" });
    expect(org.units()).toHaveLength(1);
    await service.undo(boss, change!);
    expect(org.units()).toEqual([]);
  });

  it("stays to be done when the bot could not be saved", async () => {
    const pay = group("Contas"), service = make();
    const { change } = await yes(service, boss, [{ op: "move_bot", bot: "till", group: pay }]);
    saving = () => { throw new Error("disk full"); };
    await expect(service.undo(boss, change!)).rejects.toThrow("disk full");
    expect(changes.find(change!)!.undoneAt).toBeNull();
    saving = () => {};
    await service.undo(boss, change!);
    expect(bots[0]!.unitId).toBeUndefined();
  });
});

describe("what changes between looking and writing", () => {
  /** Once, right after the look of what comes next; and what is stored once it happened. */
  const meanwhile = (work: () => void) => { let left: ReturnType<typeof stored>; between = () => { between = () => {}; work(); left = stored(); }; return () => left; };

  it("a mover who may no longer move it writes nothing", async () => {
    const pay = group("Contas"), service = make(), asked = [{ op: "move_bot", bot: "till", group: pay }], { mark } = await service.preview(boss, asked);
    const left = meanwhile(() => movers.clear());
    expect(await refused(service.apply(boss, asked, mark))).toMatchObject({ status: 403, code: "denied" });
    expect(stored()).toEqual(left());
  });

  it("who asks is read again: a bot they no longer see, or an account that is gone, is refused", async () => {
    const pay = group("Contas"), service = make(), asked = [{ op: "move_bot", bot: "till", group: pay }], { mark } = await service.preview(boss, asked);
    let left = meanwhile(() => { asNow = (viewer) => ({ ...viewer, visible: { ...viewer.visible, bot: () => false } as unknown as StudioViewer["visible"] }); });
    expect(await refused(service.apply(boss, asked, mark))).toMatchObject({ status: 404 });
    expect(stored()).toEqual(left());
    left = meanwhile(() => { asNow = () => null; });
    expect(await refused(service.apply(boss, asked, mark))).toMatchObject({ status: 403, code: "denied" });
    expect(stored()).toEqual(left());
  });

  it("a bot moved, or a group renamed, is shown again and not written over", async () => {
    const [pay, tax] = [group("Contas"), group("Fiscal")], service = make(), asked = [{ op: "move_bot", bot: "till", group: pay }];
    for (const change of [() => { bots[0]!.unitId = tax; }, () => void org.changeUnit(boss.person, pay, { name: "Contas a pagar" })]) {
      const { mark } = await service.preview(boss, asked), left = meanwhile(change);
      const answer = await refused(service.apply(boss, asked, mark));
      expect(answer).toMatchObject({ status: 409, code: "changed", preview: { mark: expect.any(String) } });
      expect(stored()).toEqual(left());
      expect(answer.preview).toEqual(await service.preview(boss, asked));
    }
  });

  it("what asked no yes and now asks one waits for it", async () => {
    const pay = group("Contas"), tax = group("Fiscal"), service = make(), asked = [{ op: "move_bot", bot: "till", group: tax }];
    bots[0]!.unitId = tax;
    const left = meanwhile(() => { bots[0]!.unitId = pay; });
    expect(await refused(service.apply(boss, asked))).toMatchObject({ status: 409, code: "confirm", preview: { confirm: true } });
    expect(stored()).toEqual(left());
  });

  it("the same yes given twice at once writes once", async () => {
    const pay = group("Contas"), service = make();
    for (const asked of [[{ op: "move_bot", bot: "till", group: pay }], [{ op: "create_group", name: "Sul" }]]) {
      const { mark } = await service.preview(boss, asked), before = stored().changes.length;
      const all = await Promise.allSettled([service.apply(boss, asked, mark), service.apply(boss, asked, mark)]);
      expect(all.map((one) => one.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(stored().changes.length).toBe(before + 1);
    }
  });

  it("an undo is held to the same: who may, and the structure as the change left it", async () => {
    const pay = group("Contas"), service = make(), { change } = await yes(service, boss, [{ op: "move_bot", bot: "till", group: pay }]);
    let left = meanwhile(() => movers.clear());
    expect(await refused(service.undo(boss, change!))).toMatchObject({ status: 403, code: "denied" });
    expect(stored()).toEqual(left());
    movers.add(boss.person);
    left = meanwhile(() => { asNow = () => null; });
    expect(await refused(service.undo(boss, change!))).toMatchObject({ status: 403, code: "denied" });
    expect(stored()).toEqual(left());
    asNow = (viewer) => viewer;
    left = meanwhile(() => void org.createUnit(boss.person, { name: "Norte" }));
    expect(await refused(service.undo(boss, change!))).toMatchObject({ status: 409, code: "stale" });
    expect(stored()).toEqual(left());
  });

  it("two undos at once put it back once", async () => {
    const pay = group("Contas"), service = make(), { change } = await yes(service, boss, [{ op: "move_bot", bot: "till", group: pay }]);
    const all = await Promise.allSettled([service.undo(boss, change!), service.undo(boss, change!)]);
    expect(all.map((one) => one.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((all.find((one) => one.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "undone" });
  });
});

it("a yes holds for a group made in the call, whose id is another each time it is looked at", async () => {
  let made = 0;
  const outcome = () => ({ lines: ["made Sul"], shown: [], undo: [], confirm: true, undoable: false, kept: [{ op: "make" }], gains: [], losses: [], hidden: false, warnings: [{ code: "no-resource" as const, group: `new-${made += 1}` }] });
  const family: OperationFamily = { operations: { make: { paths: ["screen"], input: { safeParse: (value) => ({ success: true, data: value as { op: string } }) } } }, rehearse: outcome, run: (_who, _operations, hooks) => { const done = outcome(); hooks.expect(done); hooks.record(done); } };
  expect(await yes(make([family]), boss, [{ op: "make" }])).toMatchObject({ change: expect.any(String) });
});

it("two families may not answer for the same operation", () => {
  const twice: OperationFamily = { operations: { change_group: { paths: ["screen"], input: { safeParse: () => ({ success: false }) } } }, rehearse: () => { throw new Error("not reached"); }, run: () => { throw new Error("not reached"); } };
  expect(() => make([twice])).toThrow(/change_group/);
});

describe("arranging", () => {
  const order = () => layout.ordered(tree().places, tree().nodes).map((place) => `${tree().nodes.find((node) => node.id === place.node)!.name}${place.side ? ` ${place.side}` : ""}`);

  it("asks no yes, moves no version, and its undo puts the node and its side back", async () => {
    const [a, b] = [group("A"), group("B")];
    group("C");
    const service = make(), version = org.version();
    const ask = { op: "arrange", node: `unit:${b}`, parent: STUDIO_ROOT, after: null, side: "left" };
    expect(await service.preview(boss, [ask])).toMatchObject({ confirm: false, undoable: true, lines: [expect.stringContaining("B")] });
    expect(layout.read().size).toBe(0);
    const { change } = await service.apply(boss, [ask]);
    expect(order()).toEqual(["B left", "A", "C"]);
    expect(org.version()).toBe(version);
    await service.undo(boss, change!);
    expect(order()).toEqual(["A", "B", "C"]);
    expect(await refused(service.apply(boss, [{ ...ask, after: `unit:${a}x` }]))).toMatchObject({ status: 404, code: "missing" });
  });
});
