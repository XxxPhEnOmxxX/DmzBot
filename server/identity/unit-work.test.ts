// Whom a group's blocked work goes to, and how its demands with no owner are given out (2026-12-27-81, P7).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { OrgOperation } from "../../shared/org.ts";
import { createAutomationLog } from "../host/automation-log.ts";
import { createOrgHost } from "../host/org-host.ts";
import { orgCatalog } from "../routes/internal-org.ts";
import "../server-line-packs.ts";
import { personKeyOf } from "../person-key.ts";
import { createOperations } from "../studio/operations.ts";
import { configureUnitContext, createUnitContexts, teamContextPrompt } from "../unit-context.ts";
import { createUnitDefaults } from "../unit-defaults.ts";
import { createUnitReach } from "../unit-reach.ts";
import { readAudit, verifyAudit } from "./audit.ts";
import { openIdentityDb } from "./db.ts";
import { createManages } from "./manages.ts";
import { createOrg } from "./org.ts";
import { createPeopleDirectory } from "./people-directory.ts";
import { activePerson, temporaryIdentity } from "./test-fixtures.ts";
import { createUnitWork } from "./unit-work.ts";

type Bot = { id: string; name: string; unitId?: string; defaultBot?: { person: string } };
let identity: ReturnType<typeof temporaryIdentity>, dir: string, bots: Bot[];
let structure: ReturnType<typeof createOrg>, work: ReturnType<typeof createUnitWork>;
let boss: { id: string; key: string }, gina: { id: string; key: string }, rui: { id: string; key: string };
let south: string, desk: string;
const staged = new Map<string, string | null>();

const person = (email: string, profile = "member") => { const { id } = activePerson(identity.db, email, profile); return { id, key: personKeyOf(id) }; };
const disable = (id: string) => identity.db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(id);
const placed = (id: string) => { const bot = bots.find((one) => one.id === id); return bot && (staged.has(id) ? { ...bot, unitId: staged.get(id) ?? undefined } : bot); };
const hosted = (on = true, manages = createManages(identity.db, structure.read)) => createOrgHost({
  org: structure, manages, people: createPeopleDirectory(identity.db), ...(on ? { work } : {}),
  contexts: createUnitContexts(join(dir, "contexts.json"), join(dir, "history.jsonl")), defaults: createUnitDefaults(join(dir, "defaults.json")), reach: createUnitReach(join(dir, "reach.json")),
  botUnit: (id) => placed(id)?.unitId, botsIn: (unit) => bots.filter((bot) => placed(bot.id)!.unitId === unit).length,
  log: createAutomationLog({ file: join(dir, "log.json") }), tell: () => {},
});
const operations = (org = hosted()) => createOperations({ org, bots: {
  all: () => bots, may: () => true, stage: (id, to) => void staged.set(id, to), unstage: () => staged.clear(),
  place: (_person, id, to) => void Object.assign(bots.find((one) => one.id === id)!, { unitId: to.unitId ?? undefined }),
} });
const run = (who: { key: string }, ...asked: OrgOperation[]) => operations().run(who.key, asked, "bot");
const set = (who: { key: string }, more: Partial<Extract<OrgOperation, { op: "set_group_work" }>>, group = south) => run(who, { op: "set_group_work", group, ...more });
const refusal = (work: () => unknown) => { try { work(); } catch (error) { return (error as { code?: string }).code ?? String(error); } return "none"; };
const events = () => readAudit(identity.db, {}).events.filter(({ event }) => event === "org.work-changed");

beforeEach(() => {
  identity = temporaryIdentity();
  dir = mkdtempSync(join(tmpdir(), "dmz-unit-work-"));
  staged.clear();
  structure = createOrg(identity.db);
  boss = person("admin@x.test", "admin"); gina = person("gina@x.test"); rui = person("rui@x.test");
  south = structure.createUnit("cli", { name: "South" }).id;
  desk = structure.createUnit("cli", { name: "Desk", parentId: south }).id;
  structure.setPerson("cli", south, gina.id, "responsible");
  bots = [{ id: "ada", name: "Ada", unitId: south }, { id: "bo", name: "Bo", unitId: desk }, { id: "far", name: "Far" }, { id: "own", name: "Own", unitId: south, defaultBot: { person: "x" } }];
  work = createUnitWork(identity.db, structure);
  work.readBotsWith((id) => { const bot = placed(id); return bot && { name: bot.name, unitId: bot.unitId, personal: Boolean(bot.defaultBot) }; });
});
afterEach(() => { configureUnitContext(null); expect(verifyAudit(identity.db)).toMatchObject({ ok: true }); identity.close(); rmSync(dir, { recursive: true, force: true }); });

it("knows who answers for a group, or for the nearest one above, with or without a resource bot", () => {
  expect([work.answersFor(south), work.answersFor(desk), work.answersFor("none")]).toEqual([gina.key, gina.key, null]);
  structure.setPerson("cli", desk, rui.id, "responsible");
  expect(work.answersFor(desk)).toBe(rui.key);
  disable(rui.id);
  expect(work.answersFor(desk)).toBe(gina.key);
});

describe("the resource bot of a group", () => {
  it("is set by who manages the group and nobody else, with its audit line in the same write", () => {
    expect(refusal(() => set(rui, { bot: "Ada" }))).toBe("denied");
    const version = structure.read().version;
    set(gina, { bot: "Ada" });
    expect(work.resourceOf(south)).toEqual({ bot: "ada", person: gina.key });
    expect(structure.read().version).toBe(version + 1);
    expect(events()).toMatchObject([{ actor: gina.id, target: south, details: { name: "South", fields: "bot", bot: "ada" } }]);
    set(gina, { bot: "ada" });
    expect(events()).toHaveLength(1);
    identity.db.exec("CREATE TEMP TRIGGER no_audit BEFORE INSERT ON main.audit BEGIN SELECT RAISE(ABORT, 'disk'); END");
    expect(() => set(gina, { bot: "none" })).toThrow(/disk/);
    identity.db.exec("DROP TRIGGER no_audit");
    expect(work.resourceOf(south)?.bot).toBe("ada");
  });

  it("is a bot of the group or of one below it, and never a person's own", () => {
    expect(refusal(() => set(boss, { bot: "far" }))).toBe("outside");
    expect(refusal(() => set(boss, { bot: "ada" }, desk))).toBe("outside");
    expect(refusal(() => set(boss, { bot: "own" }))).toBe("bot");
    expect(refusal(() => work.change(boss.id, south, { bot: "own" }))).toBe("bot");
    expect(refusal(() => set(boss, { bot: "nobody" }))).toBe("bot");
    set(boss, { bot: "bo" });
    expect(work.resourceOf(south)?.bot).toBe("bo");
  });

  it("is the group above's where the group names none", () => {
    expect(work.resourceOf(desk)).toBeNull();
    set(gina, { bot: "ada" });
    expect(work.resourceOf(desk)).toEqual({ bot: "ada", person: gina.key });
    set(gina, { bot: "bo" }, desk);
    expect(work.resourceOf(desk)?.bot).toBe("bo");
    set(gina, { bot: "none" }, desk);
    expect(work.resourceOf(desk)?.bot).toBe("ada");
  });

  it("answers to the person named, or to who answers for the group while there is none", () => {
    set(gina, { bot: "ada", person: "rui@x.test" });
    expect(work.resourceOf(south)?.person).toBe(rui.key);
    disable(rui.id);
    expect(work.resourceOf(south)?.person).toBe(gina.key);
    expect(refusal(() => set(gina, { person: rui.id }))).toBe("none");
    set(gina, { person: "none" });
    expect(refusal(() => set(gina, { person: rui.id }))).toBe("person");
    disable(gina.id);
    expect(work.resourceOf(south), "a bot that reaches nobody is no way to a person").toBeNull();
  });

  it("tells who manages the group whom its bot turns to, and nobody of a group above that they do not manage", () => {
    const told = (who: { key: string }, group: string, on = true) => hosted(on).view(who.key).units.find((unit) => unit.id === group)!.work?.turnsTo;
    set(gina, { bot: "ada", person: rui.id });
    const chosen = { id: rui.id, name: expect.any(String) };
    expect([told(gina, south), told(boss, south), told(rui, south), told(gina, desk)]).toEqual([chosen, chosen, undefined, undefined]);
    disable(rui.id);
    expect(told(gina, south)).toMatchObject({ id: gina.id });
    expect(told(gina, south, false)).toBeUndefined();

    // The group below has a bot of its own and nobody named: who answers is the one above.
    const ana = person("ana@x.test", "admin");
    set(gina, { bot: "bo" }, desk);
    expect(told(gina, desk)).toMatchObject({ id: gina.id });
    const manages = createManages(identity.db, structure.read), below = { ...manages, managesUnit: (key: string, id: string) => (key === ana.key ? id === desk : manages.managesUnit(key, id)) };
    const seen = hosted(true, below).view(ana.key);
    expect(seen.units.find((unit) => unit.id === desk)!.work).toMatchObject({ bot: "bo", resource: true });
    expect(JSON.stringify(seen.units)).not.toContain(gina.id);
    disable(gina.id);
    expect(told(boss, desk)).toBeUndefined();
  });

  it("lets an account that is deleted go, back to who answers for the group", () => {
    set(gina, { bot: "ada", person: rui.id });
    for (const [table, key] of [["passwords", "person_id"], ["people", "id"]]) identity.db.prepare(`DELETE FROM ${table} WHERE ${key} = ?`).run(rui.id);
    expect(work.read(south)).toMatchObject({ bot: "ada", person: null });
    expect(work.resourceOf(south)?.person).toBe(gina.key);
  });

  it("has no effect once its bot is deleted, leaves the branch or the group is archived", () => {
    set(gina, { bot: "ada" });
    bots[0]!.unitId = undefined;
    expect(work.resourceOf(south)).toBeNull();
    bots[0]!.unitId = south;
    expect(work.resourceOf(south)?.bot).toBe("ada");
    bots.shift();
    expect(work.resourceOf(south)).toBeNull();
    structure.archiveUnit("cli", desk, { bots: 0 });
    structure.archiveUnit("cli", south, { bots: 0 });
    expect(identity.db.prepare("SELECT count(*) AS n FROM org_unit_work").get()!.n).toBe(0);
  });
});

describe("how a group gives out what has no owner", () => {
  it("is by load until it says otherwise, and names its bots by kind", () => {
    expect(work.rule(south)).toEqual({ pick: "load", types: [] });
    set(gina, { pick: "type", types: [{ type: "Order", bots: ["Ada", "bo"] }] });
    expect(work.rule(south)).toEqual({ pick: "type", types: [{ type: "Order", bots: ["ada", "bo"] }] });
    expect(work.rule(desk), "the rule is each group's own").toEqual({ pick: "load", types: [] });
    bots.shift();
    expect(work.rule(south).types).toEqual([{ type: "Order", bots: ["bo"] }]);
    expect(refusal(() => set(gina, { types: [{ type: "Order", bots: ["far"] }] }))).toBe("outside");
  });
});

describe("the operation", () => {
  it("gives back the values before it, all of them", () => {
    set(gina, { bot: "ada", person: rui.id, pick: "order", types: [{ type: "Order", bots: ["ada"] }] });
    const { undo, undoable, kept } = set(gina, { bot: "bo", person: "none", pick: "type", types: [] });
    expect([undoable, undo.length, kept]).toEqual([true, 1, [{ op: "set_group_work", group: south, bot: "bo", person: "none", pick: "type", types: [] }]]);
    run(gina, ...undo);
    expect(work.read(south)).toEqual({ bot: "ada", person: rui.id, pick: "order", types: [{ type: "Order", bots: ["ada"] }] });
    expect(set(gina, { pick: "order" })).toMatchObject({ undo: [], kept: [], lines: [] });
  });

  it("is undone to nothing where what was there no longer counted", () => {
    set(gina, { bot: "ada" });
    bots[0]!.unitId = undefined;
    const { undo } = set(gina, { bot: "bo" });
    run(gina, ...undo);
    expect(work.read(south)?.bot ?? null).toBeNull();
  });

  it("keeps nothing while it is only rehearsed", () => {
    const seen = operations().rehearse(gina.key, [{ op: "set_group_work", group: south, bot: "ada" }], "screen");
    expect(seen.lines).toEqual([expect.stringMatching(/Ada.*South/)]);
    expect([work.resourceOf(south), events()]).toEqual([null, []]);
  });

  it("is refused by both paths, and shown nowhere, while the single line is off", () => {
    const off = hosted(false);
    for (const via of ["bot", "screen"] as const) expect(refusal(() => operations(off).run(boss.key, [{ op: "set_group_work", group: south, bot: "ada" }], via))).toBe("wrong-path");
    expect(off.view(boss.key).units.some((unit) => "work" in unit)).toBe(false);
    expect(operations(off).run(boss.key, [{ op: "create_group", name: "North" }], "bot").warnings.map(({ code }) => code)).toEqual(["no-bots"]);
  });

  it("is read by who manages the group, and by nobody else", () => {
    set(gina, { bot: "ada" });
    const seen = (who: { key: string }) => hosted().view(who.key).units.find((unit) => unit.id === south)?.work;
    const written = { bot: "ada", person: null, pick: "load", types: [], resource: true };
    expect(seen(gina)).toEqual({ ...written, turnsTo: { id: gina.id, name: expect.any(String) } });
    expect(seen(rui)).toBeUndefined();
    // What a bot reads of it names nobody.
    expect(orgCatalog(hosted(), gina.key).find((unit) => unit.id === south)!.work).toEqual(written);
  });
});

describe("a team with nobody to turn to", () => {
  const warned = (...asked: OrgOperation[]) => run(boss, ...asked).warnings;
  it("is told as it is put together, and stopped by none of it", () => {
    const made = run(boss, { op: "create_group", name: "North" });
    const north = hosted().units().find((unit) => unit.name === "North")!.id;
    expect(made.warnings).toEqual([{ code: "no-bots", group: north }, { code: "no-resource", group: north }]);
    expect(made.lines.at(-1)).toMatch(/North.*no resource bot/i);
    expect(warned({ op: "move_bot", bot: "far", group: south })).toEqual([{ code: "no-resource", group: south }]);
    expect(bots.find((bot) => bot.id === "far")!.unitId).toBe(south);
    set(gina, { bot: "ada" });
    expect(warned({ op: "create_group", name: "Night", parent: south }).map(({ code }) => code)).toEqual(["no-bots"]);
  });

  it("is told all it lacks as it is activated, each until it is there, and is activated all the same", () => {
    const activating = (sees = (_id: string) => true) => operations().rehearse(gina.key, [{ op: "activate_unit", group: south }], "screen", { sees });
    const codes = (done = activating()) => done.warnings.map(({ code }) => code);
    structure.setAssembling("cli", south, true);
    expect(codes()).toEqual(["no-coordinator", "no-resource"]);
    // A bot the person does not see is not counted, and a person's own bot is none of the group's.
    expect(codes(activating((id) => id !== "ada"))).toEqual(["no-bots", "no-resource"]);
    expect(JSON.stringify(activating((id) => id !== "ada"))).not.toContain("Ada");
    run(boss, { op: "set_coordinator", group: south, bot: "ada" });
    expect(codes()).toEqual(["no-resource"]);
    set(gina, { bot: "ada" });
    expect(codes()).toEqual([]);
    run(boss, { op: "move_bot", bot: "ada", group: "none" });
    const done = operations().run(gina.key, [{ op: "activate_unit", group: south }], "screen");
    expect([codes(done), structure.read().units.get(south)!.assembling]).toEqual([["no-bots", "no-resource"], false]);
    expect(done.lines.filter((line) => /no bots|no resource bot/.test(line))).toHaveLength(2);
  });

  it("is told once for each group, and not when the same plan solves it", () => {
    expect(warned({ op: "move_bot", bot: "far", group: south }, { op: "set_group_work", group: south, bot: "far" })).toEqual([]);
    set(gina, { bot: "none" });
    expect(warned({ op: "move_bot", bot: "far", group: "none" }, { op: "move_bot", bot: "far", group: south })).toHaveLength(1);
  });

  it("is told when what leaves was its way to a person, a move of the group included", () => {
    expect(warned({ op: "move_bot", bot: "far", group: "none" })).toEqual([]);
    set(gina, { bot: "ada" });
    expect(warned({ op: "change_group", group: desk, parent: "top" })).toEqual([{ code: "no-resource", group: desk }]);
    expect(warned({ op: "move_bot", bot: "ada", group: "none" })).toEqual([{ code: "no-resource", group: south }]);
  });
});

describe("the line of a bot's instructions", () => {
  it("follows the field, is another for the resource bot itself, and is not there without one", () => {
    expect(work.workLine("bo")).toBe("");
    set(gina, { bot: "ada" });
    const line = work.workLine("bo");
    expect(line).toMatch(/resource bot.*"Ada".*ada/s);
    expect(line).not.toContain("gina");
    expect(work.workLine("ada")).toMatch(/You are the resource bot/);
    expect(work.workLine("ada")).not.toBe(line);
    expect([work.workLine("far"), work.workLine("own"), work.workLine("gone")]).toEqual(["", "", ""]);
    set(gina, { bot: "bo" });
    expect(work.workLine("ada")).toContain('"Bo"');
  });

  it("comes with the group's context, with or without a text, and leaves the prompt as it was while off", () => {
    set(gina, { bot: "ada" });
    const contexts = createUnitContexts(join(dir, "contexts.json"), join(dir, "history.jsonl")), units = () => structure.read().units, bo = { id: "bo", unitId: desk };
    configureUnitContext({ contexts, units });
    expect(teamContextPrompt(bo)).toBe("");
    configureUnitContext({ contexts, units, workLine: work.workLine });
    expect(teamContextPrompt(bo)).toBe(work.workLine("bo"));
    contexts.write(south, "Open until six.", "p");
    expect(teamContextPrompt(bo)).toMatch(/Open until six\.[\s\S]*resource bot/);
  });
});

it("is added empty to a file at schema 10, which keeps its data", () => {
  const at = mkdtempSync(join(tmpdir(), "dmz-unit-work-db-"));
  try {
    const old = openIdentityDb(at);
    old.exec("INSERT INTO org_units (id, name, created_at, updated_at) VALUES ('u', 'Kept', 1, 1); DROP TABLE org_unit_work; PRAGMA user_version = 10");
    old.close();
    const db = openIdentityDb(at);
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 20 });
    expect([db.prepare("SELECT count(*) AS n FROM org_unit_work").get()!.n, db.prepare("SELECT name FROM org_units").get()!.name]).toEqual([0, "Kept"]);
    db.close();
  } finally { rmSync(at, { recursive: true, force: true }); }
});
