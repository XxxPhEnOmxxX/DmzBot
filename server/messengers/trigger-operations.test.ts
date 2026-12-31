import { afterEach, describe, expect, it, vi } from "vitest";

import type { Mandate } from "../../shared/mandate.ts";
import { createAutomationAuthority } from "../host/automation-authority.ts";
import { createMessengerTriggerAuthority } from "../host/messenger-trigger-authority.ts";
import { appendAudit } from "../identity/audit.ts";
import { withTransaction } from "../identity/db.ts";
import { createMessengerGroups } from "../identity/messenger-groups.ts";
import { createMessengerTriggers } from "../identity/messenger-triggers.ts";
import { createMessengers } from "../identity/messengers.ts";
import { createOrg } from "../identity/org.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createStudioOperations, StudioRefusal } from "../studio/apply.ts";
import { createChanges } from "../studio/changes.ts";
import type { StudioViewer } from "../studio/structure.ts";
import { triggerFamily } from "./trigger-operations.ts";

const closes: (() => unknown)[] = [];
afterEach(async () => { vi.useRealTimers(); vi.restoreAllMocks(); for (const close of closes.splice(0).toReversed()) await close(); });

const WRITES: Mandate = { classes: ["write"], native: "refused", outside: "refuse" };
const WORD = { kind: "word", name: "PLANTED name", words: ["PLANTED word"], instructions: "PLANTED instruction" } as const;
const DOWN = { kind: "down", name: "Fell", instructions: "PLANTED instruction" } as const;

function fixture() {
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const people = createPeopleDirectory(db), ids = new Map<string, string>();
  const person = (email: string, profile: string) => { const { id } = activePerson(db, email, profile); ids.set(personKeyOf(id), id); return id; };
  const ana = person("ana@acme.test", "admin"), bruno = person("bruno@acme.test", "admin"), lia = person("lia@acme.test", "member");
  const messengers = createMessengers(db, createOrg(db).read), groups = createMessengerGroups(db, messengers), triggers = createMessengerTriggers(db, messengers, groups);
  messengers.judgeWith({ bot: (id) => (id === "quotes" ? { name: "Quotes", owner: null, own: false } : null), ownBotOf: () => null, gaps: () => ({}) });
  const editors = new Set([ana, bruno]);
  triggers.judgeWith({ edits: (who) => editors.has(who), expires: () => true, confines: () => true });
  const channel = messengers.add(ana, { kind: "simulated", name: "Front desk", place: { at: "company" }, default: { bot: "quotes" } }).id, link = messengers.linksOf(channel)[0]!.id;
  messengers.changeLink(ana, channel, messengers.channel(channel)!.revision, link, { permissions: ["reply-direct", "groups"] });
  messengers.change(ana, channel, messengers.channel(channel)!.revision, { on: true });
  groups.judgeWith({ channelOf: (id) => (id === "cv_g" ? channel : null), wholeReads: () => true, confines: () => true, connects: () => false, lapsed: () => undefined });

  const mandates = new Map<string, { mandate: Mandate; by: string }>(), cancelled: string[] = [], failing = { give: false }, between = { looks: () => undefined as unknown }, changed = vi.fn<() => void>();
  const automations = createAutomationAuthority({ people, level: (key) => (editors.has(ids.get(key)!) ? "edit" : "none"), report: () => undefined });
  automations.onRemoved((id) => { mandates.delete(id); });
  /** As the server reads it: of whoever answers for it now, and of nobody before them. */
  const mandateOf = (id: string) => { const given = mandates.get(id); return given && given.by === automations.item(id)?.createdBy ? given.mandate : undefined; };
  const authority = createMessengerTriggerAuthority({
    triggers, messengers, authority: automations, cancelQueued: (id) => { cancelled.push(id); }, mandateOf, audit: (entry) => { withTransaction(db, () => { appendAudit(db, entry); }); },
  });
  const marked = { on: false }, has = { teamwork: true, read: true };
  const check = (id: string, _mandate: Mandate, by: { person: string }) => { if (automations.item(id)?.createdBy !== by.person) throw Object.assign(new Error("not yours"), { status: 403 }); };
  const changes = createChanges(db);
  /** As the server makes it when it starts. */
  const start = () => createStudioOperations({
    families: [triggerFamily({
      triggers, messengers, followed: authority.followed, changed, down: () => has, group: (id) => ({ name: "The site", marked: marked.on, speaks: groups.group(id)?.mode === "acts" }), transaction: (work) => withTransaction(db, work), personId: (key) => ids.get(key)!, language: () => "en",
      botName: (id) => (id === "quotes" ? "Quotes" : null),
      mandates: { get: mandateOf, check, give(id, mandate, by) { if (failing.give) throw new Error("disk"); check(id, mandate, by); mandates.set(id, { mandate, by: by.person }); } },
    })],
    asNow: (who) => { between.looks(); return who; }, nodeName: () => null, changes, version: () => 1, personId: (key) => ids.get(key)!,
  });
  const service = start();
  const viewer = (id: string): StudioViewer => ({ person: personKeyOf(id), auth: { kind: "session", session: { id: "s", userId: id } } as unknown as RequestAuth, visible: { bot: () => true } as unknown as StudioViewer["visible"] });
  const yes = async (who: StudioViewer, operation: object) => service.apply(who, [operation], (await service.preview(who, [operation])).mark);
  const only = () => triggers.forChannel(channel)[0]!;
  const add = async (who = viewer(ana), trigger: object = DOWN) => { const done = await yes(who, { op: "add_trigger", link, trigger }); return { ...done, id: only().id }; };
  const seen = () => ({ trigger: only().id, revision: only().revision });
  const stored = () => ["messenger_triggers", "messenger_trigger_groups", "org_changes", "audit"].map((table) => JSON.stringify(db.prepare(`SELECT * FROM ${table}`).all()));
  /** A group its bot follows. */
  const group = () => { groups.activate(ana, "cv_g", groups.group("cv_g")!.revision, { mode: "follows", bots: ["quotes"], tools: [] }); return "cv_g"; };
  return { marked, has, groups, db, ana, bruno, lia, ANA: viewer(ana), BRUNO: viewer(bruno), LIA: viewer(lia), messengers, triggers, channel, link, mandates, cancelled, failing, between, changed, service, start, yes, only, add, seen, stored, editors, group };
}
const refused = async (work: Promise<unknown>) => {
  try { await work; } catch (error) { if (error instanceof StudioRefusal) return { status: error.status, code: error.code }; throw error; }
  throw new Error("it was not refused");
};

describe("resuming a paused one of somebody else", () => {
  it("says before the yes that whoever resumes it answers for it from then on, and it then is theirs", async () => {
    const { yes, add, seen, only, triggers, service, ana, bruno, BRUNO } = fixture();
    await add();
    triggers.pause(only().id, "author-lacks-access");
    expect(only()).toMatchObject({ enabled: false, responsible: ana });
    const operation = { op: "turn_trigger", ...seen(), on: true };
    const asked = await service.preview(BRUNO, [operation]);
    expect(asked.confirm).toBe(true);
    expect(asked.lines).toContain('You become who answers for "Fell": it runs with what you may do.');
    expect(only().responsible, "only looked").toBe(ana);
    await yes(BRUNO, operation);
    expect(only()).toMatchObject({ enabled: true, responsible: bruno });
  });
});

describe("who may", () => {
  it("is a person at the screen: a bot is refused every operation, whoever it works for", async () => {
    const { service, add, seen, link, ANA, LIA, stored } = fixture();
    await add();
    const before = stored(), at = seen();
    const operations = [
      { op: "add_trigger", link, trigger: DOWN }, { op: "change_trigger", ...at, patch: { name: "x" } }, { op: "turn_trigger", ...at, on: true, mandate: WRITES }, { op: "take_trigger", ...at }, { op: "remove_trigger", ...at },
      { op: "revert_trigger", ...at, kept: "k" }, { op: "restore_trigger", link, kept: "k" },
    ];
    for (const who of [ANA, LIA]) for (const operation of operations) {
      expect(await refused(service.preview(who, [operation], "bot")), operation.op).toEqual({ status: 403, code: "wrong-path" });
      expect(await refused(service.apply(who, [operation], undefined, { via: "bot", botId: "quotes" })), operation.op).toEqual({ status: 403, code: "wrong-path" });
    }
    expect(stored()).toEqual(before);
  });

  it("is told there is none when they do not see the channel, whether it exists or not", async () => {
    const { service, add, seen, LIA } = fixture();
    await add();
    for (const at of [seen(), { trigger: "none", revision: 1 }]) {
      for (const operation of [{ op: "remove_trigger", ...at }, { op: "turn_trigger", ...at, on: false }, { op: "take_trigger", ...at }]) expect(await refused(service.preview(LIA, [operation]))).toEqual({ status: 404, code: "missing" });
    }
  });

  it("is asked again where it is written", async () => {
    const { service, add, seen, ANA, editors, ana, only } = fixture();
    await add();
    const operation = { op: "turn_trigger", ...seen(), on: true, mandate: WRITES }, { mark } = await service.preview(ANA, [operation]);
    editors.delete(ana);
    expect(await refused(service.apply(ANA, [operation], mark))).toMatchObject({ status: 403 });
    expect(only().enabled).toBe(false);
  });

  it("does not turn on, change or take one of a bot they do not edit, and may still stop it", async () => {
    const { service, yes, add, seen, BRUNO, bruno, editors, triggers, channel } = fixture();
    await add();
    editors.delete(bruno);
    for (const operation of [{ op: "turn_trigger", ...seen(), on: true }, { op: "change_trigger", ...seen(), patch: { name: "x" } }, { op: "take_trigger", ...seen() }]) expect(await refused(service.preview(BRUNO, [operation]))).toEqual({ status: 403, code: "denied" });
    await yes(BRUNO, { op: "remove_trigger", ...seen() });
    expect(triggers.forChannel(channel)).toEqual([]);
  });
});

describe("a preview", () => {
  it("keeps nothing, tells nobody, and touches no mandate or waiting work", async () => {
    const { service, add, seen, link, ANA, BRUNO, stored, changed, cancelled, mandates, yes } = fixture();
    await add();
    await yes(ANA, { op: "turn_trigger", ...seen(), on: true, mandate: WRITES });
    const before = stored(), calls = changed.mock.calls.length;
    cancelled.length = 0;
    await service.preview(ANA, [{ op: "add_trigger", link, trigger: DOWN }]);
    await service.preview(BRUNO, [{ op: "change_trigger", ...seen(), patch: { instructions: "Other" } }]);
    await service.preview(BRUNO, [{ op: "take_trigger", ...seen(), mandate: WRITES }]);
    await service.preview(ANA, [{ op: "turn_trigger", ...seen(), on: false }]);
    await service.preview(ANA, [{ op: "remove_trigger", ...seen() }]);
    expect([stored(), changed.mock.calls.length, cancelled, mandates.size]).toEqual([before, calls, [], 1]);
  });

  it("asks no yes for what is born off or stops, and one for what makes a bot work or takes something away", async () => {
    const { service, add, seen, link, ANA, BRUNO, yes } = fixture();
    const asks = async (operation: object, who = ANA) => (await service.preview(who, [operation])).confirm;
    expect(await asks({ op: "add_trigger", link, trigger: DOWN })).toBe(false);
    await add();
    expect(await asks({ op: "change_trigger", ...seen(), patch: { instructions: "Other" } }), "it is off").toBe(false);
    expect(await asks({ op: "turn_trigger", ...seen(), on: true })).toBe(true);
    await yes(ANA, { op: "turn_trigger", ...seen(), on: true });
    expect(await asks({ op: "change_trigger", ...seen(), patch: { instructions: "Other" } })).toBe(true);
    expect(await asks({ op: "change_trigger", ...seen(), patch: { name: "Other" } })).toBe(false);
    expect(await asks({ op: "take_trigger", ...seen() }, BRUNO)).toBe(true);
    expect(await asks({ op: "turn_trigger", ...seen(), on: false })).toBe(false);
    expect(await asks({ op: "remove_trigger", ...seen() })).toBe(true);
  });

  it("says what it may do alone when it goes on", async () => {
    const { service, add, seen, ANA } = fixture();
    await add();
    const shown = async (mandate?: Mandate) => (await service.preview(ANA, [{ op: "turn_trigger", ...seen(), on: true, ...(mandate ? { mandate } : {}) }])).shown.join(" ");
    expect(await shown()).toContain("only read and reply");
    expect(await shown(WRITES)).toContain("save and change");
    expect(await shown({ ...WRITES, overrides: [{ tool: "x", cls: "read" }] }), "each part of it").toContain("1");
  });
});

describe("what it may do alone", () => {
  it("is what the yes was to, also when it changed right before it was written", async () => {
    const { service, add, seen, ANA, ana, between, mandates, only } = fixture(), { id } = await add(), operation = { op: "turn_trigger", ...seen(), on: true };
    const { mark } = await service.preview(ANA, [operation]);
    between.looks = () => mandates.set(id, { mandate: { ...WRITES, classes: ["delete"] }, by: personKeyOf(ana) });
    expect(await refused(service.apply(ANA, [operation], mark))).toEqual({ status: 409, code: "changed" });
    expect(only().enabled).toBe(false);
  });

  it("is written before it is on: when that fails, it stays off", async () => {
    const { add, seen, ANA, yes, failing, only, mandates, ana } = fixture();
    await add();
    failing.give = true;
    await expect(yes(ANA, { op: "turn_trigger", ...seen(), on: true, mandate: WRITES })).rejects.toThrow("disk");
    expect([only().enabled, mandates.size]).toEqual([false, 0]);
    failing.give = false;
    await yes(ANA, { op: "turn_trigger", ...seen(), on: true, mandate: WRITES });
    expect([only().enabled, mandates.get(only().id)]).toEqual([true, { mandate: WRITES, by: personKeyOf(ana) }]);
  });

  it("stays when who answers for it changes what it does, and goes when it changes hands", async () => {
    const { db, add, seen, ANA, BRUNO, bruno, yes, only, mandates, cancelled } = fixture();
    await add();
    await yes(ANA, { op: "turn_trigger", ...seen(), on: true, mandate: WRITES });
    await yes(ANA, { op: "change_trigger", ...seen(), patch: { instructions: "Other" } });
    expect(mandates.size).toBe(1);
    await yes(BRUNO, { op: "change_trigger", ...seen(), patch: { instructions: "Mine" } });
    expect([only().responsible, mandates.size, cancelled]).toEqual([bruno, 0, [only().id]]);
    expect(db.prepare("SELECT count(*) AS many FROM audit WHERE event = 'agents.mandate-changed'").get()!.many, "that it went").toBe(1);
  });

  it("comes with taking it over, and is of who took it", async () => {
    const { add, seen, ANA, BRUNO, bruno, yes, only, mandates } = fixture();
    await add();
    await yes(ANA, { op: "turn_trigger", ...seen(), on: true, mandate: { ...WRITES, classes: ["delete"] } });
    await yes(BRUNO, { op: "take_trigger", ...seen(), mandate: WRITES });
    expect([only().responsible, mandates.get(only().id)]).toEqual([bruno, { mandate: WRITES, by: personKeyOf(bruno) }]);
  });

  it("is not given by someone who does not answer for it", async () => {
    const { service, add, seen, BRUNO, mandates } = fixture();
    await add();
    expect(await refused(service.preview(BRUNO, [{ op: "turn_trigger", ...seen(), on: true, mandate: WRITES }]))).toEqual({ status: 403, code: "mandate" });
    expect(mandates.size).toBe(0);
  });
});

describe("the history", () => {
  it("holds ids and names of fields, and none of its text", async () => {
    const { db, add, seen, ANA, yes, group, only } = fixture();
    await add(ANA, { ...WORD, groups: [group()] });
    await yes(ANA, { op: "change_trigger", ...seen(), patch: { words: ["PLANTED other"], instructions: "PLANTED more", name: "PLANTED too" } });
    const { id } = only();
    await yes(ANA, { op: "remove_trigger", ...seen() });
    const rows = db.prepare("SELECT operations, undo, touched FROM org_changes ORDER BY rowid").all();
    expect(rows).toHaveLength(3);
    expect(JSON.stringify([rows, db.prepare("SELECT * FROM audit").all()])).not.toContain("PLANTED");
    expect(JSON.parse(String(rows[1]!.operations))).toEqual([{ op: "change_trigger", trigger: id, changed: ["name", "words", "instructions"] }]);
    expect(rows.map(({ touched }) => JSON.parse(String(touched)))).toEqual([1, 2, null].map((after) => [{ key: `channel-trigger:${id}`, after }]));
  });
});

describe("undoing", () => {
  it("the creation takes it away", async () => {
    const { service, add, ANA, triggers, channel } = fixture(), { change } = await add();
    await service.undo(ANA, change!);
    expect(triggers.forChannel(channel)).toEqual([]);
  });

  it("the removal makes it again, off and with no mandate", async () => {
    const { service, add, seen, ANA, yes, only, mandates, group } = fixture();
    await add(ANA, { ...WORD, groups: [group()], perPerson: 5 });
    await yes(ANA, { op: "turn_trigger", ...seen(), on: true, mandate: WRITES });
    const { change, undoable } = await yes(ANA, { op: "remove_trigger", ...seen() });
    expect([undoable, mandates.size]).toEqual([true, 0]);
    await service.undo(ANA, change!);
    expect(only()).toMatchObject({ ...WORD, groups: ["cv_g"], perPerson: 5, enabled: false });
    expect(mandates.size).toBe(0);
  });

  it("a change puts the text back, while nobody changed it since", async () => {
    const { service, add, seen, ANA, yes, only } = fixture();
    await add();
    const first = await yes(ANA, { op: "change_trigger", ...seen(), patch: { instructions: "Other", name: "Other" } });
    await service.undo(ANA, first.change!);
    expect(only()).toMatchObject({ name: "Fell", instructions: DOWN.instructions });
    const second = await yes(ANA, { op: "change_trigger", ...seen(), patch: { name: "A" } });
    await yes(ANA, { op: "change_trigger", ...seen(), patch: { name: "B" } });
    expect(await refused(service.undo(ANA, second.change!))).toEqual({ status: 409, code: "stale" });
  });

  it("turning on turns it off, and turning off turns it on again", async () => {
    const { service, add, seen, ANA, yes, only, mandates } = fixture();
    await add();
    const on = await yes(ANA, { op: "turn_trigger", ...seen(), on: true, mandate: WRITES });
    await service.undo(ANA, on.change!);
    expect(only().enabled).toBe(false);
    await yes(ANA, { op: "turn_trigger", ...seen(), on: true });
    const off = await yes(ANA, { op: "turn_trigger", ...seen(), on: false });
    await service.undo(ANA, off.change!);
    expect([only().enabled, mandates.size]).toEqual([true, 1]);
  });

  it("says it is gone once the server no longer has the text", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { service, add, seen, ANA, LIA, yes } = fixture();
    await add();
    const { change } = await yes(ANA, { op: "remove_trigger", ...seen() });
    vi.setSystemTime(Date.now() + 24 * 60 * 60_000 + 1);
    expect(await refused(service.previewUndo(ANA, change!))).toEqual({ status: 409, code: "gone" });
    expect(await refused(service.previewUndo(LIA, change!)), "and that is not said to who may not").toEqual({ status: 404, code: "missing" });
  });

  it("says it is gone after a restart, of a removal and of a change, and never logs the text", async () => {
    const logged = (["log", "warn", "error", "info", "debug"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    const { start, add, seen, ANA, yes, only, triggers, channel } = fixture();
    await add();
    const changed = await yes(ANA, { op: "change_trigger", ...seen(), patch: { instructions: "PLANTED more" } });
    expect(await refused(start().undo(ANA, changed.change!))).toEqual({ status: 409, code: "gone" });
    expect(only().instructions, "as it was").toBe("PLANTED more");
    const removed = await yes(ANA, { op: "remove_trigger", ...seen() });
    expect(await refused(start().undo(ANA, removed.change!))).toEqual({ status: 409, code: "gone" });
    expect(triggers.forChannel(channel)).toEqual([]);
    expect(JSON.stringify(logged.map(({ mock }) => mock.calls))).not.toContain("PLANTED");
  });

  it("is not for who does not see the channel", async () => {
    const { service, add, seen, ANA, LIA, yes } = fixture();
    await add();
    const { change } = await yes(ANA, { op: "remove_trigger", ...seen() });
    expect(await refused(service.undo(LIA, change!))).toEqual({ status: 404, code: "missing" });
  });
});

describe("one that changed meanwhile", () => {
  it("is refused, and nothing changed leaves no line", async () => {
    const { service, add, seen, ANA, yes, db } = fixture();
    await add();
    const old = seen();
    await yes(ANA, { op: "change_trigger", ...old, patch: { name: "Other" } });
    expect(await refused(service.preview(ANA, [{ op: "remove_trigger", ...old }]))).toEqual({ status: 409, code: "stale" });
    expect(await yes(ANA, { op: "change_trigger", ...seen(), patch: { name: "Other" } })).toEqual({ change: null, undoable: false });
    expect(db.prepare("SELECT count(*) AS many FROM org_changes").get()!.many).toBe(2);
  });
});

describe("what turning on a trigger of a group says first (spec 2026-12-27-99, section 5)", () => {
  const SPEAKS: Mandate = { classes: ["send-pay"], native: "refused", outside: "refuse" };
  const shownFor = async (mandate: Mandate, { mode = "follows" as "follows" | "acts", marked = false } = {}) => {
    const made = fixture(), { service, add, seen, ANA, ana } = made;
    const group = made.group();
    if (mode === "acts") made.groups.change(ana, group, made.groups.group(group)!.revision, { mode });
    made.marked.on = marked;
    await add(ANA, { ...WORD, groups: [group] });
    return (await service.preview(ANA, [{ op: "turn_trigger", ...seen(), on: true, mandate }])).shown.join("\n");
  };

  it("says what it works without, and names the groups where no connection is marked for the bot", async () => {
    const shown = await shownFor(WRITES);
    expect(shown).toContain("without files");
    expect(shown).toContain("The site");
    expect(await shownFor(WRITES, { marked: true })).not.toContain("The site");
  });

  it("says it may speak there, and show what it was told, only where it may", async () => {
    expect(await shownFor(SPEAKS, { mode: "acts" })).toContain("may show there");
    expect(await shownFor(SPEAKS)).not.toContain("may show there");
    expect(await shownFor(WRITES, { mode: "acts" })).not.toContain("may show there");
  });

  it("says that commands do nothing there, when its mandate frees them", async () => {
    expect(await shownFor({ ...WRITES, native: "free" })).toContain("commands");
    expect(await shownFor(WRITES)).not.toContain("do not apply");
  });

  it("says none of it for a channel that falls", async () => {
    const { service, add, seen, ANA } = fixture();
    await add();
    expect((await service.preview(ANA, [{ op: "turn_trigger", ...seen(), on: true, mandate: { ...SPEAKS, native: "free" } }])).shown.join("\n")).not.toContain("without files");
  });

  it("says, for a channel that falls, that the bot cannot pass it on or that nobody reads what it does, only when so", async () => {
    const made = fixture(), { service, add, seen, ANA } = made;
    await add();
    const shown = async () => (await service.preview(ANA, [{ op: "turn_trigger", ...seen(), on: true, mandate: WRITES }])).shown.join("\n");
    expect(await shown()).not.toContain("Work between bots");
    expect(await shown()).not.toContain("can't be read");
    made.has.teamwork = false;
    expect(await shown()).toContain("Quotes does not have the “Work between bots” connection");
    made.has.read = false;
    expect(await shown()).toContain("can't be read");
  });
});
