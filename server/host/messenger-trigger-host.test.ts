import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createMessengerGroups } from "../identity/messenger-groups.ts";
import { createMessengerTriggers } from "../identity/messenger-triggers.ts";
import { createMessengers } from "../identity/messengers.ts";
import { createOrg } from "../identity/org.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { openMessengers } from "../messengers/db.ts";
import { createTriggerEvents } from "../messengers/trigger-events.ts";
import { createTriggerHost } from "./messenger-trigger-host.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0).toReversed()) close(); });

function fixture({ speech, mandate, gone }: { speech?: Parameters<typeof createTriggerHost>[0]["speech"]; mandate?: { classes: string[]; native: string }; gone?: true } = {}) {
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
    store, triggers, messengers, authority: { register() {}, check: () => undefined, claim: () => undefined, removed() {} } as never, audit() {}, mandates: { get: () => mandate as never, check() {}, give() {} },
    edits: (person) => person === ana, work: { lines: { registry: () => ({ lineOfThread: () => line, lineAt: (key: { source: string; ref: string }) => (key.source === line.source && key.ref === line.ref ? line : null) }) } } as never, speech, notice: { out() {}, over() {} }, news: {} as never, people: {} as never, personName: (person) => (person === ana && !gone ? "Ana" : null), groupName: () => "The site",
  });
  return { ana, rui, id, link, store, triggers, groups, host, line };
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

describe("what the work of a trigger says in its group", () => {
  function worked(speech: Parameters<typeof createTriggerHost>[0]["speech"], mandate?: { classes: string[]; native: string }) {
    const made = fixture({ speech, mandate }), { ana, link, triggers, store, host } = made;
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

  it("is marked by commands in the mandate and by an engine nobody said has nothing of its own, and by a closed route", async () => {
    for (const [speech, mandate, mark] of [[{ ownTools: () => false }, { ...QUIET, native: "free" }, "command"], [undefined, QUIET, "engine"]] as const) {
      const made = worked(speech, mandate);
      made.say();
      expect(made.saw()).toBe(mark);
    }
    const made = worked({ ownTools: () => false }, QUIET);
    expect([await made.sees(), made.saw()]).toEqual([true, "route"]);
  });
});
