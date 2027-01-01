import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createMessengerGroups } from "../identity/messenger-groups.ts";
import { createMessengerTriggers } from "../identity/messenger-triggers.ts";
import { createMessengers } from "../identity/messengers.ts";
import { createOrg } from "../identity/org.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { openMessengers } from "../messengers/db.ts";
import { createTriggerEvents } from "../messengers/trigger-events.ts";
import { personKeyOf } from "../person-key.ts";
import { createTriggerHost } from "./messenger-trigger-host.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0).toReversed()) close(); });

function fixture({ singleLine, speech, mandate, confines = true, mandateOf, may, gone }: { singleLine?: () => boolean; may?: { blocked: boolean; noEdit?: boolean }; mandateOf?: Parameters<typeof createTriggerHost>[0]["mandate"]; speech?: Parameters<typeof createTriggerHost>[0]["speech"]; mandate?: { classes: string[]; native: string }; confines?: boolean; gone?: true } = {}) {
  const engine = { confines };
  const { db, close } = temporaryIdentity(), dir = mkdtempSync(join(tmpdir(), "dmz-trigger-host-")), store = openMessengers(dir);
  closes.push(close, () => { rmSync(dir, { recursive: true, force: true }); }, () => { store.db.close(); });
  const [ana, rui] = ["ana@acme.test", "rui@acme.test"].map((email) => activePerson(db, email, "admin").id) as [string, string];
  const messengers = createMessengers(db, createOrg(db).read), groups = createMessengerGroups(db, messengers), triggers = createMessengerTriggers(db, messengers, groups);
  messengers.judgeWith({ bot: () => ({ name: "Quotes", owner: null, own: false }), ownBotOf: () => null, gaps: () => ({}) });
  const { id } = messengers.add(ana, { kind: "simulated", name: "Front", place: { at: "company" }, default: { bot: "quotes" } }), link = messengers.linksOf(id)[0]!.id;
  messengers.changeLink(ana, id, messengers.channel(id)!.revision, link, { permissions: ["reply-direct", "groups"] });
  messengers.change(ana, id, messengers.channel(id)!.revision, { on: true });
  groups.judgeWith({ channelOf: () => id, wholeReads: () => true, confines: () => true, connects: () => false, lapsed: () => undefined });
  groups.activate(ana, "g", groups.group("g")?.revision ?? 0, { mode: "follows", bots: ["quotes"], tools: [] });
  const line = { id: "line-1", origin: "group" as const, source: "", ref: "" };
  const host = createTriggerHost({
    store, triggers, messengers, singleLine, authority: { register() {}, check: () => (may?.blocked ? "no-author" : undefined), claim: () => undefined, removed() {} } as never, audit() {}, mandates: { get: () => mandate as never, check() {}, give() {} },
    edits: (person) => person === ana && !may?.noEdit, confines: () => engine.confines, mandate: mandateOf, work: { lines: { registry: () => ({ lineOfThread: () => line, lineAt: (key: { source: string; ref: string }) => (key.source === line.source && key.ref === line.ref ? line : null) }) }, store: { botByThread: () => ({ id: "quotes" }), taskByThread: () => ({ creationKey: "messenger-trigger:one" }) } } as never, speech, notice: { out() {}, over() {} }, news: {} as never, people: {} as never, personName: (person) => (person === ana && !gone ? "Ana" : null), groupName: () => "The site",
  });
  return { ana, rui, id, link, store, triggers, groups, host, line, engine };
}

describe("what is read of a trigger", () => {
  // Security: the name of who answers goes only to who sees that person; the answer says there is one, and nothing of whom.
  it("names who answers to who sees them, says there is someone to who does not, and nothing once they are gone", () => {
    const { ana, rui, link, triggers, host } = fixture();
    triggers.add(ana, link, { kind: "word", name: "Leaks", groups: ["g"], words: ["leak"], instructions: "Open a ticket." });
    const asked: string[] = [], read = (sees?: (person: string) => boolean) => host.viewsOf(link, { id: rui, manages: true, sees })[0]!;
    expect(read(() => true)).toMatchObject({ responsible: "Ana" });
    expect(read(() => true)).not.toHaveProperty("hiddenResponsible");
    for (const sees of [(person: string) => (asked.push(person), false), undefined]) {
      expect(read(sees)).toMatchObject({ responsible: null, hiddenResponsible: true });
      expect(JSON.stringify(read(sees))).not.toContain(ana);
    }
    expect(asked[0]).toBe(ana);
    const gone = fixture({ gone: true });
    gone.triggers.add(gone.ana, gone.link, { kind: "word", name: "Leaks", groups: ["g"], words: ["leak"], instructions: "Open a ticket." });
    for (const sees of [() => true, () => false]) {
      const one = gone.host.viewsOf(gone.link, { id: gone.rui, manages: true, sees })[0]!;
      expect(one.responsible).toBeNull();
      expect(one).not.toHaveProperty("hiddenResponsible");
    }
  });

  it("has its words, what it is told and its group's name for who manages the channel alone", () => {
    const { ana, rui, link, triggers, host } = fixture();
    const { id } = triggers.add(ana, link, { kind: "word", name: "Leaks", groups: ["g"], words: ["leak"], instructions: "Open a ticket." });
    const common = { id, kind: "word", name: "Leaks", perPerson: 3, perGroup: 20, state: "off", responsible: "Ana", day: 0, dropped: 0, revision: 1 };
    expect(host.viewsOf(link, { id: ana, manages: true, sees: () => true })).toEqual([{ ...common, words: ["leak"], instructions: "Open a ticket.", groups: [{ id: "g", name: "The site" }], can: { change: true, stop: true } }]);
    expect(host.viewsOf(link, { id: rui, manages: true })[0]!.can, "who does not edit the bot").toEqual({ change: false, stop: true });
    expect(host.viewsOf(link, { id: ana, manages: false, sees: () => true })).toEqual([{ ...common, groups: [{ id: "g", name: null }], can: { change: false, stop: false } }]);
    expect(host.viewsOf("another", { id: ana, manages: true })).toEqual([]);
  });

  it("says that one of a group waits, since what is said there cannot be deleted in time yet", () => {
    const { ana, link, triggers, host } = fixture();
    const { id } = triggers.add(ana, link, { kind: "newcomer", name: "Hello", groups: ["g"], instructions: "Note who came." });
    expect(() => triggers.turn(ana, id, 1, true)).toThrow();
    expect(host.viewsOf(link, { id: ana, manages: true })[0]).toMatchObject({ state: "off" });
  });

  it("turns one of a group on only with the single line, without which what was said could not all be deleted", () => {
    let on = false;
    const { ana, link, triggers, host } = fixture({ singleLine: () => on });
    const { id } = triggers.add(ana, link, { kind: "newcomer", name: "Hello", groups: ["g"], instructions: "Note who came." });
    expect(() => triggers.turn(ana, id, 1, true)).toThrow(expect.objectContaining({ code: "expiry" }));
    on = true;
    triggers.turn(ana, id, 1, true);
    expect(host.viewsOf(link, { id: ana, manages: true })[0]).toMatchObject({ state: "on" });
    on = false;
    expect(host.viewsOf(link, { id: ana, manages: true })[0]).toMatchObject({ state: "waiting", why: "expiry" });
  });

  it("goes on waiting for a group once the group it watched was deleted, and lets go of what waited there", () => {
    const { ana, link, triggers, groups, host, store } = fixture({ singleLine: () => true });
    const { id } = triggers.add(ana, link, { kind: "newcomer", name: "Hello", groups: ["g"], instructions: "Note who came." });
    triggers.turn(ana, id, 1, true);
    store.transaction(() => createTriggerEvents({ store, ruleOf: triggers.byId }).add(id, "g", { id: "m1", sender: "x", at: Date.now(), content: {} }));
    host.forgetPlace("g");
    groups.forget(ana, "g");
    expect(store.db.prepare("SELECT count(*) AS n FROM trigger_events").get()!.n).toBe(0);
    expect(host.viewsOf(link, { id: ana, manages: true })).toMatchObject([{ state: "waiting", groups: [] }]);
  });

  it("counts what it took in the last day, and what came past its brake", () => {
    const { ana, id, link, store, triggers, host } = fixture(), made = triggers.add(ana, link, { kind: "down", name: "Fell", instructions: "Look." });
    let now = Date.now() - 25 * 3_600_000;
    const events = createTriggerEvents({ store, ruleOf: () => ({ kind: "word", perPerson: 1, perGroup: 20 }), now: () => now }), add = (one: string) => store.transaction(() => events.add(made.id, id, { id: one, sender: "x", at: now, content: { is: "fell", why: "down" } }));
    add("old");
    now = Date.now();
    expect([add("one"), add("two")]).toEqual(["kept", "dropped"]);
    expect(host.viewsOf(link, { id: ana, manages: true })).toMatchObject([{ day: 1, dropped: 1 }]);
  });
});

describe("who reads the conversation of the work about a channel that fell", () => {
  it("is who answers for it, on the web, while their authority holds and they edit the bot, and nobody else", () => {
    const may = { blocked: false, noEdit: false }, { ana, rui, link, triggers, host, line } = fixture({ may });
    const { id } = triggers.add(ana, link, { kind: "down", name: "Fell", instructions: "Look." });
    triggers.turn(ana, id, 1, true);
    const down = { origin: "group", source: `messenger-trigger:down:${id}` }, reads = (who: string, of = down) => host.readsDown({ ...line, ...of } as never, personKeyOf(who));
    expect(reads(ana)).toBe(true);
    expect(reads(rui), "another person").toBe(false);
    expect(reads(ana, { origin: "group", source: `messenger-trigger:${id}` }), "a line of a group").toBe(false);
    expect(reads(ana, { origin: "contact", source: down.source }), "another origin").toBe(false);
    may.noEdit = true;
    expect(reads(ana), "who edits the bot no more").toBe(false);
    may.noEdit = false;
    may.blocked = true;
    expect(reads(ana), "their authority no longer holds").toBe(false);
  });
});

describe("what the work of a trigger says in its group", () => {
  function worked(speech: Parameters<typeof createTriggerHost>[0]["speech"], mandate?: { classes: string[]; native: string }, confines = true) {
    const made = fixture({ speech, mandate, confines }), { ana, link, triggers, store, host } = made;
    const { id } = triggers.add(ana, link, { kind: "newcomer", name: "Hello", groups: ["g"], instructions: "Note who came." });
    made.line.source = `messenger-trigger:${id}`;
    made.line.ref = store.refOf("trigger-line", "g");
    const turn = { botId: "quotes", threadId: "t", generation: "g1" }, saw = () => store.db.prepare("SELECT saw FROM trigger_lines").get()?.saw ?? null;
    return { ...made, id, read: () => host.viewsOf(link, { id: made.ana, manages: false })[0]!.silent, say: () => host.say(turn, "Welcome."), sees: () => host.lineReach(turn, "POST", "/api/internal/coordinate-bots", async () => ({})), saw };
  }
  const QUIET = { classes: ["send-pay"], native: "refused" };

  it("is read on the trigger, with when and the kind of what was seen, once its line is marked", async () => {
    const made = worked({ ownTools: () => false }, QUIET);
    expect(made.read()).toBeUndefined();
    await made.sees();
    expect(made.read()).toEqual({ at: expect.any(Number), saw: "route", all: true });
    const { ana, link, groups, triggers } = made;
    groups.activate(ana, "g2", groups.group("g2")?.revision ?? 0, { mode: "follows", bots: ["quotes"], tools: [] });
    triggers.change(ana, made.id, triggers.byId(made.id)!.revision, { groups: ["g", "g2"] });
    expect(made.read(), "another group of it has had no work").toMatchObject({ all: false });
    expect(made.link).toBe(link);
  });

  it("goes to nobody while its trigger does not fire", () => {
    expect(worked({ ownTools: () => false }, QUIET).say()).toEqual({ ok: false, why: "mode" });
  });

  it("stays clean as confined work begins, whatever the bot has elsewhere and the mandate says of commands", () => {
    for (const speech of [undefined, { ownTools: () => true }]) {
      const made = worked(speech, { ...QUIET, native: "free" });
      made.say();
      expect(made.saw()).toBeNull();
    }
  });

  it("is marked by an engine that stopped confining, and by a closed route", async () => {
    const lost = worked(undefined, QUIET);
    lost.engine.confines = false;
    lost.say();
    expect(lost.saw()).toBe("engine");
    const made = worked(undefined, QUIET);
    expect([await made.sees(), made.saw()]).toEqual([true, "route"]);
  });
});

describe("what the confined work of a trigger of a group reaches (spec 2026-12-27-99, section 5)", () => {
  function worked() {
    const asked: object[] = [], may = { blocked: false };
    const made = fixture({ mandate: { classes: ["write"], native: "refused" }, may, mandateOf: (action) => { asked.push(action); return { kind: "allow" }; } });
    const { id } = made.triggers.add(made.ana, made.link, { kind: "newcomer", name: "Hello", groups: ["g"], instructions: "Note who came." });
    made.line.source = `messenger-trigger:${id}`;
    made.line.ref = made.store.refOf("trigger-line", "g");
    return { ...made, asked, may };
  }

  it("is nothing while its trigger does not fire", () => {
    expect(worked().host.groupWork.of("t")).toBeNull();
  });

  it("is its group, for who answers for it, only while they still may run it", () => {
    const { host, triggers, ana, may } = worked();
    vi.spyOn(triggers, "firesAt").mockReturnValue(true);
    expect(host.groupWork.of("t")).toEqual({ group: "g", person: ana });
    may.blocked = true;
    expect(host.groupWork.of("t")).toBeNull();
  });

  it("asks the mandate with the connection as all that names what waits, never what the group wrote", () => {
    const { host, asked } = worked();
    host.groupWork.mandate({ botId: "quotes", threadId: "t", generation: "g1" }, { connection: "crm", tool: "save", cls: "write", args: { note: "PLANTED" } });
    expect(asked).toEqual([expect.objectContaining({ server: "crm", tool: "save", cls: "write", target: "crm" })]);
    expect(String((asked[0] as { target: string }).target)).not.toContain("PLANTED");
  });
});
