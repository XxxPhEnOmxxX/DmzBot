import { afterEach, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { MESSENGER_PERMISSIONS, type MessengerGroupView } from "../../shared/messengers.ts";
import { studioViewSchema } from "../../shared/studio.ts";
import { createMessengers } from "../identity/messengers.ts";
import { createOrg } from "../identity/org.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import { once } from "../reading-memo.ts";
import type { RequestAuth } from "../request-auth.ts";
import { readChannels, type ChannelsDeps } from "./channels.ts";
import type { StudioViewer } from "./structure.ts";
import { studioView, type StudioDeps } from "./view.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0)) close(); });

function fixture() {
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const [admin, gina, lia] = [["admin@acme.test", "admin"], ["gina@acme.test", "member"], ["lia@acme.test", "member"]].map(([email, profile]) => activePerson(db, email!, profile!).id) as [string, string, string];
  const org = createOrg(db), desk = org.createUnit(admin, { name: "Desk" }).id, other = org.createUnit(admin, { name: "Other" }).id;
  org.setPerson(admin, desk, gina, "responsible");
  const bots: Record<string, { name: string; owner: string | null; own: boolean }> = { quotes: { name: "Quotes", owner: null, own: false }, deliveries: { name: "Deliveries", owner: null, own: false }, "of-lia": { name: "Lia's", owner: lia, own: true } };
  const messengers = createMessengers(db, org.read), gaps = { "write-contact": "cannot-start" } as const;
  messengers.judgeWith({ bot: (id) => bots[id] ?? null, ownBotOf: () => "of-lia", gaps: () => gaps });
  const states = new Map<string, string>(), ids = new Map([admin, gina, lia].map((id) => [personKeyOf(id), id]));
  const deps: ChannelsDeps = { messengers, stateOf: (id) => states.get(id) ?? "off", gaps: () => gaps, ownerOf: (bot) => bots[bot]?.owner ?? null, personId: (key) => ids.get(key)! };
  const viewer = (id: string, ...permissions: Permission[]): StudioViewer => ({
    person: personKeyOf(id), auth: { kind: "session", session: { id: "s", userId: id }, principal: { permissions: new Set(permissions) } } as unknown as RequestAuth, visible: {} as StudioViewer["visible"],
  });
  const ANA = viewer(admin, "connectors.manage", "connections.own"), GINA = viewer(gina, "connections.own"), LIA = viewer(lia, "connections.own");
  const all = new Set(["company", `unit:${desk}`, `unit:${other}`, "bot:quotes", "bot:deliveries", "bot:of-lia"]);
  const read = (who: StudioViewer, present: ReadonlySet<string> = all) => readChannels(who, deps, present);
  const add = (place: Parameters<typeof messengers.add>[1]["place"], name = "Front desk") => messengers.add(admin, { kind: "simulated", name, place, default: { bot: "quotes" } });
  const personal = () => messengers.add(lia, { kind: "simulated", name: "Mine", place: { at: "bot", id: "of-lia" } });
  return { admin, gina, lia, desk, other, bots, messengers, states, deps, ANA, GINA, LIA, all, read, add, personal };
}
const names = ({ nodes }: ReturnType<typeof readChannels>) => nodes.map(({ name }) => name).sort();

describe("a channel in the Studio", () => {
  it("has what wakes the bot of a link as items of that link, and says who may do what with each", () => {
    const { add, read, deps, desk, admin, ANA, GINA } = fixture(), { id } = add({ at: "unit", id: desk }), asked: unknown[] = [];
    expect(read(ANA).links[0]!.can.map(({ op }) => op), "a server without them").not.toContain("add_trigger");
    deps.triggers = { viewsOf(_link, reader) { asked.push(reader); return [{ id: "t1", kind: "down", name: "Fell", perPerson: null, perGroup: null, groups: [], state: "paused", responsible: "Ana", day: 0, dropped: 0, revision: 1, can: { change: false, stop: reader.manages } }]; } };
    const holder = `channel-link:${deps.messengers.linksOf(id)[0]!.id}`, of = (who: StudioViewer) => read(who).items.filter(({ family }) => family === "channel-trigger");
    const may = (op: string, allowed: boolean, reason?: string) => ({ op, allowed, ...(reason ? { reason } : {}) });
    expect(of(ANA)).toEqual([{ id: `${holder}/channel-trigger/t1`, holder, family: "channel-trigger", name: "Fell", state: "paused", meaning: "assigned", origin: { kind: "own" },
      can: [may("change_trigger", false, "bot"), may("take_trigger", false, "bot"), may("turn_trigger", true), may("remove_trigger", true)] }]);
    expect(of(GINA)[0]!.can).toEqual(["change_trigger", "take_trigger", "turn_trigger", "remove_trigger"].map((op) => may(op, false, "connectors.manage")));
    expect(asked).toEqual([{ id: admin, manages: true }, { id: expect.any(String), manages: false }]);
    expect(read(ANA).links[0]!.can).toContainEqual(may("add_trigger", true));
  });

  // Security invariant: what one answer asked about a bot's owner is not told in the next one.
  it("offers adding a channel by who owns the bot now, asked again in each answer", () => {
    const { read, deps, bots, gina, lia, LIA } = fixture();
    deps.ownerOf = (bot, reading) => once(reading, bot, () => bots[bot]?.owner ?? null);
    const offered = () => read(LIA).actions.has("bot:of-lia");
    expect(offered()).toBe(true);
    bots["of-lia"]!.owner = gina;
    expect(offered()).toBe(false);
    bots["of-lia"]!.owner = lia;
    expect(offered()).toBe(true);
  });

  it("is a node under the company, its group or its owner's bot, in the state of its connection", () => {
    const { add, personal, read, states, desk, ANA, LIA } = fixture(), front = add({ at: "company" }), group = add({ at: "unit", id: desk }, "Desk line"), mine = personal();
    states.set(front.id, "down");
    const seen = read(ANA);
    expect(seen.nodes.map(({ id, kind, state }) => ({ id, kind, state }))).toEqual([{ id: `channel:${front.id}`, kind: "channel", state: "down" }, { id: `channel:${group.id}`, kind: "channel", state: "off" }]);
    expect(seen.places).toEqual([{ node: `channel:${front.id}`, parent: "company" }, { node: `channel:${group.id}`, parent: `unit:${desk}` }]);
    expect(read(LIA).places).toEqual([{ node: `channel:${mine.id}`, parent: "bot:of-lia" }]);
  });

  it("hangs from the company when its place is not in the reading", () => {
    const { add, read, desk, ANA } = fixture(), { id } = add({ at: "unit", id: desk });
    expect(read(ANA, new Set(["company"])).places).toEqual([{ node: `channel:${id}`, parent: "company" }]);
  });

  it("is seen by who manages channels, who answers for its group and the owner, and changed by the first and the last", () => {
    const { add, personal, read, desk, other, ANA, GINA, LIA } = fixture();
    add({ at: "company" }); add({ at: "unit", id: desk }, "Desk line"); add({ at: "unit", id: other }, "Other line"); personal();
    expect(names(read(ANA))).toEqual(["Desk line", "Front desk", "Other line"]);
    expect(names(read(GINA))).toEqual(["Desk line"]);
    expect(names(read(LIA))).toEqual(["Mine"]);
    const may = (who: StudioViewer) => read(who).nodes[0]!.can.map(({ op, allowed }) => [op, allowed]);
    for (const who of [ANA, LIA]) expect(may(who)).toEqual([["change_channel", true], ["remove_channel", true], ["link_bot", true]]);
    expect(read(GINA).nodes[0]!.can).toEqual(["change_channel", "remove_channel", "link_bot"].map((op) => ({ op, allowed: false, reason: "connectors.manage" })));
    expect(read(GINA).links[0]!.can.every(({ allowed }) => !allowed)).toBe(true);
  });
});

describe("a link in the Studio", () => {
  it("is a line to its bot, or to the company when it is each person's own, with every permission as an item of it", () => {
    const { add, read, messengers, admin, ANA } = fixture(), { id } = add({ at: "company" }), own = messengers.link(admin, id, 1, { own: true }), [first] = messengers.linksOf(id);
    const { links, items } = read(ANA);
    expect(links.map(({ id: link, from, to, kind, state }) => ({ link, from, to, kind, state }))).toEqual([
      { link: `channel-link:${first!.id}`, from: `channel:${id}`, to: "bot:quotes", kind: "channel", state: "active" },
      { link: `channel-link:${own.id}`, from: `channel:${id}`, to: "company", kind: "channel-own", state: "active" },
    ]);
    const of = items.filter(({ holder }) => holder === `channel-link:${first!.id}`);
    expect(of.map(({ name }) => name)).toEqual([...MESSENGER_PERMISSIONS]);
    expect(of.find(({ name }) => name === "reply-direct")).toMatchObject({ family: "channel-permission", state: "on", can: [{ op: "change_link", allowed: true }] });
    expect(of.find(({ name }) => name === "media")).toMatchObject({ state: "off" });
    expect(of.find(({ name }) => name === "write-contact")).toMatchObject({ state: "unavailable", can: [{ op: "change_link", allowed: false, reason: "cannot-start" }] });
  });

  it("stops when its bot no longer fits, and is left out with its items when the bot is out of sight", () => {
    const { add, read, all, bots, messengers, admin, ANA } = fixture(), { id } = add({ at: "company" });
    messengers.link(admin, id, 1, { bot: "deliveries" });
    bots.quotes!.own = true;
    expect(read(ANA).links.map(({ state }) => state)).toEqual(["stopped", "active"]);
    const less = read(ANA, new Set([...all].filter((node) => node !== "bot:deliveries")));
    expect(less.links.map(({ to }) => to)).toEqual(["bot:quotes"]);
    expect(new Set(less.items.map(({ holder }) => holder))).toEqual(new Set([less.links[0]!.id]));
    expect(JSON.stringify(less)).not.toContain("eliveries");
  });
});

describe("a group in the Studio", () => {
  const view = (more: Partial<MessengerGroupView> = {}): MessengerGroupView => ({
    id: "g", name: "Vendas", state: "active", mode: "called", bots: ["quotes", "deliveries"], tools: [{ bot: "quotes", connection: "crm", mark: "act" }, { bot: "deliveries", connection: "routes", mark: "read-act" }],
    responsible: "Ana", lastAt: 1, initiativePaused: false, batch: { size: 50, minutes: 30 }, revision: 1, ...more,
  });

  it("is a node under its channel, with its mode, a line to each bot and the marks on that line", () => {
    const { add, deps, read, ANA } = fixture(), { id } = add({ at: "company" });
    deps.groups = (channel) => (channel === id ? [view()] : []);
    const seen = read(ANA), node = "channel-group:g";
    expect(seen.nodes.find((one) => one.id === node)).toMatchObject({ kind: "channel-group", name: "Vendas", state: "active" });
    expect(seen.places).toContainEqual({ node, parent: `channel:${id}` });
    expect(seen.links.filter(({ from }) => from === node).map(({ id: link, to, kind, state }) => [link, to, kind, state])).toEqual([
      ["channel-group-bot:g/quotes", "bot:quotes", "channel-group", "stopped"], ["channel-group-bot:g/deliveries", "bot:deliveries", "channel-group", "stopped"],
    ]);
    expect(seen.items.filter(({ family }) => family === "group-mode").map(({ holder, name, state }) => [holder, name, state])).toEqual([[node, "called", "on"]]);
    expect(seen.items.filter(({ family }) => family === "group-connection").map(({ holder, name, state }) => [holder, name, state])).toEqual([["channel-group-bot:g/quotes", "crm", "act"], ["channel-group-bot:g/deliveries", "routes", "read-act"]]);
  });

  it("has a live line where the link of its bot takes groups", () => {
    const { add, deps, read, messengers, admin, ANA } = fixture(), { id } = add({ at: "company" });
    messengers.changeLink(admin, id, 1, messengers.linksOf(id)[0]!.id, { permissions: ["groups"] });
    deps.groups = () => [view({ bots: ["quotes"] })];
    const state = () => read(ANA).links.find(({ kind }) => kind === "channel-group")!.state;
    expect(state()).toBe("active");
    deps.groups = () => [view({ bots: ["quotes"], state: "stopped" })];
    expect(state()).toBe("stopped");
  });

  it("offers what can be done where it stands, to who may, and is only seen by the responsible of the group of people", () => {
    const { add, deps, read, desk, ANA, GINA, LIA } = fixture(), { id } = add({ at: "unit", id: desk }), ops = (more: Partial<MessengerGroupView>, who = ANA) => {
      deps.groups = (channel) => (channel === id ? [view(more)] : []);
      return read(who).nodes.find(({ kind }) => kind === "channel-group")?.can.map(({ op, allowed }) => (allowed ? op : `not ${op}`));
    };
    expect(ops({ state: "pending" })).toEqual(["activate_messenger_group", "refuse_messenger_group"]);
    expect(ops({ state: "active" })).toEqual(["change_messenger_group", "stop_messenger_group", "take_out_messenger_group", "refuse_messenger_group"]);
    expect(ops({ state: "active", initiativePaused: true })).toEqual(["change_messenger_group", "stop_messenger_group", "take_out_messenger_group", "refuse_messenger_group", "resume_messenger_initiative"]);
    expect(ops({ state: "stopped" })).toEqual(["activate_messenger_group", "take_out_messenger_group", "refuse_messenger_group"]);
    expect(ops({ state: "refused" })).toEqual(["activate_messenger_group"]);
    expect(ops({ state: "out" })).toEqual([]);
    expect(ops({ state: "pending" }, GINA)).toEqual(["not activate_messenger_group", "not refuse_messenger_group"]);
    expect(ops({ state: "pending" }, LIA)).toBeUndefined();
  });

  it("tells who only answers for the unit nothing of the connections of the group", () => {
    const { add, deps, read, desk, GINA } = fixture(), { id } = add({ at: "unit", id: desk });
    deps.groups = (channel) => (channel === id ? [view()] : []);
    const seen = read(GINA);
    expect(seen.nodes.find(({ kind }) => kind === "channel-group")).toMatchObject({ name: "Vendas", state: "active" });
    expect(seen.items.filter(({ family }) => family === "group-connection")).toEqual([]);
    expect(JSON.stringify(seen)).not.toMatch(/crm|routes|read-act/);
  });

  it("leaves out whole a bot out of sight", () => {
    const { add, deps, read, all, ANA } = fixture();
    add({ at: "company" });
    deps.groups = () => [view()];
    const less = read(ANA, new Set([...all].filter((node) => node !== "bot:deliveries")));
    expect(JSON.stringify(less)).not.toMatch(/eliveries|routes/);
  });
});

describe("what may be added where", () => {
  it("is said on the company, the groups and the person's own bots", () => {
    const { read, messengers, admin, desk, ANA, LIA } = fixture();
    expect(read(ANA).actions.get("company")).toEqual([{ op: "add_channel", allowed: true }, { op: "set_channel_policy", allowed: true }]);
    expect(read(ANA).actions.get(`unit:${desk}`)).toEqual([{ op: "add_channel", allowed: true }]);
    expect(read(LIA).actions.get("company")![0]).toEqual({ op: "add_channel", allowed: false, reason: "connectors.manage" });
    expect(read(LIA).actions.get("bot:of-lia")).toEqual([{ op: "add_channel", allowed: true }]);
    expect(read(ANA).actions.has("bot:of-lia")).toBe(false);
    messengers.setPolicy(admin, "forbid");
    expect(read(LIA).actions.get("bot:of-lia")).toEqual([{ op: "add_channel", allowed: false, reason: "policy" }]);
  });
});

describe("the whole reading", () => {
  const whole = (deps: ChannelsDeps | null, who: StudioViewer) => {
    const visible = { bot: () => false, responsibleFor: () => false, groupOf: () => undefined, leadsOf: () => [] } as unknown as StudioViewer["visible"];
    const studio = {
      company: () => "Acme", org: { view: () => ({ version: 1, structure: false, units: [], reach: "open" }) }, person: () => null, bots: () => [], holds: { heldBots: () => [], groupPause: () => ({ paused: false }) },
      apps: async () => [], items: { profileOff: () => [], servers: () => [], grants: { list: () => [], atOnce: () => () => false }, appReleased: () => false, lineOf: () => [], units: () => [], skills: () => ({ skills: [] }), memory: () => [], computer: () => undefined },
      automations: () => ({ routines: () => [], webhooks: () => [], appTriggers: () => [] }), links: async () => ({ links: [], ends: () => null, personalOwner: () => null }),
      layout: { ordered: (places: unknown[]) => places }, ...(deps ? { channels: () => deps } : {}),
    } as unknown as StudioDeps;
    return studioView({ ...who, visible }, studio);
  };

  it("brings the channels in the format it had, and gives who sees none the same version whatever they do", async () => {
    const { add, deps, states, messengers, admin, ANA, LIA } = fixture(), before = await whole(deps, LIA), { id } = add({ at: "company" });
    messengers.link(admin, id, 1, { own: true });
    const boss = await whole(deps, ANA);
    expect(studioViewSchema.parse(boss)).toEqual(boss);
    expect(boss.nodes.map((node) => node.kind)).toContain("channel");
    expect(boss.nodes[0]!.can.map(({ op }) => op)).toContain("add_channel");
    expect(boss.links.map(({ kind }) => kind)).toEqual(["channel-own"]);
    expect(boss.items).toHaveLength(MESSENGER_PERMISSIONS.length);
    states.set(id, "refused");
    expect((await whole(deps, ANA)).version).not.toBe(boss.version);
    expect(await whole(deps, LIA)).toEqual(before);
  });

  it("names the channels as missing when they could not be read", async () => {
    const { deps, ANA } = fixture();
    const broken = await whole({ ...deps, messengers: { ...deps.messengers, channels: () => { throw new Error("no"); } } }, ANA);
    expect(broken.unavailable).toEqual(["channel"]);
    expect((await whole(null, ANA)).unavailable).toEqual([]);
  });
});
