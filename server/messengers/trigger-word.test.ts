// A word in a group wakes the bot that reads it (2026-12-27-99, P6), from the way in to what waits, over the registries as they are.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { GroupMode } from "../../shared/messengers.ts";
import { createMessengerGroups } from "../identity/messenger-groups.ts";
import { createMessengerTriggers } from "../identity/messenger-triggers.ts";
import { createMessengers } from "../identity/messengers.ts";
import { createOrg } from "../identity/org.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { createBlocks } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { Incoming } from "./driver.ts";
import { createIntake } from "./intake.ts";
import { createTriggerEvents } from "./trigger-events.ts";
import { createTriggerHeard } from "./trigger-heard.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0).toReversed()) end(); });

type Text = Extract<Incoming, { is: "message" }>;
const LIA = { id: "lia-phone", aliases: ["lia-lid"], phone: "+5511", name: "Lia Prado" };

function fixture() {
  const { db, close } = temporaryIdentity(), dir = mkdtempSync(join(tmpdir(), "dmz-trigger-word-")), store = openMessengers(dir);
  ends.push(close, () => { rmSync(dir, { recursive: true, force: true }); }, () => { store.close(); });
  const ana = activePerson(db, "ana@acme.test", "admin").id, messengers = createMessengers(db, createOrg(db).read);
  messengers.judgeWith({ bot: (id) => ({ name: id, owner: null, own: false }), ownBotOf: () => null, gaps: () => ({}) });
  const channel = (name: string, bot: string) => {
    const { id } = messengers.add(ana, { kind: "simulated", name, place: { at: "company" }, default: { bot } }), revision = () => messengers.channel(id)!.revision;
    messengers.changeLink(ana, id, revision(), messengers.linksOf(id)[0]!.id, { permissions: ["reply-direct", "groups"] });
    messengers.change(ana, id, revision(), { on: true });
    return id;
  };
  const main = channel("Front", "desk"), other = channel("Back", "yard"), expiry = { on: true }, confined = { on: true };
  messengers.link(ana, main, messengers.channel(main)!.revision, { bot: "spare" });
  const groups = createMessengerGroups(db, messengers), triggers = createMessengerTriggers(db, messengers, groups);
  groups.judgeWith({ channelOf: (group) => String(store.db.prepare("SELECT channel FROM conversations WHERE id = ?").get(group)!.channel), wholeReads: () => true, confines: () => confined.on, connects: () => false, lapsed: () => undefined });
  triggers.judgeWith({ edits: () => true, expires: () => expiry.on });
  const linked = new Set(["lia-phone", "bo-phone"]), uses = new Set(["p_lia desk", "p_lia yard"]), ours = new Map<string, true | null>(), changes: number[] = [], logged: string[] = [];
  const events = createTriggerEvents({ store, ruleOf: triggers.byId }), asked: string[][] = [];
  const people = { spaceOf: () => "one", personOf: (_channel: string, space: string, ref: string) => { const id = [...linked].find((one) => store.refOf(space, one) === ref); return id ? `p_${id.replace("-phone", "")}` : null; } };
  const heard = createTriggerHeard({
    store, events, triggers, channels: messengers.channels, ...people, uses: (_channel, person, bot) => uses.has(`${person} ${bot}`),
    ours: (channels, sender) => { asked.push([...channels]); return ours.has(sender.id) ? ours.get(sender.id)! : false; }, changed: () => { changes.push(1); }, log: (line) => { logged.push(line); },
  });
  const blocks = createBlocks(store, () => "org/one"), intake = createIntake({
    store, blocks, service: () => ({ space: "one" }), personOf: people.personOf, attends: () => ({ refuse: "no-bot" }), brought: () => null, waitsForYes: () => false, askAgain: () => null, ended: async () => {}, deliver: async () => {}, notice() {}, log: (line) => { logged.push(line); },
    // The group was told already that all of it is read.
    groups: { standing: (group) => { const is = groups.standing(group); return is?.is === "active" ? { ...is, readsSince: 1 } : is; } }, triggers: heard,
  });
  ends.push(() => intake.close());
  let count = 0;
  const says = async (text: string | undefined, more: Partial<Text> = {}, to = main) => {
    const id = `m${++count}`;
    await intake.receive(to, { is: "message", id, at: Date.now(), conversation: { id: "site", kind: "group", name: "Site" }, from: LIA, ...(text === undefined ? {} : { text }), forwarded: false, mentioned: false, ownNumber: false, ...more });
    return id;
  };
  const groupOf = (id = main) => String(store.db.prepare("SELECT id FROM conversations WHERE channel = ? AND kind = 'group'").get(id)!.id);
  /** The bot reads the group from here on, and `words` wake it. */
  const follow = async (mode: GroupMode = "follows", { id = main, bot = "desk", words = ["leak"] }: { id?: string; bot?: string; words?: string[] } = {}) => {
    await says("first", {}, id);
    const group = groupOf(id);
    groups.activate(ana, group, groups.group(group)!.revision, { mode: "follows", bots: [bot], tools: [] });
    const made = triggers.add(ana, messengers.linksOf(id).find(({ to }) => "bot" in to && to.bot === bot)!.id, { kind: "word", name: "Leaks", groups: [group], words, instructions: "Open a ticket." });
    triggers.turn(ana, made.id, made.revision, true);
    if (mode !== "follows") groups.change(ana, group, groups.group(group)!.revision, { mode });
    return { group, trigger: made.id };
  };
  const rows = () => store.db.prepare("SELECT trigger, place, number, sealed FROM trigger_events ORDER BY number").all();
  const fired = () => rows().map(({ number, sealed }) => JSON.parse(store.open("trigger-event", `trigger/${number}`, sealed as Uint8Array)!.toString("utf8")) as object);
  const bytes = () => [...readdirSync(dir).map((name) => readFileSync(join(dir, name)).toString("latin1")), ...logged].join("\n");
  const inbox = () => Number(store.db.prepare("SELECT count(*) AS n FROM inbox").get()!.n);
  return { ana, main, other, store, groups, triggers, events, blocks, intake, linked, uses, ours, asked, changes, logged, expiry, confined, says, follow, rows, fired, bytes, inbox };
}

describe("a word in a group", () => {
  it.each<[GroupMode, number]>([["called", 0], ["follows", 1], ["acts", 1]])("wakes its bot where it reads all of it: %s", async (mode, times) => {
    const at = fixture(), { group, trigger } = await at.follow(mode);
    await at.says("There is a LEAK in 302");
    await at.says("Nothing to see");
    await at.says("leaking");
    expect(at.fired()).toEqual(times ? [{ is: "text", member: 1, text: "There is a LEAK in 302" }] : []);
    expect(at.rows().map(({ trigger: one, place }) => [one, place])).toEqual(times ? [[trigger, group]] : []);
    expect(at.changes).toHaveLength(times);
  });

  it("wakes it beside the answer, when the message also calls the bot, and once if it comes again", async () => {
    const at = fixture();
    await at.follow();
    const had = at.inbox(), message = { is: "message", id: "again", at: Date.now(), conversation: { id: "site", kind: "group" }, from: LIA, text: "@desk a leak", mentioned: true, forwarded: false, ownNumber: false } as const;
    await at.intake.receive(at.main, message);
    await at.intake.receive(at.main, message);
    expect([at.fired().length, at.inbox() - had]).toEqual([1, 1]);
  });

  it.each<[string, (at: ReturnType<typeof fixture>) => Partial<Text> | void]>([
    ["passed on", () => ({ forwarded: true })],
    ["from the channel's own number", () => ({ ownNumber: true })],
    ["of someone not linked", () => ({ from: { id: "eve-phone" } })],
    ["of someone linked who may not use the bot", () => ({ from: { id: "bo-phone" } })],
    ["of another bot of the house, though its owner is linked", (at) => { at.ours.set(LIA.id, true); }],
    ["of an account that cannot be told from ours", (at) => { at.ours.set(LIA.id, null); }],
    ["of someone blocked", (at) => { at.blocks.block(at.main, contact(at), "admin", at.ana); }],
    ["from before the group was told", () => ({ at: 0 })],
    ["with no words, as a file", () => ({ text: undefined, media: [{ ref: "r", kind: "document" }] })],
    ["by a bot whose engine no longer keeps to the group", (at) => { at.confined.on = false; }],
    ["while what was said there cannot be deleted in time", (at) => { at.expiry.on = false; }],
  ])("wakes nobody when it is %s", async (_what, how) => {
    const at = fixture();
    await at.follow();
    const more = how(at) ?? {};
    await at.says("a leak", more);
    expect([at.rows(), at.changes, at.logged]).toEqual([[], [], []]);
    expect(at.bytes()).not.toContain("a leak");
  });

  it("wakes the clock also for what is past its brake, so that who answers for it is told", async () => {
    const at = fixture();
    await at.follow();
    for (const floor of [1, 2, 3, 4]) await at.says(`a leak on floor ${floor}`);
    expect([at.rows().length, at.changes.length]).toEqual([3, 4]);
    expect(at.bytes()).not.toContain("floor 4");
  });

  it("wakes nobody by an edit that brings it", async () => {
    const at = fixture();
    await at.follow();
    const of = await at.says("all is well");
    await at.intake.receive(at.main, { is: "edit", id: "e1", at: Date.now(), conversation: { id: "site", kind: "group" }, from: LIA, of, text: "a leak" });
    expect(at.rows()).toEqual([]);
  });

  it("asks whose account it is of every channel of that service", async () => {
    const at = fixture();
    await at.follow();
    await at.says("a leak");
    expect(at.asked.at(-1)!.toSorted()).toEqual([at.main, at.other].toSorted());
  });

  it("has no two bots of the house answer each other's word", async () => {
    const at = fixture();
    await at.follow("follows", { words: ["ping"] });
    await at.follow("follows", { id: at.other, bot: "yard", words: ["pong"] });
    for (const id of ["desk-account", "yard-account"]) { at.linked.add(id); at.uses.add(`p_${id} desk`); at.uses.add(`p_${id} yard`); at.ours.set(id, true); }
    for (let round = 0; round < 3; round++) { await at.says("pong", { from: { id: "desk-account" } }, at.other); await at.says("ping", { from: { id: "yard-account" } }); }
    expect(at.rows()).toEqual([]);
    await at.says("ping");
    expect(at.fired(), "a person's still does").toHaveLength(1);
  });

  it("keeps the group's message when the trigger fails, and says so with none of its words", async () => {
    const at = fixture();
    await at.follow();
    const had = at.inbox();
    at.store.db.exec("CREATE TRIGGER broken BEFORE UPDATE OF sealed ON trigger_events WHEN new.sealed IS NOT NULL BEGIN SELECT raise(ABORT, 'a leak in 302'); END");
    await at.says("a leak in 302");
    expect([at.inbox() - had, at.rows()]).toEqual([1, []]);
    expect(at.logged).toEqual([expect.stringMatching(/^channel triggers: .*\(\w+\)$/)]);
    expect(at.logged.join()).not.toMatch(/leak|302/);
  });

  it("no longer holds for a group that is stopped or only called, though it is on in another", async () => {
    const at = fixture(), { group, trigger } = await at.follow();
    await at.says("first", { conversation: { id: "yard", kind: "group", name: "Yard" } });
    const yard = String(at.store.db.prepare("SELECT id FROM conversations WHERE kind = 'group' AND id <> ?").get(group)!.id);
    at.groups.activate(at.ana, yard, at.groups.group(yard)!.revision, { mode: "follows", bots: ["desk"], tools: [] });
    at.triggers.change(at.ana, trigger, at.triggers.byId(trigger)!.revision, { groups: [group, yard] });
    expect([at.triggers.firesAt(trigger, group), at.triggers.firesAt(trigger, yard), at.triggers.firesAt(trigger, "another")]).toEqual([true, true, false]);
    at.groups.change(at.ana, group, at.groups.group(group)!.revision, { mode: "called" });
    expect([at.triggers.firesAt(trigger, group), at.triggers.firesAt(trigger, yard)]).toEqual([false, true]);
  });
});

/** The row of who writes there, made as they first write to the channel. */
function contact({ store, main }: ReturnType<typeof fixture>): string {
  store.db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES ('k', ?, ?, x'00', 1, 1)").run(main, store.refOf("one", LIA.id));
  return "k";
}
