import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

import { MESSENGER_PERMISSIONS, NO_STARTS, ORDER_ONLY, presetOf, PRESETS, type MessengerPermission, type Place, type StartRule } from "../../shared/messengers.ts";
import type { Mandate } from "../../shared/mandate.ts";
import { readAudit, verifyAudit } from "./audit.ts";
import { createMessengers, MessengerError, type MessengerFacts } from "./messengers.ts";
import { createOrg } from "./org.ts";
import { activePerson, temporaryIdentity } from "./test-fixtures.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0)) close(); });

const READ_ONLY: Mandate = { classes: [], native: "refused", outside: "refuse" };
const ALMOST_ALL = MESSENGER_PERMISSIONS.filter((one) => one !== "manage-group");
const COMPANY: Place = { at: "company" };

function fixture() {
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const [owner, admin, lia, bo] = [["owner@acme.test", "owner"], ["admin@acme.test", "admin"], ["lia@acme.test", "member"], ["bo@acme.test", "member"]].map(([email, profile]) => activePerson(db, email!, profile!).id) as [string, string, string, string];
  const org = createOrg(db);
  const bots: Record<string, { name: string; owner: string | null; own: boolean }> = {
    quotes: { name: "Quotes", owner: admin, own: false }, deliveries: { name: "Deliveries", owner: null, own: false },
    "of-lia": { name: "Lia's", owner: lia, own: true }, "lia-second": { name: "Second", owner: lia, own: false }, "of-bo": { name: "Bo's", owner: bo, own: true },
  };
  const facts: MessengerFacts = {
    bot: (id) => bots[id] ?? null,
    ownBotOf: (person) => Object.keys(bots).find((id) => bots[id]!.own && bots[id]!.owner === person) ?? null,
    gaps: (kind) => kind === "simulated" ? {} : kind === "telegram" ? { "write-contact": "cannot-start" } : null,
  };
  let clock = 1_000;
  const messengers = createMessengers(db, org.read, () => ++clock);
  messengers.judgeWith(facts);
  const audited = () => readAudit(db, { limit: 100 }).events.filter(({ event }) => event.startsWith("agents.messenger")).reverse();
  const shared = (more: Partial<Parameters<typeof messengers.add>[1]> = {}) => messengers.add(admin, { kind: "simulated", name: "Sales", place: COMPANY, default: { bot: "quotes" }, ...more });
  const personal = (person = lia, bot = "of-lia", kind = "simulated") => messengers.add(person, { kind, name: "Mine", place: { at: "bot", id: bot } });
  return { db, org, owner, admin, lia, bo, bots, messengers, audited, shared, personal };
}
/** The code of what `work` was refused for. */
const refusal = (work: () => unknown): string => {
  try { work(); } catch (error) { if (error instanceof MessengerError) return error.code; throw error; }
  return "done";
};
const status = (work: () => unknown): number => { try { work(); } catch (error) { return (error as MessengerError).status; } return 200; };
const dump = (db: DatabaseSync, table: string) => JSON.stringify(db.prepare(`SELECT * FROM ${table}`).all());

describe("the profiles of permissions", () => {
  it("are read from the permissions, whatever their order, and are none when nothing matches", () => {
    for (const { id, permissions } of PRESETS) expect(presetOf([...permissions].reverse())).toBe(id);
    expect(PRESETS.at(-1)!.permissions).toEqual(ALMOST_ALL);
    expect(presetOf(["media"])).toBeNull();
    expect(presetOf([])).toBeNull();
    expect(presetOf([...MESSENGER_PERMISSIONS])).toBeNull();
  });
});

describe("a channel of the organization", () => {
  it("is born off, with its default bot linked only to answer, and refusing strangers", () => {
    const { messengers, shared, admin } = fixture(), channel = shared();
    expect(channel).toMatchObject({ kind: "simulated", name: "Sales", place: COMPANY, owner: null, on: false, revision: 1, createdBy: admin });
    expect(messengers.channel(channel.id)).toEqual(channel);
    expect(messengers.linksOf(channel.id)).toEqual([{ id: expect.any(String), channel: channel.id, to: { bot: "quotes" }, permissions: ["reply-direct"], strangers: false, mandate: null, mandateBy: null, start: null, default: true, idleHours: null }]);
    expect(messengers.channels().map(({ id }) => id)).toEqual([channel.id]);
  });

  it("is refused without a default bot, of a kind nobody has, without a name, or in a group that is not there", () => {
    const { messengers, shared, admin } = fixture();
    expect(refusal(() => shared({ default: undefined }))).toBe("default");
    expect(refusal(() => shared({ kind: "pigeon" }))).toBe("kind");
    expect(refusal(() => shared({ name: "  " }))).toBe("name");
    expect(refusal(() => shared({ place: { at: "unit", id: "nowhere" } }))).toBe("place");
    expect(refusal(() => shared({ default: { bot: "nobody" } }))).toBe("target");
    expect(messengers.channels()).toEqual([]);
    expect(refusal(() => messengers.add(admin, { kind: "simulated", name: "x", place: { at: "bot", id: "of-lia" } }))).toBe("target");
  });

  it("links a person's own bot only as the own bot of whoever writes", () => {
    const { messengers, shared, admin } = fixture(), channel = shared();
    expect(refusal(() => messengers.link(admin, channel.id, 1, { bot: "of-lia" }))).toBe("target");
    messengers.link(admin, channel.id, 1, { own: true });
    expect(messengers.linksOf(channel.id).map(({ to }) => to)).toEqual([{ bot: "quotes" }, { own: true }]);
  });

  it("takes each bot once", () => {
    const { messengers, shared, admin } = fixture(), channel = shared();
    expect(refusal(() => messengers.link(admin, channel.id, 1, { bot: "quotes" }))).toBe("linked");
    messengers.link(admin, channel.id, 1, { own: true });
    expect(refusal(() => messengers.link(admin, channel.id, 2, { own: true }))).toBe("linked");
  });

  it("changes its name, group and settings, and never its kind", () => {
    const { messengers, shared, admin, org } = fixture(), channel = shared(), unit = org.createUnit("cli", { name: "Press" });
    const next = messengers.change(admin, channel.id, 1, { name: " Orders ", place: { at: "unit", id: unit.id }, settings: { region: "br" }, on: true });
    expect(next).toMatchObject({ name: "Orders", place: { at: "unit", id: unit.id }, settings: { region: "br" }, on: true, revision: 2 });
    expect(refusal(() => messengers.change(admin, channel.id, 2, { kind: "telegram" } as never))).toBe("kind");
    expect(refusal(() => messengers.change(admin, channel.id, 2, { place: { at: "bot", id: "of-lia" } }))).toBe("place");
    expect(messengers.channel(channel.id)).toEqual(next);
  });

  it("changes its default only for another link, and lets go of the default only with one to take its place", () => {
    const { messengers, shared, admin } = fixture(), channel = shared(), second = messengers.link(admin, channel.id, 1, { bot: "deliveries" }), [first] = messengers.linksOf(channel.id);
    expect(refusal(() => messengers.unlink(admin, channel.id, 2, first!.id))).toBe("default");
    expect(refusal(() => messengers.unlink(admin, channel.id, 2, first!.id, first!.id))).toBe("default");
    expect(refusal(() => messengers.change(admin, channel.id, 2, { default: "no-link" }))).toBe("default");
    messengers.unlink(admin, channel.id, 2, first!.id, second.id);
    expect(messengers.linksOf(channel.id)).toEqual([{ ...second, default: true }]);
    const third = messengers.link(admin, channel.id, 3, { bot: "quotes" });
    messengers.change(admin, channel.id, 4, { default: third.id });
    expect(messengers.linksOf(channel.id).filter((one) => one.default).map(({ id }) => id)).toEqual([third.id]);
    messengers.unlink(admin, channel.id, 5, second.id);
    expect(messengers.linksOf(channel.id)).toHaveLength(1);
  });

  it("gives and takes permissions, but none its connection cannot meet", () => {
    const { messengers, shared, admin } = fixture(), channel = shared({ kind: "telegram" }), [link] = messengers.linksOf(channel.id);
    expect(messengers.changeLink(admin, channel.id, 1, link!.id, { permissions: ["media", "reply-direct", "media"] }).permissions).toEqual(["reply-direct", "media"]);
    expect(refusal(() => messengers.changeLink(admin, channel.id, 2, link!.id, { permissions: ["write-contact"] }))).toBe("permission");
    expect(refusal(() => messengers.changeLink(admin, channel.id, 2, link!.id, { permissions: ["fly" as MessengerPermission] }))).toBe("permission");
    expect(messengers.changeLink(admin, channel.id, 2, link!.id, { permissions: [] }).permissions).toEqual([]);
  });

  it("takes strangers only with a mandate, in the name of who gave it, and never to the own bot of whoever writes", () => {
    const { messengers, shared, admin, owner } = fixture(), channel = shared(), [link] = messengers.linksOf(channel.id), own = messengers.link(admin, channel.id, 1, { own: true });
    expect(refusal(() => messengers.changeLink(admin, channel.id, 2, link!.id, { strangers: true }))).toBe("mandate");
    expect(refusal(() => messengers.changeLink(admin, channel.id, 2, link!.id, { strangers: true, mandate: { classes: "all" } as never }))).toBe("mandate");
    expect(refusal(() => messengers.changeLink(admin, channel.id, 2, own.id, { strangers: true, mandate: READ_ONLY }))).toBe("strangers");
    expect(messengers.changeLink(owner, channel.id, 2, link!.id, { strangers: true, mandate: READ_ONLY })).toMatchObject({ strangers: true, mandate: READ_ONLY, mandateBy: owner });
    expect(messengers.changeLink(admin, channel.id, 3, link!.id, { permissions: ["reply-direct", "media"] })).toMatchObject({ strangers: true, mandateBy: owner });
    expect(refusal(() => messengers.changeLink(admin, channel.id, 4, link!.id, { mandate: null }))).toBe("mandate");
    expect(messengers.changeLink(admin, channel.id, 4, link!.id, { strangers: false })).toMatchObject({ strangers: false, mandate: READ_ONLY, mandateBy: owner });
    expect(messengers.changeLink(admin, channel.id, 5, link!.id, { strangers: true })).toMatchObject({ strangers: true, mandateBy: admin });
  });

  it("goes whole, with its links", () => {
    const { messengers, shared, admin, db } = fixture(), channel = shared();
    messengers.remove(admin, channel.id, 1);
    expect(messengers.channel(channel.id)).toBeNull();
    expect(messengers.linksOf(channel.id)).toEqual([]);
    expect(dump(db, "messenger_links")).toBe("[]");
  });
});

describe("who may have a bot start a conversation", () => {
  const RULE: StartRule = { ways: ["order", "automation"], orders: "keepers", perDay: 5 };
  const linkOf = ({ messengers }: ReturnType<typeof fixture>, id: string) => messengers.linksOf(id)[0]!;

  it("is kept with the link, in one order whatever came, and changes with the permission", () => {
    const box = fixture(), { messengers, shared, admin, audited } = box, { id } = shared(), link = linkOf(box, id).id;
    messengers.changeLink(admin, id, 1, link, { permissions: ["reply-direct", "start-user"], start: { ...RULE, ways: ["automation", "order", "order"] } });
    expect(linkOf(box, id).start).toEqual(RULE);
    expect(audited().at(-1)).toMatchObject({ event: "agents.messenger-link-changed", details: { starts: "order, automation", orders: "keepers", perDay: 5 } });
    messengers.changeLink(admin, id, 2, link, { permissions: ["reply-direct", "start-user", "media"] });
    expect(linkOf(box, id).start, "another permission leaves it").toEqual(RULE);
    messengers.changeLink(admin, id, 3, link, { start: { ...RULE, ways: [] } });
    expect(audited().at(-1)!.details).toMatchObject({ starts: "", orders: "keepers", perDay: 5 });
    messengers.changeLink(admin, id, 4, link, { permissions: ["reply-direct"] });
    messengers.changeLink(admin, id, 5, link, { permissions: ["reply-direct", "write-contact"] });
    expect(linkOf(box, id).start, "a permission given again starts over").toBeNull();
  });

  it("is refused when it is not a rule, when nothing may be started, and from who does not manage the channel", () => {
    const box = fixture(), { messengers, shared, admin, lia, db } = box, { id } = shared(), link = linkOf(box, id).id, before = dump(db, "messenger_links");
    expect(refusal(() => messengers.changeLink(admin, id, 1, link, { start: RULE }))).toBe("start");
    for (const wrong of [{ ...RULE, perDay: 0 }, { ...RULE, ways: ["anyone"] }]) expect(refusal(() => messengers.changeLink(admin, id, 1, link, { permissions: ["start-user"], start: wrong as StartRule }))).toBe("start");
    expect(refusal(() => messengers.changeLink(lia, id, 1, link, { permissions: ["start-user"], start: RULE }))).toBe("missing");
    expect(dump(db, "messenger_links")).toBe(before);
  });

  it("on a channel of someone's own is born with their order and the bot itself, where something can be started", () => {
    const box = fixture(), { personal, bots, messengers, lia } = box;
    expect(linkOf(box, personal().id).start).toEqual({ ...ORDER_ONLY, ways: ["order", "own"] });
    bots["lia-third"] = { name: "Third", owner: lia, own: false };
    messengers.judgeWith({ bot: (id) => bots[id] ?? null, ownBotOf: () => null, gaps: () => ({ "start-user": "cannot-start", "write-contact": "cannot-start" }) });
    expect(linkOf(box, personal(lia, "lia-third").id).start).toBeNull();
  });

  it("lets nothing be started when what is kept cannot be read", () => {
    const box = fixture(), { id } = box.personal();
    for (const kept of ["not json", '{"ways":["order"]}', "null"]) {
      box.db.prepare("UPDATE messenger_links SET start_rule = ?").run(kept);
      expect(linkOf(box, id).start, kept).toEqual(NO_STARTS);
    }
  });
});

describe("a personal channel", () => {
  it("is born linked to the bot it is under, with everything but managing a group, and what its connection cannot meet left out", () => {
    const { messengers, personal, lia } = fixture(), channel = personal();
    expect(channel).toMatchObject({ place: { at: "bot", id: "of-lia" }, owner: lia, on: false });
    expect(messengers.linksOf(channel.id)).toMatchObject([{ to: { bot: "of-lia" }, permissions: ALMOST_ALL, strangers: false, default: true }]);
    expect(messengers.linksOf(personal(lia, "of-lia", "telegram").id)[0]!.permissions).toEqual(ALMOST_ALL.filter((one) => one !== "write-contact"));
  });

  it("serves only its owner's bots", () => {
    const { messengers, personal, lia, bo } = fixture(), channel = personal();
    expect(refusal(() => personal(bo, "of-lia"))).toBe("target");
    for (const to of [{ bot: "of-bo" }, { bot: "quotes" }, { own: true as const }]) expect(refusal(() => messengers.link(lia, channel.id, 1, to)), JSON.stringify(to)).toBe("target");
    messengers.link(lia, channel.id, 1, { bot: "lia-second" });
    expect(refusal(() => messengers.changeLink(lia, channel.id, 2, messengers.linksOf(channel.id)[0]!.id, { strangers: true, mandate: READ_ONLY }))).toBe("strangers");
    expect(refusal(() => messengers.change(lia, channel.id, 2, { place: COMPANY }))).toBe("place");
    expect(refusal(() => messengers.change(lia, channel.id, 2, { place: { at: "bot", id: "of-bo" } }))).toBe("place");
    expect(messengers.change(lia, channel.id, 2, { place: { at: "bot", id: "lia-second" } }).place).toEqual({ at: "bot", id: "lia-second" });
  });

  it("serves nobody once its bot is someone else's or its owner is disabled", () => {
    const { messengers, personal, bots, lia, bo, db } = fixture(), channel = personal();
    expect(messengers.linkFor(channel.id, "of-lia")).not.toBeNull();
    bots["of-lia"]!.owner = bo;
    expect(messengers.linkFor(channel.id, "of-lia")).toBeNull();
    bots["of-lia"]!.owner = lia;
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(lia);
    expect(messengers.linkFor(channel.id, "of-lia")).toBeNull();
    expect(messengers.mayManage(lia, channel.id)).toBe(false);
  });

  it("follows the administrator's rule: what it comes to forbid is turned off and kept, and stays off", () => {
    const { messengers, personal, shared, lia, admin, bo } = fixture(), one = personal(), other = personal(bo, "of-bo", "telegram"), sales = shared();
    messengers.change(lia, one.id, 1, { on: true });
    messengers.change(bo, other.id, 1, { on: true });
    messengers.change(admin, sales.id, 1, { on: true });
    expect(messengers.policy()).toBe("allow");
    expect(messengers.setPolicy(admin, { only: ["telegram"] })).toEqual([one.id]);
    expect([one, other, sales].map(({ id }) => messengers.channel(id)!.on)).toEqual([false, true, true]);
    expect(refusal(() => messengers.change(lia, one.id, 3, { on: true }))).toBe("policy");
    expect(refusal(() => personal())).toBe("policy");
    expect(messengers.setPolicy(admin, "forbid")).toEqual([other.id]);
    expect(messengers.linksOf(other.id)).toHaveLength(1);
    expect(messengers.change(lia, one.id, 3, { name: "Still mine" }).name).toBe("Still mine");
    expect(messengers.setPolicy(admin, "allow")).toEqual([]);
    expect(messengers.channel(one.id)!.on).toBe(false);
    expect(messengers.change(lia, one.id, 4, { on: true }).on).toBe(true);
    expect(refusal(() => messengers.setPolicy(lia, "allow"))).toBe("denied");
    expect(refusal(() => messengers.setPolicy(admin, { only: [] }))).toBe("policy");
  });

  it("is closed by a rule that cannot be read", () => {
    const { messengers, personal, db } = fixture();
    db.prepare("INSERT INTO settings (key, value) VALUES ('messengers.personal', 'garbage')").run();
    expect(messengers.policy()).toBe("forbid");
    expect(refusal(() => personal())).toBe("policy");
  });
});

describe("which link serves", () => {
  it("is the bot's own, or that of the own bot of whoever writes, never of someone else", () => {
    const { messengers, shared, admin, lia, bo } = fixture(), channel = shared(), own = messengers.link(admin, channel.id, 1, { own: true });
    expect(messengers.linkFor(channel.id, "quotes")).toMatchObject({ to: { bot: "quotes" } });
    expect(messengers.linkFor(channel.id, "of-lia", lia)).toEqual(own);
    expect(messengers.linkFor(channel.id, "of-lia", bo)).toBeNull();
    expect(messengers.linkFor(channel.id, "of-lia")).toBeNull();
    expect(messengers.linkFor(channel.id, "deliveries", lia)).toBeNull();
    expect([messengers.botOf(own, lia), messengers.botOf(own, bo), messengers.botOf(own, admin), messengers.botOf(own)]).toEqual(["of-lia", "of-bo", null, null]);
  });

  it("is none for a bot that is gone, before and after its links go with it", () => {
    const { messengers, shared, personal, admin, bots, audited } = fixture(), channel = shared(), second = messengers.link(admin, channel.id, 1, { bot: "deliveries" }), mine = personal();
    messengers.change(admin, channel.id, 2, { on: true });
    messengers.change(mine.owner!, mine.id, 1, { on: true });
    delete bots.quotes;
    expect(messengers.linkFor(channel.id, "quotes")).toBeNull();
    messengers.botGone("quotes", "Quotes");
    expect(messengers.linksOf(channel.id)).toEqual([second]);
    expect(messengers.channel(channel.id)).toMatchObject({ on: true, revision: 4 });
    delete bots["of-lia"];
    messengers.botGone("of-lia", "Lia's");
    expect(messengers.channel(mine.id)).toMatchObject({ on: false, place: { at: "bot", id: "of-lia" } });
    expect(refusal(() => messengers.change(mine.owner!, mine.id, 3, { on: true }))).toBe("default");
    expect(messengers.link(mine.owner!, mine.id, 3, { bot: "lia-second" }).default).toBe(true);
    expect(audited().filter(({ event }) => event === "agents.messenger-unlinked").map(({ actor, details }) => [actor, details.bot])).toEqual([["system", "Quotes"], ["system", "Lia's"]]);
  });
});

describe("who may", () => {
  it("manage: whoever manages the connectors, for the organization; the owner, for their own", () => {
    const { messengers, shared, personal, owner, admin, lia, bo } = fixture(), sales = shared(), mine = personal();
    const may = (person: string) => [messengers.mayManage(person, sales.id), messengers.maySee(person, sales.id), messengers.mayManage(person, mine.id), messengers.maySee(person, mine.id)];
    expect(may(owner)).toEqual([true, true, false, false]);
    expect(may(admin)).toEqual([true, true, false, false]);
    expect(may(lia)).toEqual([false, false, true, true]);
    expect(may(bo)).toEqual([false, false, false, false]);
    expect(messengers.mayManage(admin, "nothing")).toBe(false);
  });

  it("see: the responsible of its group or of one above, who changes nothing", () => {
    const { messengers, shared, org, lia, bo, db } = fixture(), top = org.createUnit("cli", { name: "Plant" }), press = org.createUnit("cli", { name: "Press", parentId: top.id });
    org.setPerson("cli", top.id, lia, "responsible");
    org.setPerson("cli", press.id, bo, "member");
    const channel = shared({ place: { at: "unit", id: press.id } }), company = shared();
    expect([messengers.maySee(lia, channel.id), messengers.mayManage(lia, channel.id), messengers.maySee(bo, channel.id), messengers.maySee(lia, company.id)]).toEqual([true, false, false, false]);
    expect(status(() => messengers.change(lia, channel.id, 1, { name: "x" }))).toBe(403);
    expect(status(() => messengers.change(bo, channel.id, 1, { name: "x" }))).toBe(404);
    expect(status(() => messengers.link(lia, channel.id, 1, { bot: "deliveries" }))).toBe(403);
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(lia);
    expect(messengers.maySee(lia, channel.id)).toBe(false);
  });

  it("add: neither to the organization without managing the connectors, nor one's own without connections of one's own", () => {
    const { messengers, lia, db, personal } = fixture();
    expect(refusal(() => messengers.add(lia, { kind: "simulated", name: "x", place: COMPANY, default: { bot: "lia-second" } }))).toBe("denied");
    db.prepare("DELETE FROM profile_permissions WHERE profile_id = 'member' AND permission = 'connections.own'").run();
    expect(refusal(() => personal())).toBe("denied");
  });
});

describe("each change", () => {
  it("is over the revision its author saw: of two at once, the second is refused with 409", () => {
    const { messengers, shared, admin, owner } = fixture(), channel = shared(), [link] = messengers.linksOf(channel.id);
    messengers.changeLink(admin, channel.id, 1, link!.id, { permissions: ["reply-direct", "media"] });
    for (const late of [() => messengers.change(owner, channel.id, 1, { name: "x" }), () => messengers.link(owner, channel.id, 1, { bot: "deliveries" }), () => messengers.changeLink(owner, channel.id, 1, link!.id, { permissions: [] }), () => messengers.unlink(owner, channel.id, 1, link!.id), () => messengers.remove(owner, channel.id, 1)]) {
      expect([refusal(late), status(late)]).toEqual(["stale", 409]);
    }
    expect(messengers.channel(channel.id)).toMatchObject({ name: "Sales", revision: 2 });
  });

  it("says after how long without a word a conversation of a link ends, from an hour to a year, or never", () => {
    const { messengers, shared, admin, audited } = fixture(), channel = shared(), link = messengers.linksOf(channel.id)[0]!;
    expect(link.idleHours, "as the server's own").toBeNull();
    let revision = channel.revision;
    for (const idleHours of [1, 8_760, "never", null] as const) {
      expect(messengers.changeLink(admin, channel.id, revision++, link.id, { idleHours })).toMatchObject({ idleHours });
      expect(messengers.linkFor(channel.id, "quotes")).toMatchObject({ idleHours });
    }
    expect(audited().slice(-4).map(({ details }) => details.idleHours)).toEqual([1, 8_760, "never", "default"]);
    messengers.changeLink(admin, channel.id, revision++, link.id, { idleHours: 24 });
    for (const idleHours of [0, 8_761, 1.5, "soon"] as never[]) expect(refusal(() => messengers.changeLink(admin, channel.id, revision, link.id, { idleHours })), String(idleHours)).toBe("idle");
    messengers.changeLink(admin, channel.id, revision, link.id, { permissions: ["reply-direct", "media"] });
    expect(messengers.linksOf(channel.id)[0]).toMatchObject({ idleHours: 24 });
  });

  it("is recorded once, in the same transaction, with no number that could be a phone", () => {
    const { messengers, shared, admin, audited, db } = fixture(), channel = shared({ name: "Sales +55 (11) 98765-4321", settings: { number: "5511987654321" } }), second = messengers.link(admin, channel.id, 1, { bot: "deliveries" });
    messengers.link(admin, channel.id, 2, { own: true });
    messengers.changeLink(admin, channel.id, 3, second.id, { permissions: ["reply-direct", "media"], strangers: true, mandate: READ_ONLY });
    messengers.change(admin, channel.id, 4, { on: true, name: "Sales 2 5511987654321" });
    messengers.unlink(admin, channel.id, 5, second.id);
    messengers.remove(admin, channel.id, 6);
    messengers.setPolicy(admin, "forbid");
    expect(audited().map(({ event, actor }) => [event, actor === admin])).toEqual([
      ["agents.messenger-added", true], ["agents.messenger-linked", true], ["agents.messenger-linked", true], ["agents.messenger-linked", true], ["agents.messenger-link-changed", true],
      ["agents.messenger-changed", true], ["agents.messenger-unlinked", true], ["agents.messenger-removed", true], ["agents.messenger-policy", true],
    ]);
    expect(audited()[4]!.details).toEqual({ channel: "Sales …", channelId: channel.id, scope: "bot", bot: "Deliveries", botId: "deliveries", permissions: "reply-direct, media", strangers: true });
    expect(audited()[3]!.details).toMatchObject({ scope: "own" });
    expect(audited()[5]!.details).toEqual({ channel: "Sales …", channelId: channel.id, changed: "name, on" });
    // An id or a hash may have any few digits in it, so they are left out here, and only the whole numbers are looked for there.
    for (const { details } of audited()) expect(JSON.stringify(Object.entries(details).filter(([key]) => !key.endsWith("Id")))).not.toMatch(/\d{4}/);
    for (const number of ["5511987654321", "+55 (11)", "98765-4321"]) expect(dump(db, "audit")).not.toContain(number);
    expect(verifyAudit(db).ok).toBe(true);
  });

  it("writes nothing when it is refused, or when its line cannot be recorded", () => {
    const { messengers, shared, admin, db, audited } = fixture(), channel = shared(), before = audited().length;
    expect(refusal(() => messengers.changeLink(admin, channel.id, 1, messengers.linksOf(channel.id)[0]!.id, { permissions: ["media"], strangers: true }))).toBe("mandate");
    expect(messengers.linksOf(channel.id)[0]!.permissions).toEqual(["reply-direct"]);
    expect(audited()).toHaveLength(before);
    db.exec("ALTER TABLE audit RENAME TO audit_away");
    expect(() => messengers.change(admin, channel.id, 1, { name: "Lost" })).toThrow();
    db.exec("ALTER TABLE audit_away RENAME TO audit");
    expect(messengers.channel(channel.id)).toMatchObject({ name: "Sales", revision: 1 });
  });

  it("of nothing leaves no line and the same revision", () => {
    const { messengers, shared, admin, audited } = fixture(), channel = shared(), [link] = messengers.linksOf(channel.id), before = audited().length;
    expect(messengers.change(admin, channel.id, 1, { name: "Sales", on: false })).toEqual(channel);
    expect(messengers.changeLink(admin, channel.id, 1, link!.id, { permissions: ["reply-direct"] })).toEqual(link);
    expect(audited()).toHaveLength(before);
  });
});

it("until the server says which bots there are, nothing is added or served", () => {
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const admin = activePerson(db, "a@acme.test", "admin").id, messengers = createMessengers(db, createOrg(db).read);
  expect(refusal(() => messengers.add(admin, { kind: "simulated", name: "x", place: COMPANY, default: { own: true } }))).toBe("kind");
  expect(messengers.linkFor("x", "y")).toBeNull();
});

describe("who is told that a channel is out", () => {
  it("is whoever registered it, and every administrator of channels when that person can no longer look at it", () => {
    const { db, messengers, shared, owner, admin } = fixture(), channel = shared();
    expect(messengers.toTell(channel.id)).toEqual([admin]);
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(admin);
    expect(messengers.toTell(channel.id)).toEqual([owner]);
    db.prepare("UPDATE people SET state = 'active', profile_id = 'member' WHERE id = ?").run(admin);
    expect(messengers.toTell(channel.id), "active, but no longer an administrator").toEqual([owner]);
  });

  it("is nobody but its owner, for a channel of someone's own", () => {
    const { db, messengers, personal, lia } = fixture(), channel = personal();
    expect(messengers.toTell(channel.id)).toEqual([lia]);
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(lia);
    expect(messengers.toTell(channel.id)).toEqual([]);
    expect(messengers.toTell("nothing")).toEqual([]);
  });
});

describe("connecting", () => {
  it("wants the channel on with its settings, and is another revision and another line of the audit each time", () => {
    const { messengers, admin, shared, audited } = fixture(), { id } = shared();
    expect(messengers.connect(admin, id, 1, { region: "south" })).toMatchObject({ on: true, settings: { region: "south" }, revision: 2 });
    expect(messengers.connect(admin, id, 2, { region: "south" })).toMatchObject({ on: true, revision: 3 });
    expect(audited().filter(({ event }) => event === "agents.messenger-changed").map(({ details }) => details.changed)).toEqual(["connection, settings, on", "connection"]);
    expect(JSON.stringify(audited())).not.toContain("south");
  });

  it("is refused without right, over an old revision, without a default bot and against the rule", () => {
    const { messengers, admin, lia, bots, shared, personal } = fixture(), { id } = shared(), mine = personal();
    expect(refusal(() => messengers.connect(lia, id, 1, {}))).toBe("missing");
    expect(refusal(() => messengers.connect(admin, id, 9, {}))).toBe("stale");
    messengers.setPolicy(admin, "forbid");
    expect(refusal(() => messengers.connect(lia, mine.id, 1, {}))).toBe("policy");
    delete bots.quotes;
    messengers.botGone("quotes", "Quotes");
    expect(refusal(() => messengers.connect(admin, id, 2, {}))).toBe("default");
    expect(messengers.channels().every(({ on }) => !on)).toBe(true);
  });
});
