import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

import type { MessengerPermission } from "../../shared/messengers.ts";
import { readAudit, verifyAudit } from "./audit.ts";
import { createMessengerGroups, type GroupDecision } from "./messenger-groups.ts";
import { createMessengerTriggers } from "./messenger-triggers.ts";
import { createMessengers, MessengerError } from "./messengers.ts";
import { createOrg } from "./org.ts";
import { activePerson, manualClock, temporaryIdentity } from "./test-fixtures.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0)) close(); });

const DOWN = { kind: "down", name: "Fell", instructions: "Tell the team." } as const;
const word = (...groups: string[]) => ({ kind: "word", name: "Leaks", groups, words: ["leak", "water"] as string[], instructions: "Open a ticket." }) as const;
const newcomer = (...groups: string[]) => ({ kind: "newcomer", name: "Hello", groups, instructions: "Note who came." }) as const;

/** Two channels of the company and one of Lia's own, each with groups; `quotes` follows `g`. */
function fixture() {
  const { db, close } = temporaryIdentity(), clock = manualClock();
  closes.push(close);
  const [admin, second, lia, bo] = [["admin@acme.test", "admin"], ["second@acme.test", "admin"], ["lia@acme.test", "member"], ["bo@acme.test", "member"]].map(([email, profile]) => activePerson(db, email!, profile!).id) as [string, string, string, string];
  const org = createOrg(db), desk = org.createUnit(admin, { name: "Desk" }).id;
  org.setPerson(admin, desk, bo, "responsible");
  const bots: Record<string, { name: string; owner: string | null; own: boolean }> = { quotes: { name: "Quotes", owner: null, own: false }, spare: { name: "Spare", owner: null, own: false }, "of-lia": { name: "Lia's", owner: lia, own: true } };
  const messengers = createMessengers(db, org.read, clock.now);
  messengers.judgeWith({ bot: (id) => bots[id] ?? null, ownBotOf: () => "of-lia", gaps: () => ({}) });
  const at = (channel: string) => messengers.channel(channel)!.revision;
  const linkOf = (channel: string, bot = "quotes") => messengers.linksOf(channel).find(({ to }) => ("bot" in to ? to.bot === bot : bot === "own"))!.id;
  const allow = (channel: string, bot: string, permissions: MessengerPermission[]) => messengers.changeLink(messengers.channel(channel)!.owner ?? admin, channel, at(channel), linkOf(channel, bot), { permissions });
  const add = (by: string, input: Parameters<typeof messengers.add>[1]) => { const { id } = messengers.add(by, input); messengers.change(by, id, at(id), { on: true }); return id; };
  const main = add(admin, { kind: "simulated", name: "Front desk +55 11 91234-5678", place: { at: "unit", id: desk }, default: { bot: "quotes" } });
  const other = add(admin, { kind: "simulated", name: "Back door", place: { at: "company" }, default: { bot: "quotes" } });
  const own = add(lia, { kind: "simulated", name: "Mine", place: { at: "bot", id: "of-lia" } });
  messengers.link(admin, main, at(main), { bot: "spare" });
  messengers.link(admin, main, at(main), { own: true });
  for (const [channel, bot] of [[main, "quotes"], [main, "spare"], [other, "quotes"], [own, "of-lia"]] as const) allow(channel, bot, ["reply-direct", "groups"]);

  const channels: Record<string, string> = { g: main, g2: main, called: main, fresh: main, o: other, p: own };
  const groups = createMessengerGroups(db, messengers, clock.now);
  groups.judgeWith({ channelOf: (group) => channels[group] ?? null, wholeReads: () => true, confines: () => true, connects: () => false, lapsed: () => undefined });
  const decide = (by: string, group: string, decision: Partial<GroupDecision> = {}) => groups.activate(by, group, groups.group(group)!.revision, { mode: "follows", bots: ["quotes"], tools: [], ...decision });
  decide(admin, "g"); decide(admin, "g2", { mode: "acts" }); decide(admin, "called", { mode: "called", bots: ["quotes", "spare"] }); decide(admin, "o"); decide(lia, "p", { bots: ["of-lia"] });

  const edits = new Set([`${admin} quotes`, `${second} quotes`, `${admin} spare`, `${lia} of-lia`, `${bo} quotes`]), expiry = { on: true }, confining = { on: true as boolean | null };
  const triggers = createMessengerTriggers(db, messengers, groups, clock.now);
  const facts = { edits: (person: string, bot: string) => edits.has(`${person} ${bot}`), expires: () => expiry.on, confines: () => { if (confining.on === null) throw new Error("unread"); return confining.on; } };
  triggers.judgeWith(facts);
  const audited = () => readAudit(db, { limit: 200 }).events.filter(({ event }) => event.startsWith("agents.messenger-trigger-")).reverse();
  return { db, clock, admin, second, lia, bo, bots, messengers, groups, triggers, main, other, own, at, linkOf, allow, edits, expiry, confining, audited, facts };
}
const refusal = (work: () => unknown): [number, string] | "done" => {
  try { work(); } catch (error) { if (error instanceof MessengerError) return [error.status, error.code]; throw error; }
  return "done";
};
const rows = (db: DatabaseSync) => JSON.stringify(["messenger_triggers", "messenger_trigger_groups", "audit"].map((table) => db.prepare(`SELECT * FROM ${table}`).all()));

describe("a new trigger", () => {
  it("is off, answered for by who made it, and found by its link, its groups and its channel", () => {
    const { triggers, admin, main, linkOf } = fixture(), link = linkOf(main);
    const made = triggers.add(admin, link, word("g", "g2")), fell = triggers.add(admin, link, DOWN);
    expect(made).toMatchObject({ link, channel: main, bot: "quotes", kind: "word", name: "Leaks", groups: ["g", "g2"], words: ["leak", "water"], perPerson: 3, perGroup: 20, instructions: "Open a ticket.", responsible: admin, enabled: false, pausedReason: null, revision: 1 });
    expect(fell).toMatchObject({ kind: "down", groups: [], words: [], perPerson: null, perGroup: null });
    expect(triggers.byId(made.id)).toEqual(made);
    expect(triggers.of(link)).toEqual([made, fell]);
    expect([triggers.forGroup("g"), triggers.forGroup("called"), triggers.forChannel(main).length, triggers.forChannel("nowhere")]).toEqual([[made], [], 2, []]);
    expect(triggers.standingOf(made.id)).toEqual({ is: "off" });
    expect([triggers.byId("nowhere"), triggers.standingOf("nowhere")]).toEqual([null, null]);
  });

  it("takes managing the channel and editing the bot, and not the permission for webhooks", () => {
    const { triggers, admin, second, bo, lia, main, own, linkOf, edits, db } = fixture(), link = linkOf(main);
    db.prepare("DELETE FROM profile_permissions WHERE permission = 'webhooks.create'").run();
    expect(refusal(() => triggers.add(admin, link, DOWN))).toBe("done");
    const before = rows(db);
    expect(refusal(() => triggers.add(bo, link, DOWN)), "edits the bot and only sees the channel").toEqual([403, "denied"]);
    edits.delete(`${second} quotes`);
    expect(refusal(() => triggers.add(second, link, DOWN)), "manages the channel and does not edit the bot").toEqual([403, "denied"]);
    expect(refusal(() => triggers.add(lia, link, DOWN)), "sees neither").toEqual([404, "missing"]);
    expect(refusal(() => triggers.add(admin, "nowhere", DOWN))).toEqual([404, "missing"]);
    edits.add(`${admin} of-lia`);
    expect(refusal(() => triggers.add(admin, linkOf(own, "of-lia"), DOWN)), "someone's own channel, to who manages all the others").toEqual([404, "missing"]);
    expect(rows(db)).toBe(before);
    expect(refusal(() => triggers.add(lia, linkOf(own, "of-lia"), DOWN))).toBe("done");
    db.prepare("DELETE FROM profile_permissions WHERE permission = 'connections.own'").run();
    expect(refusal(() => triggers.add(lia, linkOf(own, "of-lia"), DOWN))).toEqual([403, "denied"]);
  });

  it("is refused to everyone until the server says what it knows", () => {
    const { db, messengers, groups, admin, main, linkOf } = fixture(), triggers = createMessengerTriggers(db, messengers, groups);
    expect(refusal(() => triggers.add(admin, linkOf(main), DOWN))).toEqual([403, "denied"]);
  });

  it("is of one bot, and of groups of its channel that this bot follows", () => {
    const { triggers, admin, main, linkOf, allow, db } = fixture(), link = linkOf(main), before = rows(db);
    expect(refusal(() => triggers.add(admin, linkOf(main, "own"), DOWN))).toEqual([400, "target"]);
    for (const input of [word, newcomer]) {
      expect(refusal(() => triggers.add(admin, link, input("g", "o"))), "of another channel").toEqual([400, "group"]);
      expect(refusal(() => triggers.add(admin, link, input("nowhere")))).toEqual([400, "group"]);
      expect(refusal(() => triggers.add(admin, link, input("fresh"))), "nobody decided on it").toEqual([409, "follows"]);
      expect(refusal(() => triggers.add(admin, link, input("called"))), "read only when called").toEqual([409, "follows"]);
      expect(refusal(() => triggers.add(admin, linkOf(main, "spare"), input("g"))), "another bot follows it").toEqual([409, "follows"]);
    }
    expect(refusal(() => triggers.add(admin, link, { ...word("g"), words: [] }))).toEqual([400, "trigger"]);
    expect(rows(db)).toBe(before);
    allow(main, "quotes", ["reply-direct"]);
    expect(refusal(() => triggers.add(admin, link, word("g")))).toEqual([400, "groups"]);
    expect(refusal(() => triggers.add(admin, link, DOWN))).toBe("done");
  });
});

describe("turning one on", () => {
  it("is refused for what a group says while that would outlast its term, and not for a channel that falls", () => {
    const { triggers, admin, main, linkOf, expiry } = fixture(), link = linkOf(main);
    const made = [word("g"), newcomer("g"), DOWN].map((input) => triggers.add(admin, link, input));
    expiry.on = false;
    expect(made.map(({ id }) => refusal(() => triggers.turn(admin, id, 1, true)))).toEqual([[409, "expiry"], [409, "expiry"], "done"]);
    expiry.on = true;
    expect(triggers.turn(admin, made[0]!.id, 1, true)).toMatchObject({ enabled: true, revision: 2 });
    expect(triggers.standingOf(made[0]!.id)).toEqual({ is: "on" });
    expiry.on = false;
    expect(triggers.standingOf(made[0]!.id), "one that was on when it stopped being so").toEqual({ is: "waiting", why: "expiry" });
  });

  it("takes the revision they saw, and the same rights as making it; turning it off takes the channel alone", () => {
    const { triggers, admin, second, bo, main, linkOf, edits } = fixture(), { id } = triggers.add(admin, linkOf(main), DOWN);
    expect(refusal(() => triggers.turn(admin, id, 7, true))).toEqual([409, "stale"]);
    expect(refusal(() => triggers.turn(bo, id, 1, true))).toEqual([403, "denied"]);
    edits.delete(`${second} quotes`);
    expect(refusal(() => triggers.turn(second, id, 1, true))).toEqual([403, "denied"]);
    triggers.turn(admin, id, 1, true);
    expect(refusal(() => triggers.turn(bo, id, 2, false))).toEqual([403, "denied"]);
    expect(triggers.turn(second, id, 2, false)).toMatchObject({ enabled: false, responsible: admin });
    expect(triggers.turn(second, id, 3, false), "off already").toMatchObject({ revision: 3 });
    expect(refusal(() => triggers.turn(admin, "nowhere", 1, true))).toEqual([404, "missing"]);
  });
});

describe("whose it is", () => {
  it("is who last changed what it does, and stays with who had it when only the name or the brake changed", () => {
    const { triggers, admin, second, main, linkOf } = fixture(), { id } = triggers.add(admin, linkOf(main), word("g"));
    expect(triggers.change(second, id, 1, { name: "Floods", perPerson: 5, perGroup: 50 })).toMatchObject({ name: "Floods", perPerson: 5, perGroup: 50, responsible: admin, revision: 2 });
    expect(triggers.change(second, id, 2, { name: "Floods" }), "nothing new").toMatchObject({ revision: 2 });
    expect(triggers.change(second, id, 2, { instructions: "Call the plumber." })).toMatchObject({ responsible: second, instructions: "Call the plumber.", revision: 3 });
    expect(triggers.change(admin, id, 3, { words: ["flood"] })).toMatchObject({ responsible: admin, words: ["flood"] });
    expect(triggers.change(second, id, 4, { groups: ["g2"] })).toMatchObject({ responsible: second, groups: ["g2"] });
  });

  it("is who takes it over, and one that was paused is then off, for them to turn on", () => {
    const { triggers, admin, second, bo, main, linkOf } = fixture(), { id } = triggers.add(admin, linkOf(main), DOWN);
    triggers.turn(admin, id, 1, true);
    triggers.pause(id, "author-lacks-permission");
    expect(triggers.standingOf(id)).toEqual({ is: "paused", why: "author-lacks-permission" });
    expect(refusal(() => triggers.take(bo, id, 3))).toEqual([403, "denied"]);
    expect(triggers.take(second, id, 3)).toMatchObject({ responsible: second, pausedReason: null, enabled: false });
    expect(triggers.standingOf(id)).toEqual({ is: "off" });
  });

  it("is who turns on one that was paused for its responsible, and comes back alone only from that pause", () => {
    const { triggers, admin, second, main, linkOf } = fixture(), { id } = triggers.add(admin, linkOf(main), DOWN);
    triggers.resume(id);
    expect(triggers.standingOf(id), "off by a person").toEqual({ is: "off" });
    triggers.turn(admin, id, 1, true);
    triggers.pause(id, "author-inactive");
    triggers.resume(id);
    expect(triggers.byId(id)).toMatchObject({ enabled: true, pausedReason: null, responsible: admin });
    triggers.pause(id, "author-inactive");
    expect(triggers.turn(second, id, triggers.byId(id)!.revision, true)).toMatchObject({ enabled: true, pausedReason: null, responsible: second });
    triggers.pause(id, "author-inactive");
    triggers.turn(second, id, triggers.byId(id)!.revision, false);
    triggers.resume(id);
    expect(triggers.standingOf(id), "turned off while it was paused").toEqual({ is: "off" });
  });
});

describe("whoever manages the channel without editing the bot", () => {
  /** On, off by a person, or paused for who answers for it; `second` manages its channel and does not edit its bot. */
  const seenBySecond = (state: "on" | "off" | "paused") => {
    const made = fixture(), { triggers, admin, second, main, linkOf, edits } = made, { id } = triggers.add(admin, linkOf(main), word("g"));
    if (state !== "off") triggers.turn(admin, id, 1, true);
    if (state === "paused") triggers.pause(id, "author-inactive");
    edits.delete(`${second} quotes`);
    return { ...made, id, revision: triggers.byId(id)!.revision };
  };

  it.each(["on", "off", "paused"] as const)("does not make, change, turn on or take one that is %s, and nothing is written", (state) => {
    const { triggers, second, main, linkOf, id, revision, db } = seenBySecond(state), before = rows(db);
    const tried: Record<string, () => unknown> = {
      add: () => triggers.add(second, linkOf(main), DOWN),
      name: () => triggers.change(second, id, revision, { name: "x" }),
      brake: () => triggers.change(second, id, revision, { perPerson: 5 }),
      instructions: () => triggers.change(second, id, revision, { instructions: "x" }),
      on: () => triggers.turn(second, id, revision, true),
      take: () => triggers.take(second, id, revision),
    };
    for (const [what, work] of Object.entries(tried)) expect(refusal(work), what).toEqual([403, "denied"]);
    expect(rows(db)).toBe(before);
  });

  it.each(["on", "paused"] as const)("turns off one that is %s, which stays with who had it and does not come back alone, and removes it", (state) => {
    const { triggers, admin, second, id, revision, audited } = seenBySecond(state);
    expect(triggers.turn(second, id, revision, false)).toMatchObject({ enabled: false, pausedReason: null, responsible: admin });
    triggers.resume(id);
    expect(triggers.standingOf(id)).toEqual({ is: "off" });
    triggers.remove(second, id, triggers.byId(id)!.revision);
    expect(triggers.byId(id)).toBeNull();
    expect(audited().slice(-2).map(({ actor, event }) => [actor, event])).toEqual([[second, "agents.messenger-trigger-changed"], [second, "agents.messenger-trigger-removed"]]);
  });
});

describe("a change", () => {
  it("keeps the rules of a new one, and never its kind", () => {
    const { triggers, admin, main, linkOf } = fixture(), { id } = triggers.add(admin, linkOf(main), word("g")), before = triggers.byId(id);
    const tried = (patch: object) => refusal(() => triggers.change(admin, id, 1, patch));
    expect([tried({ kind: "newcomer" }), tried({ words: [] }), tried({ perPerson: 21 }), tried({ always: 1 }), tried({ groups: ["o"] }), tried({ groups: ["g", "called"] })])
      .toEqual([[400, "trigger"], [400, "trigger"], [400, "trigger"], [400, "trigger"], [400, "group"], [409, "follows"]]);
    const fell = triggers.add(admin, linkOf(main), DOWN).id, turned = { kind: "newcomer", groups: ["g"] };
    expect(refusal(() => triggers.change(admin, fell, 1, turned)), "whole, as another kind").toEqual([400, "trigger"]);
    expect(refusal(() => triggers.change(admin, id, 9, { name: "x" }))).toEqual([409, "stale"]);
    expect(triggers.byId(id)).toEqual(before);
  });

  it("leaves in the list a group that stopped serving, so that what is not touched is not lost", () => {
    const { triggers, groups, admin, main, linkOf } = fixture(), { id } = triggers.add(admin, linkOf(main), word("g", "g2"));
    groups.stop(admin, "g", groups.group("g")!.revision);
    expect(triggers.change(admin, id, 1, { groups: ["g"] })).toMatchObject({ groups: ["g"] });
  });
});

describe("one that is on waits", () => {
  const on = () => {
    const made = fixture(), { id } = made.triggers.add(made.admin, made.linkOf(made.main), word("g"));
    made.triggers.turn(made.admin, id, 1, true);
    return { ...made, id, standing: () => made.triggers.standingOf(id) };
  };

  it("for its group, for a mode that reads it, for the permission and for the channel, and comes back alone", () => {
    const { groups, admin, main, allow, messengers, at, standing } = on(), revision = () => groups.group("g")!.revision;
    groups.change(admin, "g", revision(), { mode: "called" });
    expect(standing()).toEqual({ is: "waiting", why: "mode" });
    groups.change(admin, "g", revision(), { mode: "acts" });
    expect(standing()).toEqual({ is: "on" });
    groups.change(admin, "g", revision(), { bots: ["spare"] });
    expect(standing(), "another bot follows it").toEqual({ is: "waiting", why: "group" });
    groups.change(admin, "g", revision(), { bots: ["quotes"] });
    groups.stop(admin, "g", revision());
    expect(standing()).toEqual({ is: "waiting", why: "group" });
    groups.activate(admin, "g", revision(), { mode: "follows", bots: ["quotes"], tools: [] });
    expect(standing()).toEqual({ is: "on" });
    allow(main, "quotes", ["reply-direct"]);
    expect(standing()).toEqual({ is: "waiting", why: "permission" });
    allow(main, "quotes", ["reply-direct", "groups"]);
    messengers.change(admin, main, at(main), { on: false });
    expect(standing()).toEqual({ is: "waiting", why: "channel" });
  });

  it("with one group that serves it is on, and with none left it waits", () => {
    const { triggers, groups, admin, db, id, standing } = on();
    triggers.change(admin, id, 2, { groups: ["g", "g2"] });
    groups.stop(admin, "g", groups.group("g")!.revision);
    expect(standing()).toEqual({ is: "on" });
    db.prepare("DELETE FROM messenger_groups").run();
    expect(triggers.byId(id)).toMatchObject({ groups: [], enabled: true });
    expect(standing()).toEqual({ is: "waiting", why: "group" });
  });

  it("for a bot the channel may no longer serve", () => {
    const { bots, standing } = on();
    bots.quotes = { name: "Quotes", owner: "someone", own: true };
    expect(standing()).toEqual({ is: "waiting", why: "permission" });
  });

  it("for that bot too when all it waits for is the channel falling", () => {
    const { triggers, bots, admin, main, linkOf } = fixture(), { id } = triggers.add(admin, linkOf(main), DOWN);
    triggers.turn(admin, id, 1, true);
    expect(triggers.standingOf(id)).toEqual({ is: "on" });
    bots.quotes = { name: "Quotes", owner: "someone", own: true };
    expect(triggers.standingOf(id)).toEqual({ is: "waiting", why: "permission" });
  });

  it("reads all of this with nothing written", () => {
    const { db, standing } = on(), before = rows(db);
    standing();
    expect(rows(db)).toBe(before);
  });
});

describe("an engine that cannot run a turn with nothing of its own", () => {
  it("leaves a trigger of a group waiting, also when it cannot be told, and not one for a channel that falls", () => {
    const { triggers, admin, main, linkOf, confining } = fixture(), link = linkOf(main);
    const said = triggers.add(admin, link, word("g")), down = triggers.add(admin, link, DOWN);
    for (const one of [said, down]) triggers.turn(admin, one.id, 1, true);
    for (const on of [false, null]) {
      confining.on = on;
      expect(triggers.standingOf(said.id), String(on)).toEqual({ is: "waiting", why: "engine" });
      expect(triggers.firesAt(said.id, "g")).toBe(false);
      expect(triggers.standingOf(down.id)).toEqual({ is: "on" });
    }
  });
});

describe("it goes", () => {
  it("by whoever manages the channel", () => {
    const { triggers, admin, second, bo, main, linkOf, edits } = fixture(), { id } = triggers.add(admin, linkOf(main), DOWN);
    expect(refusal(() => triggers.remove(bo, id, 1))).toEqual([403, "denied"]);
    expect(refusal(() => triggers.remove(admin, id, 2))).toEqual([409, "stale"]);
    edits.delete(`${second} quotes`);
    triggers.remove(second, id, 1);
    expect(triggers.byId(id)).toBeNull();
  });

  it("with its link, its bot and its channel", () => {
    const { triggers, messengers, admin, lia, main, other, own, linkOf, at, db } = fixture();
    const [a, b, c, d] = [triggers.add(admin, linkOf(main), word("g")), triggers.add(admin, linkOf(main, "spare"), DOWN), triggers.add(admin, linkOf(other), word("o")), triggers.add(lia, linkOf(own, "of-lia"), DOWN)].map(({ id }) => id);
    const left = () => [a, b, c, d].map((id) => triggers.byId(id!) !== null);
    messengers.unlink(admin, main, at(main), linkOf(main, "spare"));
    expect(left()).toEqual([true, false, true, true]);
    messengers.remove(lia, own, at(own));
    expect(left()).toEqual([true, false, true, false]);
    messengers.botGone("quotes", "Quotes");
    expect(left()).toEqual([false, false, false, false]);
    expect(db.prepare("SELECT count(*) AS n FROM messenger_trigger_groups").get()).toEqual({ n: 0 });
  });
});

describe("the audit of triggers", () => {
  it("says who did what to which channel, and none of what was written in it, nor a phone number", () => {
    const { triggers, admin, second, main, linkOf, audited, db } = fixture(), { id } = triggers.add(admin, linkOf(main), word("g"));
    triggers.change(second, id, 1, { instructions: "SECRET-INSTRUCTIONS", words: ["secretword"], name: "SECRET-NAME" });
    triggers.turn(second, id, 2, true);
    triggers.take(admin, id, 3);
    triggers.turn(admin, id, 4, false);
    triggers.remove(admin, id, 5);
    expect(audited().map(({ event, details }) => [event.replace("agents.messenger-trigger-", ""), details?.changed])).toEqual([["added", undefined], ["changed", "name, words, instructions, responsible"], ["changed", "on"], ["changed", "responsible"], ["changed", "off"], ["removed", undefined]]);
    expect(audited()[0]!.details).toMatchObject({ channelId: main, trigger: id, kind: "word", bot: "Quotes", botId: "quotes" });
    expect(JSON.stringify(audited())).not.toMatch(/secret|leak|Leaks|Open a ticket|91234/iu);
    expect(verifyAudit(db)).toMatchObject({ ok: true });
  });

  it("goes with the change or not at all", () => {
    const { triggers, admin, main, linkOf, db } = fixture(), { id } = triggers.add(admin, linkOf(main), DOWN), before = triggers.byId(id);
    db.exec("CREATE TRIGGER no_audit BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'full'); END");
    for (const work of [() => triggers.add(admin, linkOf(main), DOWN), () => triggers.change(admin, id, 1, { name: "x" }), () => triggers.turn(admin, id, 1, true), () => triggers.remove(admin, id, 1)]) expect(work).toThrow(/full/);
    expect(triggers.byId(id)).toEqual(before);
    expect(triggers.of(linkOf(main))).toHaveLength(1);
  });
});
