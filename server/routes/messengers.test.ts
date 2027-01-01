import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { GroupBot } from "../../shared/messengers.ts";
import { withTransaction } from "../identity/db.ts";
import { readAudit } from "../identity/audit.ts";
import { createMessengers, MessengerError } from "../identity/messengers.ts";
import { createOrg } from "../identity/org.ts";
import { findRoute } from "../identity/route-gate.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { permissionGaps } from "../messengers/abilities.ts";
import { createBlocks } from "../messengers/blocks.ts";
import { createRename } from "../messengers/rename.ts";
import { createWho } from "../messengers/who.ts";
import { openMessengers } from "../messengers/db.ts";
import type { DriverContext, MessengerDriver, Sender } from "../messengers/driver.ts";
import { createSimulated } from "../messengers/drivers/simulated.ts";
import { createRegistry } from "../messengers/registry.ts";
import { sealSender } from "../messengers/sender.ts";
import { createSupervisor } from "../messengers/supervisor.ts";
import type { MessengerGroups } from "../identity/messenger-groups.ts";
import { groupViews } from "../messengers/group-view.ts";
import type { RequestAuth } from "../request-auth.ts";
import { personKeyOf } from "../person-key.ts";
import { callRoute } from "./call-route.ts";
import { createMessengerRoutes, type MessengerRouteDeps } from "./messengers.ts";

const closes: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const close of closes.splice(0).reverse()) await close(); });

const TOKEN = "123:very-secret-token", PHONE = "+5511987654321";
const as = (id: string, token = false) => ({ kind: "session", session: { id: `s_${id}`, userId: id, ...(token ? { token: true } : {}) } }) as unknown as RequestAuth;

function fixture({ forbidden = false } = {}) {
  const { db, close } = temporaryIdentity(), dir = mkdtempSync(join(tmpdir(), "dmz-messenger-routes-")), store = openMessengers(dir);
  closes.push(close, () => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const [admin, gina, lia, bo] = [["admin@acme.test", "admin"], ["gina@acme.test", "member"], ["lia@acme.test", "member"], ["bo@acme.test", "member"]].map(([email, profile]) => activePerson(db, email!, profile!).id) as [string, string, string, string];
  const org = createOrg(db), desk = org.createUnit(admin, { name: "Desk" }).id;
  org.setPerson(admin, desk, gina, "responsible");
  const simulated = createSimulated(), plain = createSimulated({ space: "wired" });
  /** A service with a credential and a public setting, and no other side here. */
  const wired: MessengerDriver = { kind: "wired", can: { ...plain.can, groups: "none" }, setup: [{ name: "token", secret: true }, { name: "region", secret: false }, { name: "note", secret: false, optional: true }], identitySpace: plain.identitySpace, link: plain.link, open: plain.open };
  /** A service that calls this server. */
  const called: MessengerDriver = { kind: "called", can: { ...plain.can, groups: "none", needsPublicAddress: true }, setup: [], identitySpace: plain.identitySpace, link: plain.link, open: plain.open, calls: { mayRead: () => false, proves: () => null } };
  /** A service that forbids what this connection does, with a limit of its own, and that names its account. */
  const heard: DriverContext[] = [];
  const risky: MessengerDriver = { kind: "risky", risky: true, can: { ...plain.can, groups: "none" }, setup: [{ name: "perHour", secret: false, optional: true, limit: { usual: 4, least: 1, looser: "over" } }], identitySpace: plain.identitySpace, link: plain.link,
    open: async (context) => { const connection = await plain.open(context); context.address("front_desk_bot"); context.accountName("Acme Goods"); heard.push(context); return connection; } };
  const registry = createRegistry([simulated, wired, called, ...(forbidden ? [risky] : [])]);
  const reachable = { now: true };
  const bots: Record<string, { name: string; owner: string | null; own: boolean }> = { quotes: { name: "Quotes", owner: null, own: false }, deliveries: { name: "Deliveries", owner: null, own: false }, "of-lia": { name: "Lia's", owner: lia, own: true } };
  const messengers = createMessengers(db, org.read), hidden = new Set<string>(), linked = new Map<string, string>(), started = new Map<string, number>();
  messengers.judgeWith({ bot: (id) => bots[id] ?? null, ownBotOf: () => null, gaps: (kind) => { const driver = registry.driverOf(kind); return driver && permissionGaps(driver.can); } });
  const connections = createSupervisor({ store, channels: messengers, driverOf: registry.driverOf, connected: (channel, by) => messengers.connected(by, channel), receive: async () => undefined, callAt: () => null, notDelivered: () => {}, mayResend: () => false, out: () => undefined, over: () => undefined, accountChanged: () => undefined, bannedSessionEnded: () => undefined });
  closes.push(() => connections.stop());
  const changed = vi.fn(), groupBots: GroupBot[] = [], asked: unknown[] = [], reading = { mode: "called" as "called" | "follows", readsSince: 1 as number | null };
  const deps: MessengerRouteDeps = {
    groups: {
      botsFor: () => groupBots, listed: async () => [{ found: "f1", id: "-200", name: "Obra\nnova" }, { found: "f2", id: "-300" }],
      views: groupViews({
        groups: { group: () => ({ state: "active", ...reading, bots: ["quotes", "deliveries"], tools: [{ bot: "deliveries", connection: "crm", mark: "act" }], responsible: admin, initiativePausedAt: null, batch: { size: 20, minutes: 10 }, revision: 2 }) as unknown as ReturnType<MessengerGroups["group"]> },
        found: () => (groupBots.length ? [{ id: "g", name: "Site", lastAt: 1 }] : []), person: (id) => (id === admin ? "Admin" : null),
      }),
    },
    triggers: (link, reader) => { asked.push([link, reader]); return []; }, messengers, connections, registry, store, changed, blocks: createBlocks(store, () => "org/one"), transaction: (work) => withTransaction(db, work),
    callAt: (channel) => (reachable.now ? { url: `https://bots.example.com/hooks/mg_${channel}`, token: "made-up-code", ours: () => null } : null), publicAddress: () => reachable.now,
    templates: { read: async () => [{ name: "order", language: "pt_BR", category: "utility", text: "Ready.", fields: [], usable: true, state: "APPROVED" }] },
    starting: { limits: { today: (link) => started.get(link) ?? 0, held: (link) => (started.has(link) ? "same-text" : null) }, heldAfterRestore: () => started.has("backup") },
    people: { unlinkFrom: vi.fn((by, _channel, person) => { if (person === "p1" || by !== admin) throw new MessengerError("missing"); }), invite: vi.fn(async () => ({ until: 9 })), personOf: (space, ref) => linked.get(`${space}/${ref}`) ?? null },
    bindByHand: vi.fn(), block: vi.fn(), unblock: vi.fn(), forgetContact: vi.fn(),
    personByKey: vi.fn((_auth, _me, key) => (key === "p_lia" ? lia : null)),
    names: { bot: (id) => bots[id]?.name ?? null, byKey: (key) => (key === "p_lia" ? "Lia" : null), person: (id) => ({ [admin]: "Admin", [lia]: "Lia" })[id] ?? null }, seesBot: (_auth, id) => !hidden.has(id), language: () => undefined,
  };
  const route = createMessengerRoutes(deps);
  const call = (who: string | RequestAuth, method: string, path = "", body?: unknown) => callRoute(route, { method, path: `/api/messengers${path}`, body, auth: typeof who === "string" ? as(who) : who });
  const shared = (kind = "simulated", place: Parameters<typeof messengers.add>[1]["place"] = { at: "company" }) => messengers.add(admin, { kind, name: "Front desk", place, default: { bot: "quotes" } });
  const personal = () => messengers.add(lia, { kind: "simulated", name: "Mine", place: { at: "bot", id: "of-lia" } });
  const wrote = (channel: string, sender: Sender, at = 1) => {
    const id = `k-${sender.id}`, space = registry.driverOf(messengers.channel(channel)!.kind)!.identitySpace(messengers.channel(channel)!), ref = store.refOf(space, sender.id);
    store.db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, channel, ref, sealSender(store, "contact", id, sender), at, at);
    return { id, link: (person: string) => linked.set(`${space}/${ref}`, person) };
  };
  const on = async (kind = "simulated") => {
    const { id } = shared(kind);
    await call(admin, "POST", `/${id}/connect`, { revision: 1, fields: kind === "wired" ? { token: TOKEN, region: "south" } : {} });
    await vi.waitFor(() => expect(connections.stateOf(id).is).toBe("on"));
    return id;
  };
  return { db, store, admin, gina, lia, bo, desk, simulated, messengers, connections, deps, hidden, started, linked, changed, groupBots, reading, asked, reachable, call, shared, personal, wrote, on, heard };
}
const ROUTES = [["GET", ""], ["GET", "/kinds"], ["GET", "/c1"], ["POST", "/c1/connect"], ["POST", "/c1/disconnect"], ["GET", "/c1/pairing"], ["GET", "/c1/contacts"], ["GET", "/c1/starts"], ["GET", "/c1/templates"], ["GET", "/c1/groups"], ["POST", "/c1/contacts/k1/block"], ["POST", "/c1/contacts/k1/unblock"],
  ["POST", "/c1/contacts/k1/bind"], ["DELETE", "/c1/contacts/k1"], ["DELETE", "/c1/people/p1"], ["DELETE", "/c1/people/p_lia"], ["POST", "/c1/invites"], ["POST", "/c1/simulate"], ["GET", "/c1/call-address"]] as const;

describe("/api/messengers", () => {
  it("is for a person's own session: a script token and a bot's turn are refused, and the table has every route", async () => {
    const { call, admin } = fixture();
    for (const [method, path] of ROUTES) {
      for (const auth of [as(admin, true), { kind: "turn" } satisfies RequestAuth]) expect((await call(auth, method, path, {})).status, `${method} ${path}`).toBe(403);
      expect(findRoute(method, `/api/messengers${path}`)?.rule, `${method} ${path}`).toBe("base");
    }
  });

  it("answers a channel out of sight like one that is not there, on every route", async () => {
    const { call, bo, shared, wrote } = fixture(), { id } = shared();
    wrote(id, { id: "ana" });
    expect((await call(bo, "GET")).body).toEqual({ channels: [], policy: "allow" });
    for (const [method, path] of ROUTES.filter(([, one]) => one.startsWith("/c1"))) {
      const body = { revision: 1, fields: {}, person: bo, as: "me", text: "x" };
      const there = await call(bo, method, path.replace("c1", id).replace("k1", "k-ana"), body);
      expect(there.status, `${method} ${path}`).toBe(404);
      expect(there, `${method} ${path}`).toEqual(await call(bo, method, path, body));
    }
  });

  it("says that starts wait after a backup to who administers the channels alone", async () => {
    const { call, admin, lia, started } = fixture();
    expect((await call(admin, "GET")).body.startsHeld).toBe(false);
    started.set("backup", 1);
    expect([(await call(admin, "GET")).body.startsHeld, "startsHeld" in (await call(lia, "GET")).body]).toEqual([true, false]);
  });

  it("shows a channel to who manages channels, who answers for its group and its owner; only the first and the last change it", async () => {
    const { call, admin, gina, lia, desk, shared, personal } = fixture();
    shared();
    const group = shared("simulated", { at: "unit", id: desk }), mine = personal();
    const seen = async (who: string) => ((await call(who, "GET")).body.channels as { id: string; manages: boolean }[]).map(({ id, manages }) => [id, manages]);
    expect(await seen(admin)).toHaveLength(2);
    expect(await seen(gina)).toEqual([[group.id, false]]);
    expect(await seen(lia)).toEqual([[mine.id, true]]);
    for (const [method, path, body] of [["POST", "connect", { revision: 1, fields: {} }], ["POST", "disconnect", { revision: 1 }], ["GET", "pairing", undefined], ["POST", "invites", { person: lia }], ["POST", "simulate", { as: "me", text: "x" }]] as const) {
      expect((await call(gina, method, `/${group.id}/${path}`, body)).status, path).toBe(403);
    }
  });

  it("shows its groups whole, and which bots may go to one, only to who manages it, and no bot out of sight", async () => {
    const { call, admin, gina, shared, hidden, desk, groupBots, deps } = fixture(), { id } = shared("simulated", { at: "unit", id: desk });
    groupBots.push({ bot: "quotes" }, { bot: "deliveries", why: "engine" });
    const { body } = await call(admin, "GET", `/${id}`);
    expect([body.groupBots, body.groups]).toEqual([groupBots, [expect.objectContaining({ id: "g", bots: ["quotes", "deliveries"] })]]);
    vi.mocked(deps.personByKey).mockImplementation((_auth, _me, key) => (key === personKeyOf(admin) ? admin : null));
    const seen = (await call(gina, "GET", `/${id}`)).body;
    expect(seen).toMatchObject({ id, manages: false });
    // Who only answers for its unit is told what each is and who answers for it, and nothing of how it is set up or used.
    expect(seen.groups).toEqual([{ id: "g", name: "Site", state: "active", mode: "called", bots: ["quotes", "deliveries"], responsible: "Admin" }]);
    expect(seen).not.toHaveProperty("groupBots");
    hidden.add("deliveries");
    expect((await call(gina, "GET", `/${id}`)).body.groups).toEqual([{ id: "g", name: "Site", state: "active", mode: "called", bots: ["quotes"], responsible: "Admin", hidden: true }]);
    hidden.delete("deliveries");
    hidden.add("deliveries");
    const less = (await call(admin, "GET", `/${id}`)).body;
    expect([less.groupBots, less.groups]).toEqual([[{ bot: "quotes" }], [expect.objectContaining({ bots: ["quotes"], tools: [], hidden: true })]]);
  });

  it("lists the groups the service has to who manages it alone, by name and with no id of the service", async () => {
    const { call, admin, gina, shared, desk } = fixture(), { id } = shared("simulated", { at: "unit", id: desk });
    expect((await call(admin, "GET", `/${id}/groups`)).body).toEqual({ groups: [{ found: "f1", name: "Obra nova" }, { found: "f2", name: null }] });
    expect((await call(gina, "GET", `/${id}/groups`)).status).toBe(403);
  });

  it("says of each link what it may do, and hides a bot out of sight", async () => {
    const { call, admin, messengers, shared, hidden, started } = fixture(), { id } = shared("wired");
    messengers.link(admin, id, 1, { bot: "deliveries" });
    const { body } = await call(admin, "GET", `/${id}`);
    expect(body).toMatchObject({ id, kind: "wired", name: "Front desk", place: { at: "company" }, own: false, on: false, state: "off", revision: 2, manages: true, hidden: false, gaps: { groups: "no-groups" } });
    expect(body.links).toMatchObject([{ to: { bot: "quotes", name: "Quotes" }, permissions: ["reply-direct"], preset: "replies", strangers: false, default: true, serves: true }, { to: { bot: "deliveries" } }]);
    expect(body.links, "neither may start anything").toMatchObject([{ start: null }, { start: null }]);
    messengers.changeLink(admin, id, 2, messengers.linksOf(id)[0]!.id, { permissions: ["reply-direct", "start-user"] });
    expect((await call(admin, "GET", `/${id}`)).body.links, "an order alone, while nobody said").toMatchObject([{ start: { ways: ["order"], orders: "users", perDay: 20 } }, { start: null }]);
    started.set(messengers.linksOf(id)[0]!.id, 7);
    expect((await call(admin, "GET", `/${id}`)).body.links).toMatchObject([{ startedToday: 7, startsHeld: "same-text" }, { startedToday: 0, startsHeld: null }]);
    hidden.add("deliveries");
    const less = (await call(admin, "GET", `/${id}`)).body;
    expect(less).toMatchObject({ hidden: true });
    expect(less.links).toHaveLength(1);
    expect(JSON.stringify(less)).not.toContain("eliveries");
  });

  it("reads what wakes each bot as who asks may, of the links they see alone", async () => {
    const { call, admin, gina, desk, messengers, shared, hidden, asked } = fixture(), { id } = shared("simulated", { at: "unit", id: desk });
    messengers.link(admin, id, 1, { bot: "deliveries" });
    hidden.add("deliveries");
    const link = messengers.linksOf(id)[0]!.id;
    for (const who of [admin, gina]) expect((await call(who, "GET", `/${id}`)).body.links).toEqual([expect.objectContaining({ id: link, triggers: [] })]);
    expect(asked).toEqual([[link, { id: admin, manages: true, sees: expect.any(Function) }], [link, { id: gina, manages: false, sees: expect.any(Function) }]]);
  });

  // Security: seeing a channel is not seeing the people who answer for what is on it.
  it("names who answers for a link, and for its triggers, only to who finds that person on the map", async () => {
    const { call, admin, gina, desk, messengers, shared, deps, asked } = fixture(), { id } = shared("simulated", { at: "unit", id: desk });
    messengers.changeLink(admin, id, 1, messengers.linksOf(id)[0]!.id, { strangers: true, mandate: { classes: [], native: "refused", outside: "refuse" } });
    vi.mocked(deps.personByKey).mockImplementation((_auth, me, key) => (me === admin && key === personKeyOf(admin) ? admin : null));
    const reads = async (who: string) => {
      asked.length = 0;
      const body = (await call(who, "GET", `/${id}`)).body;
      return { body, named: (body.links as { mandateBy: string | null }[])[0]!.mandateBy, sees: (asked[0] as [string, { sees(person: string): boolean }])[1].sees(admin) };
    };
    expect(await reads(admin)).toMatchObject({ named: "Admin", sees: true });
    const unseen = await reads(gina);
    expect([unseen.named, unseen.sees]).toEqual([null, false]);
    for (const trace of ["Admin", admin, personKeyOf(admin), "admin@acme.test"]) expect(JSON.stringify(unseen.body), trace).not.toContain(trace);
    expect(deps.personByKey).toHaveBeenCalledWith(expect.anything(), gina, personKeyOf(admin));
  });

  // Who administers the channel needs these names to administer it; who only sees it does not.
  it("gives who connected it, who answers for its groups and who a contact is to who manages the channel alone", async () => {
    const { call, admin, gina, lia, desk, shared, wrote, groupBots, deps } = fixture(), { id } = shared("simulated", { at: "unit", id: desk });
    groupBots.push({ bot: "quotes" });
    wrote(id, { id: "ana" }).link(lia);
    const whole = async (who: string) => [(await call(who, "GET", `/${id}`)).body, (await call(who, "GET", `/${id}/contacts`)).body] as const;
    const [view, { contacts }] = await whole(admin);
    expect([view.createdBy, (view.groups as { responsible: string }[])[0]!.responsible, (contacts as { person: unknown }[])[0]!.person]).toEqual(["Admin", "Admin", { id: lia, name: "Lia" }]);
    const [seen, theirs] = await whole(gina);
    for (const field of ["createdBy", "connectedBy"]) expect(seen, field).not.toHaveProperty(field);
    // Each group is told (96.5), and who answers for it only to who finds that person on the map.
    const group = { id: "g", name: "Site", state: "active", mode: "called", bots: ["quotes", "deliveries"] };
    expect(seen.groups).toEqual([{ ...group, responsible: null, hiddenResponsible: true }]);
    expect(theirs.contacts).toMatchObject([{ linked: true, person: null }]);
    expect(JSON.stringify([seen, theirs])).not.toMatch(/Admin|Lia/);
    expect(JSON.stringify(seen)).not.toContain(admin);
    vi.mocked(deps.personByKey).mockImplementation((_auth, _me, key) => (key === personKeyOf(admin) ? admin : null));
    expect((await call(gina, "GET", `/${id}`)).body.groups).toEqual([{ ...group, responsible: "Admin" }]);
  });

  it("tells who only sees the channel too that a group waits for the introduction", async () => {
    const { call, gina, desk, shared, groupBots, reading } = fixture(), { id } = shared("simulated", { at: "unit", id: desk });
    groupBots.push({ bot: "quotes" });
    Object.assign(reading, { mode: "follows", readsSince: null });
    expect((await call(gina, "GET", `/${id}`)).body.groups).toMatchObject([{ presenting: true }]);
    expect(JSON.stringify((await call(gina, "GET", `/${id}`)).body.groups)).not.toContain("readsSince");
  });

  it("lists what bots started to who manages the channel alone, with nothing of whom it was to or what it said", async () => {
    const { call, admin, gina, desk, shared, wrote, store, hidden, deps } = fixture(), { id } = shared("simulated", { at: "unit", id: desk });
    wrote(id, { id: "ana", name: "Ana Prado", phone: PHONE });
    store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, owner, last_at) VALUES ('talk-1', ?, ?, 'direct', 'k-ana', x'00', 'quotes', 1)").run(id, "r".repeat(43));
    store.db.prepare("INSERT INTO outbox (id, conversation, purpose, bot, state, created_at, due_at, sealed) VALUES ('out-1', 'talk-1', 'to-contact', 'quotes', 'sent', 1, 1, ?)").run(store.seal("outgoing", "out-1", "very-secret words"));
    for (const [start, way, by] of [["s1", "order", "p_lia"], ["s2", "automation", "routine-1"]]) store.db.prepare("INSERT INTO starts (id, channel, link, contact, way, by, out, fresh, at, left_as) VALUES (?, ?, 'l', 'k-ana', ?, ?, 'out-1', 0, 1, 'template')").run(start!, id, way!, by!);
    const { status, body } = await call(admin, "GET", `/${id}/starts`);
    expect([status, body.next]).toEqual([200, null]);
    expect(body.starts).toMatchObject([{ id: "s2", way: "automation", by: null }, { id: "s1", way: "order", by: "Lia", bot: { id: "quotes", name: "Quotes" }, to: "contact", state: "sent", left: "template" }]);
    expect(JSON.stringify(body)).not.toMatch(/Ana|4321|very-secret|talk-1|k-ana|out-1|routine-1/);
    const refused = await call(gina, "GET", `/${id}/starts`);
    expect(refused.status, "who only sees the channel").toBe(403);
    expect(JSON.stringify(refused.body), "nor how anything reached them").not.toMatch(/left|template|starts/);
    expect((await call(admin, "GET", `/${id}/starts?after=nothing`)).status).toBe(400);
    // Administering the channel does not show who asked, to who does not find them on the map.
    vi.mocked(deps.personByKey).mockReturnValue(null);
    const unseen = (await call(admin, "GET", `/${id}/starts`)).body;
    expect(unseen.starts).toMatchObject([{ id: "s2", by: null }, { id: "s1", way: "order", by: null }]);
    expect(JSON.stringify(unseen), "the name is not in the answer").not.toContain("Lia");
    expect(deps.personByKey).toHaveBeenCalledWith(expect.anything(), admin, "p_lia");
    hidden.add("quotes");
    const less = JSON.stringify((await call(admin, "GET", `/${id}/starts`)).body);
    expect(less).toContain('"bot":null');
    expect(less).not.toMatch(/quotes/i);
  });

  it("tells the kinds with what each can do, what it cannot and the fields it asks for", async () => {
    const { call, bo } = fixture(), { kinds } = (await call(bo, "GET", "/kinds")).body as { kinds: { kind: string }[] };
    expect(kinds.map(({ kind }) => kind)).toEqual(["simulated", "wired", "called"]);
    expect(kinds[1]).toMatchObject({ can: { groups: "none" }, gaps: { groups: "no-groups" }, fields: [{ name: "token", secret: true }, { name: "region", secret: false }, { name: "note", optional: true }], simulated: false });
    expect(kinds[0]).toMatchObject({ simulated: true });
  });

  it("says a kind that is called from outside is not available without a public address, and why", async () => {
    const { call, bo, reachable } = fixture();
    const read = async () => ((await call(bo, "GET", "/kinds")).body.kinds as { kind: string; available: boolean; why?: string }[]).map(({ kind, available, why }) => [kind, available, why]);
    expect(await read()).toEqual([["simulated", true, undefined], ["wired", true, undefined], ["called", true, undefined]]);
    reachable.now = false;
    expect(await read()).toEqual([["simulated", true, undefined], ["wired", true, undefined], ["called", false, "public-address"]]);
  });

  it("gives the address and the code of a channel that is called to who administers it alone", async () => {
    const { call, admin, gina, desk, shared, reachable } = fixture(), { id } = shared("called", { at: "unit", id: desk });
    const read = (who: string) => call(who, "GET", `/${id}/call-address`);
    expect(await read(admin)).toMatchObject({ status: 200, body: { url: `https://bots.example.com/hooks/mg_${id}`, token: "made-up-code" } });
    expect((await read(admin)).body).not.toHaveProperty("ours");
    const only = await read(gina);
    expect(only.status).toBe(403);
    expect(JSON.stringify(only)).not.toContain("made-up-code");
    reachable.now = false;
    expect(await read(admin)).toMatchObject({ status: 409, body: { code: "address" } });
    expect((await call(admin, "GET", `/${shared().id}/call-address`)).status).toBe(404);
  });
});

describe("connecting", () => {
  it("turns the channel on with its credential, which no answer and no audit ever has", async () => {
    const { call, admin, on, db, messengers, store, changed } = fixture(), id = await on("wired");
    expect(messengers.channel(id)).toMatchObject({ on: true, settings: { region: "south" } });
    expect(changed).toHaveBeenCalled();
    const answers = JSON.stringify([await call(admin, "GET"), await call(admin, "GET", `/${id}`), await call(admin, "GET", `/${id}/pairing`), await call(admin, "GET", `/${id}/contacts`)]);
    expect(answers).not.toContain(TOKEN);
    expect(answers).toContain("south");
    expect(JSON.stringify(readAudit(db, { limit: 50 }))).not.toMatch(/very-secret|south/);
    expect(JSON.stringify(db.prepare("SELECT * FROM messenger_channels").all())).not.toContain(TOKEN);
    expect(store.db.prepare("SELECT name FROM secrets WHERE channel = ?").all(id)).toEqual([{ name: "token" }]);
  });

  it("leaves everything as it was when a field is missing, unknown or the revision is old", async () => {
    const { call, admin, shared, messengers, connections } = fixture(), { id } = shared("wired");
    const connect = (fields: object, revision = 1) => call(admin, "POST", `/${id}/connect`, { revision, fields });
    expect(await connect({ region: "south" })).toMatchObject({ status: 400, body: { code: "field-missing", field: "token" } });
    expect(await connect({ token: TOKEN })).toMatchObject({ status: 400, body: { code: "field-missing", field: "region" } });
    const unknown = await connect({ token: TOKEN, region: "south", other: "o-value" });
    expect(unknown).toMatchObject({ status: 400, body: { code: "field-unknown", field: "other" } });
    expect(JSON.stringify(unknown)).not.toMatch(/very-secret|o-value/);
    expect(await connect({ token: TOKEN, region: "south" }, 7)).toMatchObject({ status: 409, body: { code: "stale" } });
    expect(await connect({ token: 5 })).toMatchObject({ status: 400 });
    expect(messengers.channel(id)).toMatchObject({ on: false, settings: {}, revision: 1 });
    expect(connections.stateOf(id)).toEqual({ is: "off" });
  });

  it("again keeps the settings nobody typed, and is in the audit each time", async () => {
    const { call, admin, on, messengers, db } = fixture(), id = await on("wired");
    const before = messengers.channel(id)!.revision;
    expect((await call(admin, "POST", `/${id}/connect`, { revision: before, fields: { token: "456:other" } })).status).toBe(200);
    expect(messengers.channel(id)).toMatchObject({ settings: { region: "south" }, revision: before + 1 });
    expect(readAudit(db, { limit: 50 }).events.filter(({ event, details }) => event === "agents.messenger-changed" && String(details.changed).includes("connection"))).toHaveLength(2);
  });

  it("is refused by the rule of people's own channels", async () => {
    const { call, admin, lia, personal, messengers } = fixture(), { id } = personal();
    messengers.setPolicy(admin, "forbid");
    expect(await call(lia, "POST", `/${id}/connect`, { revision: 1, fields: {} })).toMatchObject({ status: 403, body: { code: "policy" } });
    expect(messengers.channel(id)!.on).toBe(false);
  });

  it("is undone by disconnecting, which keeps the credential", async () => {
    const { call, admin, on, messengers, connections, store } = fixture(), id = await on("wired");
    expect(await call(admin, "POST", `/${id}/disconnect`, { revision: messengers.channel(id)!.revision })).toMatchObject({ status: 200, body: { on: false, state: "off" } });
    expect(connections.connectionOf(id)).toBeNull();
    expect(store.db.prepare("SELECT count(*) AS n FROM secrets").get()).toEqual({ n: 1 });
  });

  it("says who connected it last, and who made it until then, only to who manages it", async () => {
    const { call, admin, gina, shared, desk, connections } = fixture(), { id } = shared("simulated", { at: "unit", id: desk });
    const view = async (who: string) => (await call(who, "GET", `/${id}`)).body;
    expect(await view(admin)).toMatchObject({ createdBy: "Admin" });
    expect(await view(admin)).not.toHaveProperty("connectedBy");
    await call(admin, "POST", `/${id}/connect`, { revision: 1, fields: {} });
    await vi.waitFor(() => expect(connections.stateOf(id).is).toBe("on"));
    const after = await view(admin);
    expect(after).toMatchObject({ connectedBy: "Admin", revision: 2 });
    expect(after).not.toHaveProperty("createdBy");
    const seen = await view(gina);
    expect(seen).toMatchObject({ manages: false });
    expect(seen).not.toHaveProperty("connectedBy"); expect(seen).not.toHaveProperty("createdBy");
  });

  it("shows the pairing step while it waits", async () => {
    const { call, admin, simulated, shared, connections } = fixture(), { id } = shared(), until = Date.now() + 60_000;
    simulated.service(id).askToPair({ show: "code", value: "ABCD", until });
    await call(admin, "POST", `/${id}/connect`, { revision: 1, fields: {} });
    await vi.waitFor(() => expect(connections.stateOf(id).is).toBe("pairing"));
    expect((await call(admin, "GET", `/${id}/pairing`)).body).toEqual({ state: "pairing", step: { show: "code", value: "ABCD", until } });
  });
});

describe("the contacts of a channel", () => {
  it("bring the name and the end of the phone, and nothing else does", async () => {
    const { call, admin, lia, shared, wrote, store } = fixture(), { id } = shared();
    wrote(id, { id: "hidden-id", name: "Ana", phone: PHONE }, 5).link(lia);
    wrote(id, { id: "second" }, 9);
    store.db.prepare("INSERT INTO stops (scope, ref, at) SELECT 'org/one', ref, 1 FROM contacts WHERE id = 'k-second'").run();
    const { body } = await call(admin, "GET", `/${id}/contacts`);
    expect(body).toEqual({ contacts: [
      { id: "k-second", name: null, phoneEnd: null, firstAt: 9, lastAt: 9, linked: false, person: null, blocked: ["asked"] },
      { id: "k-hidden-id", name: "Ana", phoneEnd: "4321", firstAt: 5, lastAt: 5, linked: true, person: { id: lia, name: "Lia" }, blocked: [] },
    ], next: null });
    store.db.exec("UPDATE contacts SET last_at = NULL WHERE id = 'k-second'");
    expect((await call(admin, "GET", `/${id}/contacts`)).body, "a bot wrote first, and they never did").toMatchObject({ contacts: [{ id: "k-second", firstAt: 9, lastAt: null }, { id: "k-hidden-id" }] });
    expect(JSON.stringify(await Promise.all(["", `/${id}`, `/${id}/pairing`].map((path) => call(admin, "GET", path))))).not.toMatch(/Ana|4321/);
  });

  it("say which name was given by who asked for the message, and not the one the service told", async () => {
    const { call, admin, shared, wrote } = fixture(), { id } = shared();
    wrote(id, { id: "told", name: "Ana" }, 9);
    wrote(id, { id: "said", name: "Rui", said: "order" } as Sender, 5);
    wrote(id, { id: "none", said: "order" } as Sender, 1);
    const { contacts } = (await call(admin, "GET", `/${id}/contacts`)).body as { contacts: { name: string | null; nameSaid?: true }[] };
    expect(contacts.map(({ name, nameSaid }) => [name, nameSaid])).toEqual([["Ana", undefined], ["Rui", true], [null, undefined]]);
  });

  it("do not say that who asked gave the name of one an administrator registered, also once the service told their id with no name", async () => {
    const { call, admin, shared, store } = fixture(), { id } = shared();
    const spaceOf = () => "space", who = createWho({ store, spaceOf, personOf: () => null });
    const rename = createRename({ store, spaceOf, people: { renamed: () => null, askRename: () => false, openRenames: () => [], expireRenames: () => [] }, outbox: { holdFor() {}, release() {}, changed() {} }, wake() {} });
    const listed = async () => ((await call(admin, "GET", `/${id}/contacts`)).body as { contacts: { name: string | null; nameSaid?: true }[] }).contacts.map(({ name, nameSaid }) => [name, nameSaid]);
    who.register(id, { id: "typed", conversation: "typed" }, PHONE, "Rui", admin);
    expect(await listed()).toEqual([["Rui", undefined]]);
    rename.renamed(id, "typed", { id: "told" });
    expect(store.db.prepare("SELECT count(*) AS n FROM provisional").get()).toEqual({ n: 0 });
    expect(await listed()).toEqual([["Rui", undefined]]);
  });

  it("say which block came by the phone of another contact, and lifting it there is enough", async () => {
    const { call, admin, shared, wrote, store } = fixture(), { id } = shared(), blocks = createBlocks(store, () => "org/one");
    wrote(id, { id: "ana", name: "Ana", phone: PHONE }, 9);
    wrote(id, { id: "day-1", passing: true, phone: PHONE }, 5);
    wrote(id, { id: "bo", phone: PHONE }, 1);
    blocks.block(id, "k-ana", "admin", admin);
    const list = async () => ((await call(admin, "GET", `/${id}/contacts`)).body as { contacts: { id: string; blocked: string[]; barredBy?: string }[] }).contacts.map(({ id: who, blocked, barredBy }) => [who, blocked, barredBy]);
    expect(await list()).toEqual([["k-ana", ["admin"], undefined], ["k-day-1", ["admin"], "phone"], ["k-bo", [], undefined]]);
    expect(JSON.stringify((await call(admin, "GET", `/${id}/contacts`)).body), "Security: nothing more of the other one").not.toContain("5511");
    blocks.unblock(id, "k-day-1", "admin");
    expect(await list()).toEqual([["k-ana", ["admin"], undefined], ["k-day-1", [], undefined], ["k-bo", [], undefined]]);
  });

  it("say to who answers for the group that one is linked, and not to whom", async () => {
    const { call, gina, lia, desk, shared, wrote } = fixture(), { id } = shared("simulated", { at: "unit", id: desk });
    wrote(id, { id: "ana", name: "Ana" }).link(lia);
    expect((await call(gina, "GET", `/${id}/contacts`)).body).toMatchObject({ contacts: [{ name: "Ana", linked: true, person: null }] });
  });

  it("come a page at a time, each once", async () => {
    const { call, admin, shared, wrote } = fixture(), { id } = shared();
    for (let at = 0; at < 130; at++) wrote(id, { id: `c${at}` }, Math.floor(at / 7));
    const first = (await call(admin, "GET", `/${id}/contacts`)).body as { contacts: { id: string }[]; next: string }, second = (await call(admin, "GET", `/${id}/contacts?after=${encodeURIComponent(first.next)}`)).body as typeof first;
    expect([first.contacts.length, second.contacts.length, second.next]).toEqual([100, 30, null]);
    expect(new Set([...first.contacts, ...second.contacts].map((one) => one.id)).size).toBe(130);
    expect((await call(admin, "GET", `/${id}/contacts?after=junk`)).status).toBe(400);
  });

  it("are blocked, freed, linked and deleted only on their own channel, by who manages it", async () => {
    const { call, admin, gina, lia, desk, shared, wrote, deps } = fixture(), { id } = shared("simulated", { at: "unit", id: desk }), other = shared();
    wrote(id, { id: "ana" });
    const at = (channel: string) => `/${channel}/contacts/k-ana`, all = [["POST", "/block"], ["POST", "/unblock"], ["POST", "/bind"], ["DELETE", ""]] as const;
    for (const [method, end] of all) {
      expect((await call(admin, method, `${at(other.id)}${end}`, { person: lia })).status).toBe(404);
      expect((await call(gina, method, `${at(id)}${end}`, { person: lia })).status).toBe(403);
    }
    for (const done of [deps.block, deps.unblock, deps.bindByHand, deps.forgetContact]) expect(done).not.toHaveBeenCalled();
    for (const [method, end] of all) expect((await call(admin, method, `${at(id)}${end}`, { person: lia })).status).toBe(200);
    expect(vi.mocked(deps.block).mock.calls).toEqual([[id, "k-ana", "admin", admin]]);
    expect(vi.mocked(deps.unblock).mock.calls).toEqual([[id, "k-ana", "admin", admin]]);
    expect(vi.mocked(deps.bindByHand).mock.calls).toEqual([[admin, "k-ana", lia]]);
    expect(vi.mocked(deps.forgetContact).mock.calls).toEqual([[admin, "k-ana"]]);
  });

  it("are said to be blocked, freed or deleted only once they are", async () => {
    const { call, admin, shared, wrote, deps } = fixture(), { id } = shared();
    wrote(id, { id: "ana" });
    for (const [method, end, done] of [["POST", "/block", deps.block], ["POST", "/unblock", deps.unblock], ["DELETE", "", deps.forgetContact]] as const) {
      vi.mocked(done as () => Promise<void>).mockRejectedValueOnce(new Error("still working"));
      await expect(call(admin, method, `/${id}/contacts/k-ana${end}`), method + end).rejects.toThrow("still working");
    }
  });
});

describe("a person's link", () => {
  it("is undone in the name of who asks, and every refusal is the answer of a channel that is not there", async () => {
    const { call, admin, gina, lia, bo, desk, deps, shared, personal } = fixture(), unlink = vi.mocked(deps.people.unlinkFrom);
    const { id } = shared("simulated", { at: "unit", id: desk }), own = personal();
    expect(await call(admin, "DELETE", `/${id}/people/${lia}`)).toMatchObject({ status: 200, body: { ok: true } });
    expect(unlink.mock.calls).toEqual([[admin, id, lia]]);
    unlink.mockClear();
    // Who may is for messenger-people.ts to say; here, that nothing answers before it.
    unlink.mockImplementation(() => { throw new MessengerError("missing"); });
    const missing = await call(admin, "GET", "/none");
    expect(missing.status).toBe(404);
    for (const [who, channel, person] of [[gina, id, lia], [bo, id, lia], [admin, own.id, lia], [admin, id, "p1"], [admin, "none", lia]] as const) {
      const got = await call(who, "DELETE", `/${channel}/people/${person}`);
      expect([got.status, JSON.stringify(got.body)], `${channel} ${person}`).toEqual([404, JSON.stringify(missing.body)]);
      expect(unlink).toHaveBeenLastCalledWith(who, channel, person);
    }
  });
});

describe("an invitation", () => {
  it("is sent for the bot asked, and says until when", async () => {
    const { call, admin, lia, shared, deps, hidden } = fixture(), { id } = shared();
    expect(await call(admin, "POST", `/${id}/invites`, { person: lia, bot: "quotes" })).toEqual({ status: 201, body: { until: 9 } });
    expect(vi.mocked(deps.people.invite).mock.calls).toEqual([[admin, lia, id, "quotes"]]);
    hidden.add("quotes");
    expect(await call(admin, "POST", `/${id}/invites`, { person: lia, bot: "quotes" })).toMatchObject({ status: 400, body: { code: "target" } });
    vi.mocked(deps.people.invite).mockRejectedValueOnce(new MessengerError("mail"));
    expect(await call(admin, "POST", `/${id}/invites`, { person: lia })).toMatchObject({ status: 502, body: { code: "mail", error: expect.stringContaining("e-mail") } });
  });
});

describe("a person named by the key the map carries", () => {
  it("is who that key is, to whom the reader sees, for undoing and inviting", async () => {
    const { call, admin, lia, shared, deps } = fixture(), { id } = shared();
    expect((await call(admin, "DELETE", `/${id}/people/p_lia`)).status).toBe(200);
    expect((await call(admin, "POST", `/${id}/invites`, { person: "p_lia" })).status).toBe(201);
    expect(vi.mocked(deps.people.unlinkFrom).mock.calls).toEqual([[admin, id, lia]]);
    expect(vi.mocked(deps.people.invite).mock.calls).toEqual([[admin, lia, id, undefined]]);
  });

  it("goes on as written when nobody answers to it, so that it is refused like anyone who is not there", async () => {
    const { call, admin, shared, deps } = fixture(), { id } = shared();
    await call(admin, "DELETE", `/${id}/people/p_hidden`);
    await call(admin, "POST", `/${id}/invites`, { person: "p_hidden" });
    expect(vi.mocked(deps.people.unlinkFrom).mock.calls).toEqual([[admin, id, "p_hidden"]]);
    expect(vi.mocked(deps.people.invite).mock.calls).toEqual([[admin, "p_hidden", id, undefined]]);
  });

  it("is not looked up for an invitation by who may not ask", async () => {
    const { call, bo, gina, desk, shared, deps } = fixture(), { id } = shared("simulated", { at: "unit", id: desk });
    expect((await call(gina, "POST", `/${id}/invites`, { person: "p_lia" })).status).toBe(403);
    expect((await call(bo, "POST", `/${id}/invites`, { person: "p_lia" })).status).toBe(404);
    expect(deps.personByKey).not.toHaveBeenCalled();
  });
});

describe("the simulated channel", () => {
  it("takes a message of a made-up contact or of the person's own, once it is on", async () => {
    const { call, admin, on, shared, simulated } = fixture(), off = shared(), write = vi.spyOn(simulated.service(off.id), "write");
    expect(await call(admin, "POST", `/${off.id}/simulate`, { as: "me", text: "hi" })).toMatchObject({ status: 409, body: { code: "off" } });
    expect(write).not.toHaveBeenCalled();
    const id = await on(), wrote = vi.spyOn(simulated.service(id), "write");
    expect((await call(admin, "POST", `/${id}/simulate`, { as: "contact", name: "Ana", text: "hi" })).status).toBe(201);
    expect((await call(admin, "POST", `/${id}/simulate`, { as: "me", text: "hello" })).status).toBe(201);
    const [contact, me] = wrote.mock.calls.map(([news]) => news);
    expect(contact).toMatchObject({ is: "message", text: "hi", from: { name: "Ana" }, conversation: { kind: "direct" } });
    expect(me).toMatchObject({ text: "hello", from: { id: `person:${admin}`, name: "Admin" } });
    // A made-up name never reaches the identity a person writes with.
    await call(admin, "POST", `/${id}/simulate`, { as: "contact", name: `person:${admin}`, text: "hi" });
    expect(wrote.mock.calls[2]![0].from.id).not.toBe(`person:${admin}`);
    for (const body of [{ as: "contact", text: "x" }, { as: "me", text: "" }, { as: "me", text: "x".repeat(5_000) }, { as: "lia", text: "x" }]) expect((await call(admin, "POST", `/${id}/simulate`, body)).status).toBe(400);
  });

  it("never writes as another person", async () => {
    const { call, admin, lia, on, linked, store } = fixture(), id = await on(), ask = () => call(admin, "POST", `/${id}/simulate`, { as: "contact", name: "Ana", text: "hi" });
    const { from } = (await ask()).body as { from: string };
    linked.set(`simulated/${store.refOf("simulated", from)}`, lia);
    expect(await ask()).toMatchObject({ status: 403, body: { code: "other-person" } });
    linked.set(`simulated/${store.refOf("simulated", from)}`, admin);
    expect((await ask()).status).toBe(201);
  });

  it("is the only kind that takes one", async () => {
    const { call, admin, on } = fixture(), id = await on("wired");
    expect(await call(admin, "POST", `/${id}/simulate`, { as: "me", text: "hi" })).toMatchObject({ status: 400, body: { code: "simulated" } });
  });
});

it("shows the templates to who manages the channel, and to who only sees it how many are on", async () => {
  const { call, admin, gina, desk, shared, messengers } = fixture(), { id } = shared("simulated", { at: "unit", id: desk });
  expect((await call(admin, "GET", `/${id}/templates`)).body).toEqual({ revision: 1, templates: [expect.objectContaining({ name: "order", text: "Ready.", on: false, changed: false, mark: expect.any(String) })] });
  messengers.setTemplates(admin, id, 1, [{ name: "order", language: "pt_BR", mark: "m", category: "utility", reminder: false }]);
  expect((await call(gina, "GET", `/${id}/templates`)).body).toEqual({ count: 1 });
});

describe("a kind its service forbids", () => {
  it("opens nothing until who connects accepts the risk, each time, and says who did", async () => {
    const { call, admin, db, shared, messengers, connections, heard } = fixture({ forbidden: true }), { id } = shared("risky");
    const refused = await call(admin, "POST", `/${id}/connect`, { revision: 1, fields: {} });
    expect([refused.status, refused.body.code]).toEqual([400, "risk"]);
    expect([messengers.channel(id)!.on, messengers.channel(id)!.revision, connections.stateOf(id).is, heard.length]).toEqual([false, 1, "off", 0]);
    const done = await call(admin, "POST", `/${id}/connect`, { revision: 1, fields: {}, accept: true });
    expect(done.status).toBe(200);
    await vi.waitFor(() => expect(connections.stateOf(id).is).toBe("on"));
    const [event] = readAudit(db, { limit: 50 }).events.filter(({ event, details }) => event === "agents.messenger-changed" && details.risk === "accepted");
    expect(event).toMatchObject({ actor: admin });
    expect((await call(admin, "POST", `/${id}/connect`, { revision: messengers.channel(id)!.revision, fields: {} })).status).toBe(400);
  });

  it("refuses a limit that is not a whole number it takes, instead of going by the default in silence", async () => {
    const { call, admin, shared, messengers } = fixture({ forbidden: true }), { id } = shared("risky");
    for (const perHour of ["ten", "0", "1.5", "-1"]) {
      const { status, body } = await call(admin, "POST", `/${id}/connect`, { revision: 1, fields: { perHour }, accept: true });
      expect([status, body.field], perHour).toEqual([400, "perHour"]);
    }
    expect(messengers.channel(id)!.on).toBe(false);
  });

  it("says which kinds need the acceptance, and each limit with its default", async () => {
    const { call, admin } = fixture({ forbidden: true });
    const kinds = (await call(admin, "GET", "/kinds")).body.kinds as { kind: string; risky?: true; fields: unknown[] }[];
    expect(kinds.filter((one) => one.risky).map((one) => one.kind)).toEqual(["risky"]);
    expect(kinds.find((one) => one.kind === "risky")!.fields).toEqual([{ name: "perHour", secret: false, optional: true, limit: { usual: 4, least: 1, looser: "over" } }]);
  });

  it("names the account, and the name verified for it, to who manages the channel alone, and says to who sees it until when it starts nothing", async () => {
    const { call, admin, gina, desk, shared, connections, heard } = fixture({ forbidden: true }), { id } = shared("risky", { at: "unit", id: desk });
    await call(admin, "POST", `/${id}/connect`, { revision: 1, fields: {}, accept: true });
    await vi.waitFor(() => expect(connections.stateOf(id).is).toBe("on"));
    expect((await call(admin, "GET", `/${id}`)).body).toMatchObject({ address: "front_desk_bot", accountName: "Acme Goods" });
    expect((await call(gina, "GET", `/${id}`)).body).not.toHaveProperty("address");
    expect((await call(gina, "GET", `/${id}`)).body).not.toHaveProperty("accountName");
    expect(JSON.stringify((await call(gina, "GET", "")).body)).not.toContain("Acme Goods");
    expect((await call(admin, "GET", `/${id}`)).body).not.toHaveProperty("limited");
    heard[0]!.state({ is: "on", limited: { until: 5_000 } });
    await vi.waitFor(async () => expect((await call(gina, "GET", `/${id}`)).body).toMatchObject({ limited: { until: 5_000 } }));
    // What is owed to the service is not this: the service did not limit the account.
    heard[0]!.state({ is: "on", limited: { until: null, why: "payment" } });
    await vi.waitFor(async () => expect((await call(gina, "GET", `/${id}`)).body).not.toHaveProperty("limited"));
  });
});
