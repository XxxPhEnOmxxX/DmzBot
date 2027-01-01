import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MessengerPermission, Place } from "../../shared/messengers.ts";
import { readAudit, verifyAudit } from "./audit.ts";
import { createMessengerGroups, type GroupDecision, type GroupFacts } from "./messenger-groups.ts";
import { createMessengers, MessengerError } from "./messengers.ts";
import { createOrg } from "./org.ts";
import { activePerson, manualClock, temporaryIdentity } from "./test-fixtures.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0)) close(); });

const CALLED: GroupDecision = { mode: "called", bots: ["quotes"], tools: [] };

function fixture({ whole = false }: { whole?: boolean } = {}) {
  const { db, close } = temporaryIdentity(), clock = manualClock();
  closes.push(close);
  const [admin, second, gina, lia, bo] = [["admin@acme.test", "admin"], ["second@acme.test", "admin"], ["gina@acme.test", "member"], ["lia@acme.test", "member"], ["bo@acme.test", "member"]]
    .map(([email, profile]) => activePerson(db, email!, profile!).id) as [string, string, string, string, string];
  const org = createOrg(db), desk = org.createUnit(admin, { name: "Desk" }).id;
  org.setPerson(admin, desk, gina, "responsible");
  const bots: Record<string, { name: string; owner: string | null; own: boolean }> = {
    quotes: { name: "Quotes", owner: admin, own: false }, deliveries: { name: "Deliveries", owner: null, own: false }, mute: { name: "Mute", owner: null, own: false }, "of-lia": { name: "Lia's", owner: lia, own: true },
  };
  const messengers = createMessengers(db, org.read, clock.now);
  messengers.judgeWith({ bot: (id) => bots[id] ?? null, ownBotOf: () => "of-lia", gaps: () => ({}) });
  const grant = (by: string, channel: string, bot: string, permissions: MessengerPermission[] = ["reply-direct", "groups"]) => {
    const link = messengers.linksOf(channel).find(({ to }) => "bot" in to && to.bot === bot) ?? messengers.link(by, channel, messengers.channel(channel)!.revision, { bot });
    messengers.changeLink(by, channel, messengers.channel(channel)!.revision, link.id, { permissions });
  };
  const place = (at: Place) => {
    const { id } = messengers.add(admin, { kind: "simulated", name: "Front desk", place: at, default: { bot: "quotes" } });
    grant(admin, id, "quotes"); grant(admin, id, "deliveries"); grant(admin, id, "mute", ["reply-direct"]);
    return id;
  };
  const company = place({ at: "company" }), unit = place({ at: "unit", id: desk });
  const own = messengers.add(lia, { kind: "simulated", name: "Mine", place: { at: "bot", id: "of-lia" } }).id;
  const channels: Record<string, string> = { g: company, u: unit, p: own };
  const connections: Record<string, string[]> = { quotes: ["crm", "stock"], deliveries: ["routes"], "of-lia": ["mail"] };
  const loose = new Set<string>(), lapsed = vi.fn((_group: string) => undefined);
  const facts: GroupFacts = { channelOf: (group) => channels[group] ?? null, wholeReads: () => whole, connects: (bot, connection) => connections[bot]?.includes(connection) ?? false, confines: (bot) => !loose.has(bot), lapsed };
  const groups = createMessengerGroups(db, messengers, clock.now);
  groups.judgeWith(facts);
  const audited = () => readAudit(db, { limit: 200 }).events.filter(({ event }) => event.startsWith("agents.messenger-group-")).reverse();
  const disable = (id: string) => db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(id);
  const demote = (id: string) => db.prepare("UPDATE people SET profile_id = 'member' WHERE id = ?").run(id);
  const revision = (group = "g") => groups.group(group)!.revision;
  return { db, clock, admin, second, gina, lia, bo, bots, messengers, groups, channels, company, unit, own, grant, audited, disable, demote, lapsed, loose, revision, connections, facts };
}
const refusal = (work: () => unknown): [number, string] | "done" => {
  try { work(); } catch (error) { if (error instanceof MessengerError) return [error.status, error.code]; throw error; }
  return "done";
};
const rows = (db: DatabaseSync) => JSON.stringify(["messenger_groups", "messenger_group_bots", "messenger_group_tools", "audit"].map((table) => db.prepare(`SELECT * FROM ${table}`).all()));

describe("a group nobody decided on", () => {
  it("is pending, with nothing written", () => {
    const { groups, db } = fixture(), before = rows(db);
    expect(groups.standing("g")).toEqual({ is: "pending" });
    expect(groups.group("g")).toMatchObject({ state: "pending", mode: null, bots: [], tools: [], responsible: null, revision: 0 });
    expect(rows(db)).toBe(before);
  });

  it("that the server does not know is nothing", () => {
    const { groups, admin } = fixture();
    expect(groups.group("nowhere")).toBeNull();
    expect(groups.standing("nowhere")).toBeNull();
    expect(refusal(() => groups.activate(admin, "nowhere", 0, CALLED))).toEqual([404, "missing"]);
  });

  it("stays so until the server says what it knows", () => {
    const { db, messengers, admin } = fixture(), groups = createMessengerGroups(db, messengers);
    expect(groups.standing("g")).toBeNull();
    expect(refusal(() => groups.activate(admin, "g", 0, CALLED))).toEqual([404, "missing"]);
  });
});

describe("who may decide", () => {
  it("is who manages channels, on one of the company or of a group of people, and the owner on their own", () => {
    const { groups, admin, lia } = fixture();
    groups.activate(admin, "g", 0, CALLED);
    groups.activate(admin, "u", 0, CALLED);
    groups.activate(lia, "p", 0, { ...CALLED, bots: ["of-lia"] });
    for (const [group, bot] of [["g", "quotes"], ["u", "quotes"], ["p", "of-lia"]] as const) expect(groups.standing(group), group).toMatchObject({ is: "active", mode: "called", bots: [bot] });
    expect([groups.responsibleOf("g"), groups.responsibleOf("p")]).toEqual([admin, lia]);
  });

  it("is nobody else, for any change: who sees the channel is told no, and who does not is told it is not there", () => {
    const { groups, db, admin, gina, lia, bo } = fixture();
    groups.activate(admin, "u", 0, CALLED);
    groups.activate(lia, "p", 0, { ...CALLED, bots: ["of-lia"] });
    const before = rows(db);
    const tries = (by: string, group: string) => [
      () => groups.activate(by, group, 1, CALLED), () => groups.change(by, group, 1, { batch: { size: 10, minutes: 10 } }), () => groups.stop(by, group, 1), () => groups.refuse(by, group, 1), () => groups.resumeInitiative(by, group, 1),
    ].map((work) => refusal(work));
    for (const [by, group, answer] of [[gina, "u", [403, "denied"]], [bo, "u", [404, "missing"]], [lia, "u", [404, "missing"]], [admin, "p", [404, "missing"]], [bo, "p", [404, "missing"]], ["quotes", "u", [404, "missing"]]] as const) {
      expect(tries(by, group), `${by} on ${group}`).toEqual(Array(5).fill(answer));
    }
    expect(rows(db)).toBe(before);
  });

  it("is not the owner who may no longer have connections of their own", () => {
    const { groups, db, lia } = fixture();
    db.exec("DELETE FROM profile_permissions WHERE profile_id = 'member' AND permission = 'connections.own'");
    expect(refusal(() => groups.activate(lia, "p", 0, { ...CALLED, bots: ["of-lia"] }))).toEqual([403, "denied"]);
  });
});

describe("what may be decided", () => {
  it("is refused whole when a part of it cannot be", () => {
    const { groups, db, admin } = fixture(), before = rows(db);
    const crm = { bot: "quotes", connection: "crm", mark: "act", reads: null } as const;
    const asked: [string, Partial<GroupDecision>, [number, string]][] = [
      ["no bot", { bots: [] }, [400, "target"]],
      ["a bot twice", { bots: ["quotes", "quotes"] }, [400, "target"]],
      ["a bot not linked", { bots: ["of-lia"] }, [400, "groups"]],
      ["a link that does not take groups", { bots: ["mute"] }, [400, "groups"]],
      ["reading everything before there is a term for it", { mode: "follows" }, [409, "whole"]],
      ["acting before there is a term for it", { mode: "acts" }, [409, "whole"]],
      ["a connection the bot does not have", { tools: [{ ...crm, connection: "mail" }] }, [400, "connection"]],
      ["a connection of another bot", { tools: [{ ...crm, connection: "routes" }] }, [400, "connection"]],
      ["a connection for a bot that is not there", { tools: [{ ...crm, bot: "deliveries", connection: "routes" }] }, [400, "connection"]],
      ["a connection twice", { tools: [crm, { ...crm, mark: "read-act", reads: [] }] }, [400, "connection"]],
      ["reading by a list nobody could read", { tools: [{ ...crm, mark: "read-act" }] }, [409, "unreadable"]],
      ["a batch of nothing", { batch: { size: 0, minutes: 30 } }, [400, "batch"]],
      ["a batch without end", { batch: { size: 50, minutes: 100_000 } }, [400, "batch"]],
    ];
    for (const [what, part, answer] of asked) expect(refusal(() => groups.activate(admin, "g", 0, { ...CALLED, ...part })), what).toEqual(answer);
    expect(rows(db)).toBe(before);
  });

  it("takes several bots where they are called, and one alone where the group is read", () => {
    const { groups, admin } = fixture({ whole: true });
    expect(refusal(() => groups.activate(admin, "g", 0, { ...CALLED, mode: "follows", bots: ["quotes", "deliveries"] }))).toEqual([400, "one-bot"]);
    groups.activate(admin, "g", 0, { ...CALLED, bots: ["deliveries", "quotes"] });
    expect(groups.group("g")!.bots).toEqual(["deliveries", "quotes"]);
    expect(refusal(() => groups.change(admin, "g", 1, { mode: "acts" }))).toEqual([400, "one-bot"]);
    expect(groups.change(admin, "g", 1, { mode: "acts", bots: ["quotes"] })).toMatchObject({ mode: "acts", bots: ["quotes"], revision: 2 });
  });

  it("keeps the marks with the reads that were shown, and none for a connection that only acts", () => {
    const { groups, admin } = fixture();
    groups.activate(admin, "g", 0, { ...CALLED, tools: [{ bot: "quotes", connection: "crm", mark: "read-act", reads: ["find_client"] }, { bot: "quotes", connection: "stock", mark: "act", reads: ["count"] }] });
    expect(groups.group("g")!.tools).toEqual([{ bot: "quotes", connection: "crm", mark: "read-act", reads: ["find_client"] }, { bot: "quotes", connection: "stock", mark: "act", reads: [] }]);
  });

  it("loses the marks of a bot that left the group", () => {
    const { groups, admin } = fixture();
    groups.activate(admin, "g", 0, { ...CALLED, bots: ["quotes", "deliveries"], tools: [{ bot: "deliveries", connection: "routes", mark: "act", reads: null }] });
    expect(groups.change(admin, "g", 1, { bots: ["quotes"] }).tools).toEqual([]);
  });

  it("is over the revision its author saw", () => {
    const { groups, admin } = fixture();
    expect(refusal(() => groups.activate(admin, "g", 3, CALLED))).toEqual([409, "stale"]);
    groups.activate(admin, "g", 0, CALLED);
    expect(refusal(() => groups.stop(admin, "g", 0))).toEqual([409, "stale"]);
    groups.stop(admin, "g", 1);
    expect(groups.standing("g")).toEqual({ is: "stopped" });
  });

  it("depends on where the group stands", () => {
    const { groups, admin } = fixture();
    for (const work of [() => groups.change(admin, "g", 0, {}), () => groups.stop(admin, "g", 0), () => groups.resumeInitiative(admin, "g", 0)]) expect(refusal(work)).toEqual([409, "state"]);
    groups.activate(admin, "g", 0, CALLED);
    expect(refusal(() => groups.activate(admin, "g", 1, CALLED))).toEqual([409, "state"]);
    groups.left("g");
    expect(refusal(() => groups.activate(admin, "g", 2, CALLED)), "it is not in the group").toEqual([409, "state"]);
    expect(refusal(() => groups.refuse(admin, "g", 2))).toEqual([409, "state"]);
  });
});

// The constant that keeps the two modes off is asked where a decision is written. A row may have them all the same: an
// edited database, a copy of a server that had them on, or the commit that turned them on undone.
describe("a group kept in a mode that reads everything while the server keeps those off", () => {
  it.each([["acts", 5], ["acts", null], ["follows", 5]] as const)("stands as one that answers when called (%s, told at %s)", (mode, told) => {
    const { db, groups, admin } = fixture();
    groups.activate(admin, "g", 0, CALLED);
    db.prepare("UPDATE messenger_groups SET mode = ?, reads_since = ?, updated_at = 7").run(mode, told);
    expect(groups.standing("g")).toMatchObject({ is: "active", mode: "called", readsSince: told ?? 7 });
    expect(groups.group("g")).toMatchObject({ mode: "called" });
    expect(groups.quiet("g")).toBeNull();
  });

  // The server says what it offers once, as it starts: what it keeps off is written down then, so turning the modes on in
  // a later version gives no group back what nobody decided on this one.
  it.each([["acts", 5, 5], ["acts", null, 7], ["follows", 5, 5]] as const)("stays answering when called after the server offers the modes again (%s, told at %s)", (mode, told, since) => {
    const { db, groups, admin, facts } = fixture();
    groups.activate(admin, "g", 0, CALLED);
    db.prepare("UPDATE messenger_groups SET mode = ?, reads_since = ?, updated_at = 7").run(mode, told);
    groups.judgeWith(facts);
    groups.judgeWith({ ...facts, wholeReads: () => true });
    expect(groups.standing("g")).toMatchObject({ is: "active", mode: "called", readsSince: since });
    expect(groups.group("g")).toMatchObject({ mode: "called", revision: 1 });
  });

  it("is left in its mode by a server that offers it", () => {
    const { db, groups, admin, facts } = fixture({ whole: true });
    groups.activate(admin, "g", 0, CALLED);
    db.prepare("UPDATE messenger_groups SET mode = 'acts', reads_since = 5").run();
    groups.judgeWith(facts);
    expect(groups.standing("g")).toMatchObject({ is: "active", mode: "acts", readsSince: 5 });
  });
});

describe("since when it reads", () => {
  it("is from the moment it is let in, and later again each time it comes back", () => {
    const { groups, admin, clock } = fixture(), since = () => { const now = groups.standing("g"); return now?.is === "active" ? now.readsSince : "not active"; };
    groups.activate(admin, "g", 0, CALLED);
    const first = clock.now();
    expect(since()).toBe(first);
    clock.advance(1_000);
    groups.change(admin, "g", 1, { batch: { size: 10, minutes: 5 } });
    expect(since(), "a change of the batch does not move it").toBe(first);
    groups.stop(admin, "g", 2);
    clock.advance(1_000);
    groups.activate(admin, "g", 3, CALLED);
    expect(since()).toBe(first + 2_000);
  });

  it("waits for the group to be told, in a mode that reads everything, and is at once on the way down", () => {
    const { groups, admin, clock } = fixture({ whole: true });
    groups.activate(admin, "g", 0, { ...CALLED, mode: "follows" });
    expect(groups.standing("g")).toMatchObject({ is: "active", mode: "follows", readsSince: null });
    groups.change(admin, "g", 1, { mode: "called" });
    expect(groups.standing("g")).toMatchObject({ mode: "called", readsSince: clock.now() });
    groups.change(admin, "g", 2, { mode: "acts" });
    expect(groups.standing("g")).toMatchObject({ mode: "acts", readsSince: null });
  });

  // 2026-12-27-96: from following to acting is a step up, which the group is told of before anything is read.
  it("waits to be told again from following to acting, and is at once from acting to following", () => {
    const { groups, admin, clock } = fixture({ whole: true });
    const since = () => { const now = groups.standing("g"); return now?.is === "active" ? now.readsSince : "not active"; };
    groups.activate(admin, "g", 0, { ...CALLED, mode: "follows" });
    groups.presented("g", clock.now());
    groups.change(admin, "g", 1, { mode: "acts" });
    expect(since()).toBeNull();
    clock.advance(1_000);
    groups.presented("g", clock.now());
    const told = clock.now();
    groups.change(admin, "g", 2, { mode: "follows" });
    expect(since()).toBe(told);
  });

  it("says how much is read at once, as who let it in set it", () => {
    const { groups, admin } = fixture({ whole: true }), batch = { size: 10, minutes: 5 };
    groups.activate(admin, "g", 0, { ...CALLED, mode: "follows", batch });
    expect(groups.standing("g")).toMatchObject({ is: "active", batch });
  });

  it("reads from when the group was told, and only one that waits for that", () => {
    const { groups, admin } = fixture({ whole: true });
    groups.presented("g", 9);
    groups.activate(admin, "g", 0, { ...CALLED, mode: "follows" });
    groups.presented("g", 10); groups.presented("g", 20);
    expect(groups.group("g")).toMatchObject({ readsSince: 10, revision: 1 });
    groups.stop(admin, "g", 1); groups.presented("g", 30);
    expect(groups.group("g")).toMatchObject({ state: "stopped", readsSince: 10 });
    groups.activate(admin, "g", 2, { ...CALLED, mode: "follows" }); groups.stop(admin, "g", 3); groups.presented("g", 40);
    expect(groups.group("g")).toMatchObject({ state: "stopped", readsSince: null });
  });

  it("is presented again by who may decide on an active group that reads all", () => {
    const { groups, admin } = fixture({ whole: true });
    groups.activate(admin, "g", 0, CALLED);
    expect(refusal(() => groups.presentable(admin, "g", 1))).toEqual([409, "state"]);
    groups.change(admin, "g", 1, { mode: "follows" });
    expect(groups.presentable(admin, "g", 2).revision).toBe(2);
    expect(refusal(() => groups.presentable(admin, "g", 1))).not.toBe("done");
  });

  it("starts over when its channel is turned on again, and only then", () => {
    const { groups, messengers, admin, clock, company } = fixture(), at = () => messengers.channel(company)!.revision;
    messengers.connect(admin, company, at(), {});
    groups.activate(admin, "g", 0, CALLED);
    const first = clock.now();
    clock.advance(1_000);
    messengers.connect(admin, company, at(), {});
    expect(groups.standing("g"), "it was on").toMatchObject({ readsSince: first });
    messengers.change(admin, company, at(), { on: false });
    clock.advance(1_000);
    messengers.connect(admin, company, at(), {});
    expect(groups.standing("g")).toMatchObject({ readsSince: first + 2_000 });
    messengers.change(admin, company, at(), { on: false });
    clock.advance(1_000);
    messengers.change(admin, company, at(), { on: true });
    expect(groups.standing("g")).toMatchObject({ readsSince: first + 3_000 });
  });
});

describe("what is read of a group at each use", () => {
  it("leaves out a bot whose link went, or no longer takes groups", () => {
    const { groups, admin, grant, company } = fixture();
    groups.activate(admin, "g", 0, { ...CALLED, bots: ["quotes", "deliveries"] });
    grant(admin, company, "quotes", ["reply-direct"]);
    expect(groups.standing("g")).toMatchObject({ is: "active", bots: ["deliveries"] });
    grant(admin, company, "deliveries", []);
    expect(groups.standing("g")).toMatchObject({ bots: [] });
  });

  it.each(["disable", "demote"] as const)("stops it when who answers for it may no longer (%s), and stays so if they may again", (how) => {
    const kit = fixture(), { groups, admin, second, db, lapsed, audited } = kit;
    groups.activate(admin, "g", 0, CALLED);
    kit[how](admin);
    expect(groups.group("g"), "seen as stopped before anything is written").toMatchObject({ state: "stopped", revision: 1 });
    expect(lapsed).not.toHaveBeenCalled();
    expect(groups.standing("g")).toEqual({ is: "stopped" });
    expect(groups.standing("g")).toEqual({ is: "stopped" });
    expect(lapsed.mock.calls).toEqual([["g"]]);
    expect(audited().at(-1)).toMatchObject({ event: "agents.messenger-group-stopped", actor: "system", details: { reason: "responsible" } });
    db.prepare("UPDATE people SET state = 'active', profile_id = 'admin' WHERE id = ?").run(admin);
    expect(groups.standing("g")).toEqual({ is: "stopped" });
    groups.activate(second, "g", 1, CALLED);
    expect(groups.standing("g")).toMatchObject({ is: "active" });
    expect(groups.responsibleOf("g")).toBe(second);
  });

  it("leaves out a bot whose engine cannot be held to what a group may reach, for as long as it is so", () => {
    const { groups, admin, loose } = fixture();
    loose.add("quotes");
    expect(refusal(() => groups.activate(admin, "g", 0, CALLED))).toEqual([409, "engine"]);
    for (const mode of ["follows", "acts"] as const) expect(refusal(() => groups.activate(admin, "g", 0, { ...CALLED, mode })), mode).toEqual([409, "engine"]);
    loose.clear();
    groups.activate(admin, "g", 0, { ...CALLED, bots: ["quotes", "deliveries"] });
    loose.add("quotes");
    expect(groups.standing("g")).toMatchObject({ is: "active", bots: ["deliveries"] });
    loose.clear();
    expect(groups.standing("g")).toMatchObject({ bots: ["quotes", "deliveries"] });
  });

  it("is told of each bot of the channel: whether it may be in a group, and what keeps it out", () => {
    const { groups, company, own, loose } = fixture();
    loose.add("deliveries").add("mute");
    expect(groups.botsFor(company)).toEqual([{ bot: "quotes" }, { bot: "deliveries", why: "engine" }, { bot: "mute", why: "permission" }]);
    expect(groups.botsFor(own)).toEqual([{ bot: "of-lia" }]);
    expect(groups.botsFor("nowhere")).toEqual([]);
  });

  it("a change by someone else does not bring back what stopped so", () => {
    const { groups, admin, second, disable } = fixture();
    groups.activate(admin, "g", 0, CALLED);
    disable(admin);
    expect(refusal(() => groups.change(second, "g", 1, { batch: { size: 5, minutes: 5 } }))).toEqual([409, "state"]);
    expect(groups.standing("g")).toEqual({ is: "stopped" });
  });

  it("goes with its channel", () => {
    const { groups, messengers, admin, company, db } = fixture();
    groups.activate(admin, "g", 0, { ...CALLED, tools: [{ bot: "quotes", connection: "crm", mark: "act", reads: null }] });
    messengers.remove(admin, company, messengers.channel(company)!.revision);
    expect(["messenger_groups", "messenger_group_bots", "messenger_group_tools"].map((table) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n)).toEqual([0, 0, 0]);
    expect(groups.standing("g")).toBeNull();
  });
});

describe("leaving and coming back", () => {
  it("is out, then pending with the mode it had as a suggestion", () => {
    const { groups, admin } = fixture();
    groups.activate(admin, "g", 0, CALLED);
    groups.left("g");
    expect(groups.standing("g")).toEqual({ is: "out" });
    groups.back("g");
    expect(groups.standing("g")).toEqual({ is: "pending" });
    expect(groups.group("g")).toMatchObject({ state: "pending", mode: "called", bots: ["quotes"] });
  });

  it("is remembered of a group nobody had decided on, and writes nothing for one that is only pending", () => {
    const { groups, db } = fixture(), before = rows(db);
    groups.back("g");
    expect(rows(db)).toBe(before);
    groups.left("g");
    expect(groups.standing("g")).toEqual({ is: "out" });
    const once = rows(db);
    groups.left("g");
    expect(rows(db), "told twice, written once").toBe(once);
  });

  it("asks again when it was put back without the way out being told", () => {
    const { groups, admin } = fixture();
    groups.activate(admin, "g", 0, CALLED);
    groups.back("g");
    expect(groups.standing("g")).toEqual({ is: "pending" });
  });

  it("changes nothing in a refused group", () => {
    const { groups, admin } = fixture();
    groups.refuse(admin, "g", 0);
    groups.left("g"); groups.back("g");
    expect(groups.standing("g")).toEqual({ is: "refused" });
    groups.activate(admin, "g", 1, CALLED);
    expect(groups.standing("g"), "whoever refused may think again").toMatchObject({ is: "active" });
  });
});

describe("who is told of a group", () => {
  const told = (kit: ReturnType<typeof fixture>, group: string) => kit.groups.toTellOfGroup(group);

  it("on a channel of the company or of a group of people is who answers for it, or who looks after the channel", () => {
    for (const group of ["g", "u"]) {
      const kit = fixture(), { groups, admin, second, disable, demote } = kit;
      expect(told(kit, group), "pending: who registered the channel").toEqual([admin]);
      groups.activate(second, group, 0, CALLED);
      expect(told(kit, group)).toEqual([second]);
      groups.left(group);
      expect(told(kit, group)).toEqual([second]);
      groups.back(group);
      expect(told(kit, group), "pending again").toEqual([admin]);
      demote(admin);
      expect(told(kit, group), "who registered it manages channels no more").toEqual([second]);
      groups.activate(second, group, 3, CALLED);
      disable(second);
      expect(told(kit, group), "nobody is left").toEqual([]);
    }
  });

  it("is never the responsible of the group of people, who can settle nothing there", () => {
    const kit = fixture(), { db, admin, second, gina, unit } = kit;
    db.prepare("UPDATE messenger_channels SET created_by = ? WHERE id = ?").run(gina, unit);
    expect(kit.messengers.toTell(unit)).toEqual([gina]);
    expect([...told(kit, "u")].sort()).toEqual([admin, second].sort());
  });

  it("on a channel of someone's own is them alone, and nobody once their account is off", () => {
    const kit = fixture(), { groups, lia, db, disable } = kit;
    expect(told(kit, "p")).toEqual([lia]);
    groups.activate(lia, "p", 0, { ...CALLED, bots: ["of-lia"] });
    db.exec("DELETE FROM profile_permissions WHERE profile_id = 'member' AND permission = 'connections.own'");
    expect(groups.standing("p")).toEqual({ is: "stopped" });
    expect(told(kit, "p"), "they may not have it any more, and are told so").toEqual([lia]);
    disable(lia);
    expect(told(kit, "p")).toEqual([]);
    expect(told(kit, "nowhere")).toEqual([]);
  });
});

describe("asked for quiet by someone there", () => {
  it("speaks first no more until someone resumes it, once, and only where it does", () => {
    const { groups, admin, audited, db } = fixture({ whole: true });
    groups.activate(admin, "g", 0, CALLED);
    expect([groups.quiet("g"), groups.quiet("nowhere")]).toEqual([null, null]);
    groups.change(admin, "g", 1, { mode: "acts" });
    expect(groups.quiet("g")).toBe(3);
    expect(groups.group("g")!.initiativePausedAt).not.toBeNull();
    expect(groups.quiet("g")).toBeNull();
    expect(audited().at(-1)).toMatchObject({ actor: "system", details: { changed: "initiative" } });
    expect(verifyAudit(db).ok).toBe(true);
    groups.resumeInitiative(admin, "g", 3);
    expect(groups.quiet("g")).toBe(5);
  });

  // Never a name: who is outside is told apart by the number they have in the group.
  it("keeps who asked, by their account when they have one and by their number in the group", () => {
    const { groups, admin, audited } = fixture({ whole: true });
    groups.activate(admin, "g", 0, { ...CALLED, mode: "acts" });
    groups.quiet("g", { person: admin, member: 2 });
    expect(audited().at(-1)).toMatchObject({ actor: admin, details: { changed: "initiative", member: 2 } });
    groups.resumeInitiative(admin, "g", 2);
    groups.quiet("g", { person: null, member: 4 });
    expect(audited().at(-1)).toMatchObject({ actor: "system", details: { changed: "initiative", member: 4 } });
  });
});

describe("the audit of a group", () => {
  it("has a line for each decision, by who made it, and none for what changed nothing", () => {
    const { groups, admin, second, audited, db, company, clock } = fixture({ whole: true });
    groups.activate(admin, "g", 0, { ...CALLED, tools: [{ bot: "quotes", connection: "crm", mark: "read-act", reads: ["find_client"] }] });
    groups.change(second, "g", 1, { mode: "acts" });
    groups.change(second, "g", 2, { mode: "acts" });
    db.prepare("UPDATE messenger_groups SET initiative_paused_at = ?").run(clock.now());
    groups.resumeInitiative(second, "g", 2);
    expect(groups.group("g")!.initiativePausedAt).toBeNull();
    groups.resumeInitiative(second, "g", 3);
    groups.stop(admin, "g", 3);
    groups.stop(admin, "g", 4);
    groups.refuse(admin, "g", 4);
    expect(audited().map(({ event, actor, details }) => [event.slice("agents.messenger-group-".length), actor, details.changed ?? details.mode ?? null])).toEqual([
      ["activated", admin, "called"], ["changed", second, "mode"], ["changed", second, "initiative"], ["stopped", admin, null], ["refused", admin, null],
    ]);
    expect(audited()[0]!.details).toEqual({ channel: "Front desk", channelId: company, group: "g", mode: "called", bots: 1, connections: 1 });
    expect(verifyAudit(db).ok).toBe(true);
  });

  it("is written with the change or not at all", () => {
    const { groups, db, admin } = fixture();
    db.exec("CREATE TRIGGER no_audit BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'full'); END");
    expect(() => groups.activate(admin, "g", 0, CALLED)).toThrow(/full/);
    expect(groups.standing("g")).toEqual({ is: "pending" });
  });
});

describe("deleting what was decided", () => {
  it("is for who may decide on the group, over what they saw, and writes nothing until it is done", () => {
    const { groups, admin, gina, bo, db } = fixture();
    groups.activate(admin, "g", 0, CALLED);
    groups.activate(admin, "u", 0, CALLED);
    const before = rows(db);
    // Gina sees the channel of her group of people and does not manage it.
    expect(refusal(() => groups.forgettable(gina, "u", 1))).toEqual([403, "denied"]);
    expect(refusal(() => groups.forgettable(bo, "g", 1))).toEqual([404, "missing"]);
    expect(refusal(() => groups.forgettable(admin, "g", 0))).toEqual([409, "stale"]);
    expect([groups.forgettable(admin, "g", 1), groups.forgettable(admin, "nowhere", 0)]).toEqual([true, false]);
    expect(rows(db)).toBe(before);
    expect(refusal(() => groups.forget(gina, "u"))).toEqual([403, "denied"]);
    expect(refusal(() => groups.forget(bo, "g"))).toEqual([404, "missing"]);
    expect(rows(db)).toBe(before);
  });

  it("leaves of it only who did it and on which channel, and another group as it was", () => {
    const { groups, admin, audited, company, db } = fixture();
    groups.activate(admin, "g", 0, { ...CALLED, tools: [{ bot: "quotes", connection: "crm", mark: "act", reads: [] }] });
    groups.activate(admin, "u", 0, CALLED);
    const other = groups.group("u");
    groups.forget(admin, "g");
    expect(groups.group("g")).toMatchObject({ state: "pending", revision: 0, bots: [], tools: [] });
    expect(groups.group("u")).toEqual(other);
    for (const table of ["messenger_group_bots", "messenger_group_tools"]) expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n, table).toBe(table === "messenger_group_bots" ? 1 : 0);
    expect(audited().at(-1)).toMatchObject({ event: "agents.messenger-group-forgotten", actor: admin, details: { channel: "Front desk", channelId: company, group: "g" } });
    groups.forget(admin, "g");
    groups.forget(admin, "nowhere");
    expect(audited().filter(({ event }) => event.endsWith("forgotten")).map(({ details }) => details.group), "asked again").toEqual(["g", "g"]);
  });
});
