// GET /api/studio on the real server in server mode (2026-12-27-85): for each kind of person, every id and name in it is
// already in an answer the same person gets from the routes of today's screens, and a bot they don't see is in no text.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { nameFromEmail } from "../../shared/bot-owner.ts";
import { parseNodeId, studioViewSchema, type StudioView } from "../../shared/studio.ts";
import { CHANNELS_DB_FILE } from "../event-channels/db.ts";
import { personKeyOf } from "../person-key.ts";
import { startFakeConnectedApps } from "../testing/fake-connected-apps.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const EVERYTHING: Permission[] = ["org.manage", "connectors.manage", "bots.manage", "bots.create", "bots.trust", "server.manage", "people.manage", "webhooks.create", "routines.create"];
const PROFILES = ["owner", "administrator", "orgOnly", "connectorsOnly", "peopleOnly", "responsible", "member", "ungrouped", "botOwner"] as const;
type Profile = (typeof PROFILES)[number];

let server: IdentityServer, apps: Awaited<ReturnType<typeof startFakeConnectedApps>>;
let who: Record<Profile, string>, invited: string;
const bots: Record<string, string> = {};
let south: string, desk: string, line: string;
/** Of the address of one of the channels, the only one that has it. */
let secret: string;
const INVITED = "waiting@example.test", TEAM = "Setor-Pretendido";
const OPEN_INVITE = "open-invitation-row";

const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = await server.answer(method, path, cookie, {}, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
  return answer.body as any;
};
const idOf = async (cookie: string) => (await ok(cookie, "GET", "/api/identity/me")).person.id as string;
const studio = async (cookie: string): Promise<StudioView> => studioViewSchema.parse(await ok(cookie, "GET", "/api/studio"));

beforeAll(async () => {
  apps = await startFakeConnectedApps();
  for (const app of ["slack", "notion", "linear", "github"]) apps.connected[app] = true;
  server = await startIdentityServer({ ...apps.env, DMZ_GET_WRITES: "throw" });
  const owner = server.ownerCookie(), as = (...permissions: Permission[]) => server.cookieFor(permissions);
  who = {
    owner, administrator: as(...EVERYTHING), orgOnly: as("org.manage"), connectorsOnly: as("connectors.manage"), peopleOnly: as("people.manage"),
    responsible: as("webhooks.create", "routines.create"), member: as("routines.create"), ungrouped: as(), botOwner: as("bots.create", "routines.create"),
  };
  const unit = async (name: string, parentId?: string) => (await ok(owner, "POST", "/api/org/units", { name, ...(parentId ? { parentId } : {}) })).unit.id as string;
  south = await unit("Sul");
  desk = await unit("Balcao do Sul", south);
  const north = await unit("Norte");
  for (const [group, cookie, role] of [[south, who.responsible, "responsible"], [desk, who.member, "member"], [desk, who.responsible, "responsible"], [north, who.administrator, "responsible"]] as const) {
    await ok(owner, "PUT", `/api/org/units/${group}/people/${await idOf(cookie)}`, { role });
  }
  const bot = async (cookie: string, name: string, group?: string) => {
    bots[name] = (await ok(cookie, "POST", "/api/bots", { name })).bot.id;
    if (group) await ok(owner, "PUT", `/api/bots/${bots[name]}/unit`, { unitId: group });
  };
  await bot(owner, "Till-Bot", south);
  await bot(owner, "Desk-Bot", desk);
  await bot(owner, "North-Secret-Bot", north);
  await bot(owner, "Loose-Bot");
  await bot(who.botOwner, "Homemade-Bot");
  await ok(owner, "PUT", `/api/org/units/${desk}/coordinator`, { botId: bots["Desk-Bot"] });

  for (const name of ["notes", "sheets", "archive"]) {
    await ok(owner, "POST", "/api/mcp/servers", { name, command: process.execPath, args: ["--version"] });
    await ok(owner, "PATCH", `/api/mcp/servers/${name}`, { enabled: true });
  }
  await ok(owner, "PUT", "/api/resource-grants/mcp/notes", { scope: "all" });
  await ok(owner, "PUT", "/api/resource-grants/mcp/sheets", { scope: "bots", bots: [bots["Loose-Bot"]], groups: [south] });
  // One to every bot, one to a group and a bot, one to a bot, and github to nobody.
  await ok(owner, "PUT", "/api/resource-grants/app/slack", { scope: "all" });
  await ok(owner, "PUT", "/api/resource-grants/app/notion", { scope: "bots", bots: [bots["Loose-Bot"]], groups: [south] });
  await ok(owner, "PUT", "/api/resource-grants/app/linear", { scope: "bots", bots: [bots["North-Secret-Bot"]] });
  await ok(owner, "PATCH", `/api/bots/${bots["Till-Bot"]}`, { mcpServers: ["notes"] });
  await ok(owner, "PATCH", "/api/config", { features: { skillsLibrary: true } });
  await ok(owner, "POST", "/api/skills-library", { text: "---\nname: till-closing\ndescription: How to close the till.\n---\nCount it twice.\n" });
  await ok(owner, "PATCH", "/api/skills-library/till-closing", { enabled: true });
  await ok(owner, "PATCH", "/api/skills-library/till-closing", { groups: [south] });

  await ok(who.member, "POST", "/api/routines", { name: "Member-Routine", prompt: "SECRET-PROMPT", botId: bots["Desk-Bot"], schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } });
  await ok(owner, "POST", "/api/webhooks", { name: "North-Secret-Hook", prompt: "SECRET-PROMPT", botId: bots["North-Secret-Bot"] });
  await ok(owner, "POST", "/api/agent-links", { toBot: bots["Till-Bot"], from: { kind: "bot", id: bots["Desk-Bot"] } });
  const channel = (name: string, to: object, more: object = {}) => ok(owner, "POST", "/api/event-channels", { edits: [
    { channel: { name, ...more } }, ...flow.nodes.map(({ needs: _needs, ...add }) => ({ add })), ...flow.links.map((link) => ({ link })), ...["north-team", "south-team"].map((slot) => ({ slot, to })),
  ] });
  const { channel: orders } = await channel("Orders", { bots: [bots["Till-Bot"]] });
  ({ secret } = await ok(owner, "POST", `/api/event-channels/${orders.id}/secret`, { revision: orders.revision, confirmed: true }));
  expect(secret).toMatch(/^.{20,}$/u);
  // Paused by the server, which is the only kind of pause that says why.
  const events = new DatabaseSync(join(dirname(server.dumpPath), CHANNELS_DB_FILE));
  try { events.prepare("UPDATE channels SET state = 'paused', paused_reason = 'key-lost' WHERE id = ?").run(orders.id); } finally { events.close(); }
  await channel("Group-Orders", { unit: south }, { unit: south });
  await channel("North-Secret-Channel", { bots: [bots["North-Secret-Bot"]] });

  // Two people linked on a channel of the company, by their own code each: one manages it and one does not.
  const operate = (operation: object) => server.answer("POST", "/api/studio/apply", owner, {}, { operations: [operation] });
  const adding = { op: "add_channel", kind: "simulated", name: "Front-Line", place: { at: "company" }, bot: { own: true } };
  expect((await operate(adding)).status).toBe(200);
  line = (await ok(owner, "GET", "/api/messengers")).channels[0].id;
  await ok(owner, "POST", `/api/messengers/${line}/connect`, { revision: 1, fields: {} });
  for (const cookie of [who.administrator, who.member]) {
    const id = await idOf(cookie);
    await ok(cookie, "GET", "/api/bots");
    server.database((db) => {
      db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now());
      db.prepare("INSERT INTO person_email_proofs (person_id, email, how, at) SELECT id, email, 'sign-in', 1 FROM people WHERE id = ?").run(id);
    });
    const { id: asked, code } = await ok(cookie, "POST", "/api/me/messengers/codes", { channel: line });
    await ok(owner, "POST", `/api/messengers/${line}/simulate`, { as: "contact", name: `SECRET-ACCOUNT-${id.slice(0, 4)}`, text: code });
    await vi.waitFor(async () => { expect((await ok(cookie, "GET", "/api/me/messengers")).codes[0].from).not.toBeNull(); }, { timeout: 20_000, interval: 100 });
    await ok(cookie, "POST", `/api/me/messengers/codes/${asked}/confirm`, {});
  }

  // Someone invited, with a group asked for, which no screen says.
  const wanted = await unit(TEAM), asked = await idOf(who.botOwner);
  server.database((db) => {
    const inviter = db.prepare("SELECT id FROM people WHERE profile_id = 'owner'").get()!.id as string, id = "invited-person";
    db.prepare("INSERT INTO people (id, email, name, role, profile_id, state, created_at, updated_at) VALUES (?, ?, 'Waiting-Name', 'member', 'member', 'invited', 1, 1)").run(id, INVITED);
    db.prepare(`INSERT INTO person_arrivals (person_id, unit_id, role, unit_state, "by", created_at) VALUES (?, ?, 'member', 'waits', ?, 1)`).run(id, wanted, inviter);
    // Someone here with an invitation to a messenger nobody opened, and a request of their arrival that could not be done.
    db.prepare("INSERT INTO messenger_codes (id, kind, person_id, channel, code_ref, created_by, created_at, expires_at) VALUES (?, 'invite', ?, ?, 'no-code', ?, 1, ?)").run(OPEN_INVITE, asked, line, inviter, Date.now() + 86_400_000);
    db.prepare(`INSERT INTO person_arrivals (person_id, unit_id, role, unit_state, "by", created_at) VALUES (?, ?, 'member', 'denied', ?, 1)`).run(asked, wanted, inviter);
    db.prepare("INSERT INTO person_arrival_channels (person_id, channel, state) VALUES (?, ?, 'mail')").run(asked, line);
    invited = id;
  });
}, 180_000);
afterAll(async () => { await server?.stop(); await apps?.close(); });

type Told = { all: Set<string>; ofBot: Map<string, Set<string>> };
/** Every text in what today's screens answer this person (ids, names, each person's key), and apart, what the settings
 * screens of each bot say of what it has. */
async function told(cookie: string): Promise<Told> {
  const read = async (path: string, into: Set<string>) => {
    const walk = (value: unknown): void => {
      if (typeof value === "string") { into.add(value); into.add(personKeyOf(value)); }
      else if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") for (const [key, one] of Object.entries(value)) { into.add(key); walk(one); }
    };
    const { status, body } = await server.answer("GET", path, cookie);
    if (status === 200) walk(body);
    return { status, body: body as any };
  };
  const all = new Set<string>(), ofBot = new Map<string, Set<string>>();
  for (const path of ["/.well-known/dmzbot/environment", "/api/org", "/api/resource-grants", "/api/team-computers", "/api/agent-links", "/api/event-channels", "/api/routines", "/api/webhooks", "/api/app-triggers", "/api/messengers", "/api/me/messengers"]) await read(path, all);
  // Someone who chose no name goes by their own address, as on every list of people.
  all.add(nameFromEmail((await read("/api/identity/me", all)).body.person.email));
  for (const { email } of (await read("/api/identity/people", all)).body.people ?? []) all.add(nameFromEmail(email));
  // A resource of the company is `mcp:<name>` or `app:<name>` in its own list, and the name alone here.
  for (const one of Array.from(all)) if (/^(?:mcp|app):/u.test(one)) all.add(one.slice("mcp:".length));
  for (const { id } of (await read("/api/bots", all)).body.bots as { id: string }[]) {
    const own = new Set<string>();
    ofBot.set(`bot:${id}`, own);
    for (const part of ["skills", "resources"]) await read(`/api/bots/${id}/${part}`, own);
    // The index has a fixed name, which its answer does not repeat.
    if ((await read(`/api/bots/${id}/memory`, own)).status === 200) own.add("MEMORY.md");
  }
  return { all, ofBot };
}
const invitedNode = () => `person:${personKeyOf(invited)}`;
const SETTINGS = new Set(["mcp", "app", "skill", "memory"]), OF_EVENTS = new Set(["event-filter", "event-address", "event-secret", "event-mandate"]);
const EVENT_LINE = "event-channel-link:";

describe("the Studio's reading beside today's screens", () => {
  it.each(PROFILES)("tells %s nothing their own screens don't", async (profile) => {
    const cookie = who[profile], view = await studio(cookie), known = await told(cookie);
    expect(view.unavailable).toEqual([]);
    const missing: string[] = [];
    const check = (what: string, text: string) => { if (!known.all.has(text)) missing.push(`${what}: ${text}`); };
    const ids = new Set(view.nodes.map((node) => node.id));
    for (const node of view.nodes) {
      const { kind, id } = parseNodeId(node.id)!;
      // One node for the people no group shows, with a name of its own and nobody's.
      if (kind === "people") { expect(node).toMatchObject({ id: "people:others", name: "Other people" }); continue; }
      if (kind !== "company") check(kind, id);
      check(`${kind} name`, node.name);
    }
    for (const place of view.places) for (const id of [place.node, place.parent]) expect(ids).toContain(id);
    for (const item of view.items) {
      expect(ids.has(item.holder) || view.links.some((link) => link.id === item.holder), item.holder).toBe(true);
      // Codes the screen puts in words: the web, which everyone has, and what a link of a channel may do.
      if (item.id === `${item.holder}/person-channel/web` || item.family === "channel-permission") continue;
      // Of a channel of events, told against its own routes below.
      if (OF_EVENTS.has(item.family)) continue;
      const settings = SETTINGS.has(item.family) ? known.ofBot.get(item.holder) : undefined;
      if (!(settings ?? known.all).has(item.name)) missing.push(`${item.holder} ${item.family}: ${item.name}`);
      if (item.origin.from !== undefined) expect(ids).toContain(item.origin.from);
    }
    for (const link of view.links) {
      // One of events is made of the channel, the slot and who is in it, each told on its own.
      if (link.id.startsWith(EVENT_LINE)) for (const part of [parseNodeId(link.from)!.id, link.id.split("/")[1]!, parseNodeId(link.to)!.id]) check("event line", part);
      else check("link", parseNodeId(link.id)!.id);
      for (const id of [link.from, link.to]) expect(ids).toContain(id);
    }
    expect(missing).toEqual([]);
    expect(JSON.stringify(view)).not.toMatch(/SECRET-PROMPT|Count it twice|--version/u);
  }, 60_000);

  it.each(PROFILES)("tells %s of a channel of events only what its own routes answer them", async (profile) => {
    const cookie = who[profile], view = await studio(cookie), get = (path: string) => server.answer("GET", path, cookie) as Promise<{ status: number; body: any }>;
    for (const { id: node } of view.nodes.filter(({ kind }) => kind === "event-channel")) {
      const { id } = parseNodeId(node)!, lines = new Set(view.links.filter(({ from }) => from === node).map((link) => link.id));
      const of = (family: string) => view.items.filter((item) => item.family === family && (item.holder === node || lines.has(item.holder)));
      const [detail, address, mandate] = [await get(`/api/event-channels/${id}`), await get(`/api/event-channels/${id}/address`), await get(`/api/automations/${id}/mandate`)];
      expect(detail.status).toBe(200);
      const said = view.nodes.find((one) => one.id === node)!;
      expect([said.name, said.state, said.why ?? null]).toEqual([detail.body.channel.name, detail.body.channel.state, detail.body.channel.pausedReason]);
      expect(of("event-address").map(({ name }) => name)).toEqual([detail.body.channel.source.mode]);
      const rules = new Set<string>(detail.body.flow.nodes.flatMap((one: { cases?: { when: object[] }[]; by?: string; to?: { value?: string }[] }) => [
        ...(one.cases ?? []).flatMap(({ when }) => when), ...(one.by ? one.to!.map(({ value }) => ({ field: one.by, is: "equals", value })) : []),
      ]).map((rule: object) => JSON.stringify(rule)));
      expect(of("event-filter").length).toBeGreaterThan(0);
      for (const { filter } of of("event-filter")) for (const rule of (filter as object[][]).flat()) expect(rules).toContain(JSON.stringify(rule));
      const may = detail.body.channel.canChange === true;
      expect(of("event-secret").map(({ state }) => state)).toEqual(may ? [address.status === 200 ? "kept" : "missing"] : []);
      expect(of("event-mandate").map(({ name, state }) => [name, state])).toEqual(may ? [[mandate.body.responsible.name, "none"]] : []);
      if (may) expect(mandate).toMatchObject({ status: 200, body: { mandate: null } });
    }
    expect(JSON.stringify(view)).not.toContain(secret);
  }, 60_000);

  it.each(PROFILES)("gives %s of each bot the servers and the apps its own route says are released to it, no more and no less", async (profile) => {
    const view = await studio(who[profile]), read = view.nodes.filter(({ kind, items }) => kind === "bot" && !items);
    const seen = new Set<string>();
    for (const { id } of read) {
      const { mcp, apps: every } = await ok(who[profile], "GET", `/api/bots/${parseNodeId(id)!.id}/resources`) as { mcp: { name: string; released: boolean }[]; apps: { slug: string; released: boolean }[] };
      expect(every.map(({ slug }) => slug)).toEqual(expect.arrayContaining(["slack", "notion", "linear", "github"]));
      const released = { mcp: mcp.filter((one) => one.released).map(({ name }) => name).sort(), app: every.filter((one) => one.released).map(({ slug }) => slug).sort() };
      for (const family of ["mcp", "app"] as const) {
        expect(view.items.filter((item) => item.holder === id && item.family === family).map(({ name }) => name).sort(), `${id} ${family}`).toEqual(released[family]);
        for (const name of released[family]) seen.add(name);
      }
    }
    // One to every bot, one to a group and a bot, one to nobody.
    if (profile === "owner") expect([...seen].sort()).toEqual(["linear", "notes", "notion", "sheets", "slack"]);
  }, 60_000);

  it.each(PROFILES)("shows %s everyone of the People screen when they have it, and otherwise nobody invited nor how many", async (profile) => {
    const cookie = who[profile], view = await studio(cookie), listed = await server.answer("GET", "/api/identity/people", cookie);
    const others = view.places.filter((place) => place.parent === "people:others");
    expect(listed.status).toBe(["owner", "administrator", "peopleOnly"].includes(profile) ? 200 : 403);
    if (listed.status === 200) {
      const people = (listed.body as { people: { id: string }[] }).people.map(({ id }) => `person:${personKeyOf(id)}`);
      expect(people.filter((id) => !view.places.some((place) => place.node === id))).toEqual([]);
      expect(new Set(others.map((place) => place.node)).size).toBe(others.length);
      for (const { node } of others) expect(view.places.filter((place) => place.node === node)).toHaveLength(1);
      expect(view.places.filter((place) => place.node === invitedNode())).toMatchObject([{ parent: "people:others" }]);
      expect(view.nodes.find((node) => node.id === invitedNode())).toMatchObject({ name: INVITED, state: "invited" });
    } else {
      expect(others).toEqual([]);
      expect(JSON.stringify(view)).not.toMatch(new RegExp(`people:others|${INVITED}|Waiting-Name|${personKeyOf(invited)}`));
    }
    // The group asked for is a group like the others: nothing ties it to them.
    const group = view.nodes.find((node) => node.name === TEAM)!;
    expect(view.places.filter((place) => place.parent === group.id || (place.node === invitedNode() && place.parent !== "people:others"))).toEqual([]);
  }, 60_000);

  it.each(PROFILES)("tells %s of their own channels what their page tells, and of others' only who the contacts of a channel they manage name", async (profile) => {
    const cookie = who[profile], me = `person:${personKeyOf(await idOf(cookie))}`, view = await studio(cookie), items = view.items.filter((item) => item.family === "person-channel");
    const { channels } = await ok(cookie, "GET", "/api/me/messengers") as { channels: { id: string; linked: boolean }[] };
    const mine = items.filter((item) => item.holder === me && !item.id.endsWith("/web"));
    expect(mine.map(({ id, state }) => [id, state === "linked"])).toEqual(channels.map(({ id, linked }) => [`${me}/person-channel/${id}`, linked]));
    const contacts = await server.answer("GET", `/api/messengers/${line}/contacts`, cookie);
    const named = contacts.status === 200 ? (contacts.body as { contacts: { person: { id: string } | null }[] }).contacts.flatMap(({ person }) => (person ? [`person:${personKeyOf(person.id)}`] : [])) : [];
    expect(named).toHaveLength(["owner", "administrator", "connectorsOnly"].includes(profile) ? 2 : 0);
    const nodes = new Set(view.nodes.map(({ id }) => id));
    expect(items.filter((item) => item.holder !== me && !item.id.endsWith("/web")).map(({ holder, state }) => [holder, state]).sort())
      .toEqual(named.filter((id) => id !== me && nodes.has(id)).map((id) => [id, "linked"]).sort());
    const web = items.filter((item) => item.id.endsWith("/web")).map(({ holder }) => holder);
    expect(web.sort()).toEqual(["owner", "administrator", "peopleOnly"].includes(profile) ? view.nodes.filter(({ kind }) => kind === "person").map(({ id }) => id).sort() : [me]);
    // An invitation nobody opened, and what an arrival asked for, are told by no reading (U2): the one asked knows only
    // that a channel of theirs was asked for, as their own page says.
    expect(JSON.stringify(view)).not.toMatch(new RegExp(`SECRET-ACCOUNT|${OPEN_INVITE}`));
    const about = `person:${personKeyOf(await idOf(who.botOwner))}`;
    expect(items.filter((item) => item.holder === about && !item.id.endsWith("/web")).map(({ state }) => state)).toEqual(profile === "botOwner" ? ["asked"] : []);
    expect(view.places.filter((place) => place.node === about && place.parent.startsWith("unit:"))).toEqual([]);
  }, 60_000);

  it.each(PROFILES)("names to %s no bot their list of bots leaves out", async (profile) => {
    const cookie = who[profile], text = JSON.stringify(await studio(cookie));
    const listed = new Set(((await ok(cookie, "GET", "/api/bots")).bots as { id: string }[]).map((bot) => bot.id));
    const everyBot = ((await ok(who.owner, "GET", "/api/bots")).bots as { id: string; name: string }[]);
    for (const [name, id] of [...Object.entries(bots), ...everyBot.map((bot) => [bot.id, bot.id])] as [string, string][]) {
      if (listed.has(id)) continue;
      expect(text).not.toContain(id);
      if (name !== id) expect(text).not.toContain(name);
    }
    if (!listed.has(bots["North-Secret-Bot"]!)) expect(text).not.toContain("North-Secret");
  }, 60_000);

  it("is not empty where the screens are not: the comparison above has something to compare", async () => {
    const all = await studio(who.owner), families = new Set(all.items.map((item) => item.family));
    for (const family of ["mcp", "skill", "memory", "coordination", "event-channel"]) expect(families).toContain(family);
    expect(all.links.filter(({ id }) => !id.startsWith("channel-link:") && !id.startsWith(EVENT_LINE))).toHaveLength(1);
    expect(all.links.filter(({ id }) => id.startsWith(EVENT_LINE))).toHaveLength(6);
    expect(all.items.filter(({ family }) => family === "event-secret").map(({ state }) => state).toSorted()).toEqual(["kept", "missing", "missing"]);
    expect(all.nodes.flatMap(({ why }) => why ?? [])).toEqual(["key-lost"]);
    expect(all.nodes.filter((node) => node.kind === "event-channel")).toHaveLength(3);
    const of = (view: StudioView, bot: string, name: string) => view.items.find((item) => item.holder === `bot:${bots[bot]}` && item.name === name);
    expect(of(all, "Till-Bot", "sheets")!.origin).toEqual({ kind: "blocked", from: `unit:${south}` });
    expect(of(all, "Desk-Bot", "sheets")!.origin).toEqual({ kind: "inherited", from: `unit:${south}` });
    expect(of(all, "Loose-Bot", "sheets")!.origin).toEqual({ kind: "own" });
    expect(of(all, "Desk-Bot", "till-closing")).toBeUndefined();
    expect(of(await studio(who.responsible), "Desk-Bot", "sheets")!.origin).toEqual({ kind: "inherited" });
    const member = await studio(who.member);
    expect(member.nodes.find((node) => node.id === `bot:${bots["Desk-Bot"]}`)).toMatchObject({ items: "withheld" });
    expect(member.items.filter((item) => item.holder === `bot:${bots["Desk-Bot"]}`).map((item) => item.name)).toEqual(["Member-Routine"]);
    expect((await studio(who.botOwner)).nodes.map((node) => node.name)).toContain("Homemade-Bot");
  }, 60_000);
});

describe("reading it by branch", () => {
  const asked = async (cookie: string, ...open: string[]): Promise<StudioView> => studioViewSchema.parse(await ok(cookie, "GET", `/api/studio?open=${open.join(",")}`));

  it("says of a closed branch the names the whole reading says, and of an open one the same items", async () => {
    for (const profile of PROFILES) {
      const whole = await studio(who[profile]), open = `bot:${bots["Till-Bot"]}`, view = await asked(who[profile], open);
      const closed = view.nodes.flatMap(({ id, has }) => Object.entries(has ?? {}).flatMap(([family, names]) => names.map((one) => {
        const [name, key] = typeof one === "string" ? [one, one] : one;
        return [`${id}/${family}/${key}`, name];
      })));
      if (profile === "owner") expect(closed.length).toBeGreaterThan(5);
      const ids = (items: StudioView["items"]) => items.map(({ id, name }) => [id, name]);
      // Of a person, only how many there are.
      const me = `person:${personKeyOf(await idOf(who[profile]))}`, counted = ({ holder }: { holder: string }) => holder.startsWith("person:") && holder !== me;
      expect([...closed, ...ids(view.items)].sort(), profile).toEqual(ids(whole.items.filter((item) => !counted(item))).sort());
      for (const { id, counts } of view.nodes.filter((node) => node.kind === "person")) {
        const theirs = whole.items.filter((item) => item.holder === id && counted(item)).length;
        expect(counts, `${profile} ${id}`).toEqual(theirs ? { "person-channel": theirs } : undefined);
      }
      expect(view.items.every((item) => whole.items.some((one) => JSON.stringify(one) === JSON.stringify(item))), profile).toBe(true);
      expect(view.nodes.map(({ has: _has, counts: _counts, ...node }) => node), profile).toEqual(whole.nodes);
    }
  });

  it("answers for a branch the person does not see as for one that does not exist", async () => {
    const hidden = `bot:${bots["North-Secret-Bot"]}`, none = await asked(who.member, "bot:nobody");
    expect((await studio(who.member)).nodes.map(({ id }) => id)).not.toContain(hidden);
    expect(await asked(who.member, hidden)).toEqual(none);
    // One they see without what it has stays so.
    const kept = (await studio(who.orgOnly)).nodes.find(({ items }) => items === "withheld")!;
    const view = await asked(who.orgOnly, kept.id);
    expect(view.nodes.find(({ id }) => id === kept.id)).toEqual(kept);
    expect(view.items.filter(({ holder }) => holder === kept.id)).toEqual([]);
  });
});

describe("reading it again", () => {
  it("answers 304 while nothing the person sees changed, a bot hidden from them included", async () => {
    const { version } = await studio(who.ungrouped), etag = `"${version}"`;
    const again = (cookie: string) => server.answer("GET", "/api/studio", cookie, { "if-none-match": etag });
    expect(await again(who.ungrouped)).toMatchObject({ status: 304, body: {} });
    await ok(who.owner, "POST", "/api/bots", { name: "Later-Secret-Bot" });
    expect((await again(who.ungrouped)).status).toBe(304);
    await ok(who.owner, "POST", "/api/org/units", { name: "Leste" });
    expect((await again(who.ungrouped)).status).toBe(200);
  }, 60_000);

  it("is for a person in their own browser", async () => {
    expect((await server.answer("GET", "/api/studio")).status).toBe(401);
    expect(server.output()).not.toContain("GET wrote");
  });
});
