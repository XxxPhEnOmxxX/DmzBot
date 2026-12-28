// What is owed, read and changed by its routes (2026-12-27-81, P10), on the real server: a person's request on the screen
// wakes the bot, each reader is given what is theirs, an operator's reading and change are on record, and the open
// screens are told that something changed and no more.
import { dirname } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import type { DemandCounts, DemandReply, DemandsPage } from "../shared/demands.ts";
import { readUsage } from "./usage-ledger.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

let server: IdentityServer, owner: string, admin: string, ana: string, head: string, member: string, op: string, nobody: string, kiwi: string, plum: string, unit: string, own: string;

const send = async (cookie: string, method: string, path: string, body?: unknown) => {
  const { status, body: said } = await server.answer(method, path, cookie, {}, body);
  expect(status, `${method} ${path}: ${JSON.stringify(said)}`).toBeLessThan(300);
  return said as Record<string, any>;
};
const status = async (cookie: string, path: string) => (await server.answer("GET", path, cookie)).status;
const board = async (cookie: string, path: string) => await send(cookie, "GET", path) as unknown as DemandsPage;
const one = async (cookie: string, id: string) => await send(cookie, "GET", `/api/demands/${id}`) as unknown as DemandReply;
const make = async (cookie: string, body: object) => (await send(cookie, "POST", "/api/demands", body) as unknown as DemandReply).demand!;
const act = (cookie: string, id: string, version: number, action: string, more: object = {}) => server.answer("POST", `/api/demands/${id}/actions`, cookie, {}, { action, version, ...more });
const audit = () => server.database((db) => db.prepare("SELECT event, details FROM audit WHERE event LIKE 'agents.line-%' ORDER BY seq").all()).map(({ event }) => String(event));
const settled = (id: string) => vi.waitFor(async () => { const { demand } = await one(ana, id); expect(demand!.status).toMatch(/done|unconfirmed/); return demand!; }, { timeout: 60_000, interval: 150 });

beforeAll(async () => {
  server = await startIdentityServer({}, { features: { singleLine: true } });
  owner = server.ownerCookie();
  [admin, ana, head, member, op, nobody] = [server.cookieFor(["bots.manage"]), ...Array.from({ length: 5 }, () => server.cookieFor([]))] as [string, string, string, string, string, string];
  unit = (await send(owner, "POST", "/api/org/units", { name: "Sul" })).unit.id;
  const listed = (await send(owner, "GET", "/api/team/people")).people as { key: string; email: string }[];
  const me = async (cookie: string) => { const { person } = await send(cookie, "GET", "/api/identity/me"); return { id: person.id as string, key: listed.find((each) => each.email === person.email)!.key }; };
  await send(owner, "PUT", `/api/org/units/${unit}/people/${(await me(head)).id}`, { role: "responsible" });
  await send(owner, "PUT", `/api/org/units/${unit}/people/${(await me(member)).id}`, { role: "member" });
  const team = async (name: string) => {
    const { id } = (await send(owner, "POST", "/api/bots", { name })).bot;
    await send(owner, "PUT", `/api/bots/${id}/unit`, { unitId: unit });
    await send(owner, "PUT", `/api/bots/${id}/access`, { everyone: "none", people: { [(await me(ana)).key]: "chat" } });
    return id as string;
  };
  [kiwi, plum] = [await team("Kiwi"), await team("Plum")];
  await send(owner, "PUT", `/api/bots/${kiwi}/operators`, { operators: [`person:${(await me(op)).key}`] });
  own = (await send(ana, "GET", "/api/bots")).bots.find((bot: any) => bot.defaultBot)?.id;
}, 120_000);
afterAll(async () => { await server?.stop(); });

it("wakes the bot for what a person asks on the screen, tells the open screens, and takes their answer to it", async () => {
  const stream = server.stream(member);
  await stream.waitFor(({ event }) => event === "hello");
  const made = await make(ana, { bot: kiwi, title: "Order shirts", need: "Blue ones" });
  expect(Object.keys((await stream.waitFor(({ event }) => event === "demands")).data).sort()).toEqual(["kind", "seq"]);
  stream.close();
  await settled(made.id);
  expect((await one(ana, made.id)).demand).toMatchObject({ view: "all", title: "Order shirts", events: [{ kind: "opened", by: { kind: "person" } }, { kind: "woken" }, { kind: "closed" }] });

  const hers = await make(ana, { bot: kiwi, title: "Choose a size", owes: "person" });
  expect(hers).toMatchObject({ status: "waiting", yours: true });
  expect((await act(ana, hers.id, hers.version, "answer", { text: "Large" })).status).toBe(200);
  expect(await settled(hers.id)).toMatchObject({ answer: null });
  expect((await board(ana, "/api/demands/mine?closed=1")).demands.map(({ id }) => id).sort()).toEqual([made.id, hers.id].sort());
}, 150_000);

it("gives each reader what is theirs, on every route", async () => {
  const { id, version } = await make(ana, { bot: kiwi, title: "Girassol", need: "Lanterna", owes: "person" });
  const paths = { mine: "/api/demands/mine", bot: `/api/bots/${kiwi}/demands`, unit: `/api/org/units/${unit}/demands`, one: `/api/demands/${id}` };
  const all = async (cookie: string) => Object.fromEntries(await Promise.all(Object.entries(paths).map(async ([name, path]) => [name, await status(cookie, path)])));
  expect(await all(ana)).toEqual({ mine: 200, bot: 200, unit: 404, one: 200 });
  expect(await all(nobody)).toEqual({ mine: 200, bot: 404, unit: 404, one: 404 });
  expect(await all(member)).toEqual({ mine: 200, bot: 200, unit: 200, one: 200 });
  expect(await all(head)).toEqual({ mine: 200, bot: 200, unit: 200, one: 200 });
  expect(await all(admin)).toMatchObject({ mine: 200, bot: 200, one: 200 });
  for (const cookie of [member, head, admin, owner]) for (const path of Object.values(paths)) expect(JSON.stringify((await server.answer("GET", path, cookie)).body)).not.toMatch(/Girassol|Lanterna/);
  expect((await board(member, paths.unit)).demands).toEqual([{ view: "outline", id, label: "", status: "waiting", owner: { id: kiwi, name: "Kiwi" }, version }]);

  expect(audit()).toEqual([]);
  expect((await board(op, paths.bot)).demands).toEqual([expect.objectContaining({ view: "outline", id, opens: true })]);
  expect(audit(), "a list says nothing of what is in them").toEqual([]);
  expect((await one(op, id)).demand).toMatchObject({ view: "all", title: "Girassol" });
  expect(audit()).toEqual(["agents.line-read"]);
  expect((await act(op, id, version, "update", { need: "Marmelo", checkAt: Date.now() + 3_600_000 })).status).toBe(200);
  expect(audit().slice(0, 2)).toEqual(["agents.line-read", "agents.line-demand-changed"]);
  expect((await act(ana, id, version, "update", { title: "Late" })).body).toMatchObject({ errorKey: "serverError.demands.changed" });
  expect((await act(member, id, version + 1, "cancel")).status).toBe(403);
  expect((await act(nobody, id, version + 1, "cancel")).status).toBe(404);
}, 60_000);

it("keeps what a person has with their own bot from everyone else", async () => {
  expect(own).toBeTruthy();
  const { id } = await make(ana, { bot: own, title: "Private", owes: "person" });
  expect((await one(ana, id)).demand).toMatchObject({ title: "Private" });
  for (const cookie of [owner, admin, head]) expect([await status(cookie, `/api/demands/${id}`), await status(cookie, `/api/bots/${own}/demands`)]).toEqual([404, 404]);
  expect((await board(head, `/api/org/units/${unit}/demands`)).demands.map((each) => each.id)).not.toContain(id);
}, 60_000);

it("lets a group's own wait for a bot, be given to one, and undoes the last change through a restart", async () => {
  // With a date of its own, the group's rule leaves it until then (demands-group.e2e.test.ts has the rest).
  const made = await make(member, { unit, title: "Anyone", checkAt: Date.now() + 86_400_000 });
  expect(made).toMatchObject({ status: "unassigned", owner: null, title: "Anyone" });
  expect((await act(head, made.id, 1, "assign", { to: own })).body, "one person's own bot is of no group").toMatchObject({ errorKey: "serverError.demands.unreachable" });
  const given = (await act(head, made.id, 1, "assign", { to: kiwi })).body;
  expect(given).toMatchObject({ demand: { view: "outline", owner: { id: kiwi } } });
  expect(JSON.stringify(given)).not.toContain("Anyone");
  expect((await one(member, made.id)).demand, "in their own line with it").toMatchObject({ view: "all", title: "Anyone" });
  const mine = await make(ana, { bot: kiwi, title: "Move me", owes: "person" });
  expect((await act(ana, mine.id, 1, "cancel")).status).toBe(200);
  await server.restart();
  const back = (await act(ana, mine.id, 2, "undo")).body as unknown as DemandReply;
  expect(back).toMatchObject({ demand: { status: "waiting", owes: "person", version: 3 } });
  expect((await act(ana, mine.id, 3, "assign", { to: plum })).body).toMatchObject({ demand: { owner: { id: plum }, title: "Move me" } });
  await settled(mine.id);
  expect((await send(ana, "GET", "/api/bots")).bots.find((bot: any) => bot.id === plum)).toBeTruthy();
}, 150_000);

it("counts them for who operates or manages the bot, as the usage ledger has their turns", async () => {
  const path = (bot: string) => `/api/bots/${bot}/demands/counts?since=0`, of = async (bot: string) => await send(owner, "GET", path(bot)) as unknown as DemandCounts;
  const statuses = async (some: Record<string, string>) => Object.fromEntries(await Promise.all(Object.entries(some).map(async ([name, cookie]) => [name, await status(cookie, path(kiwi))])));
  expect(await statuses({ op, head, admin, owner, ana, member, nobody })).toEqual({ op: 200, head: 200, admin: 200, owner: 200, ana: 404, member: 404, nobody: 404 });
  expect([await status(ana, path(own)), await status(owner, path(own)), await status(op, path(plum))]).toEqual([200, 404, 404]);
  // The one line a card shows is a helper's work, of no execution.
  await vi.waitFor(async () => {
    const rows = readUsage(dirname(server.dumpPath), { from: new Date(0), to: new Date() }).filter(({ botId, threadId }) => [kiwi, plum].includes(botId) && !threadId.startsWith("line-state")), counts = [await of(kiwi), await of(plum)];
    const sum = (of: (one: DemandCounts["total"]) => number) => counts.reduce((all, { total }) => all + of(total), 0);
    expect(rows.length).toBeGreaterThan(2);
    expect(sum(({ turns }) => turns), "what moved to another bot took its turns with it").toBe(rows.length);
    expect(sum(({ unpriced }) => unpriced)).toBe(rows.filter(({ costUsd }) => costUsd === null).length);
    expect(sum(({ costUsd }) => costUsd ?? 0)).toBeCloseTo(rows.reduce((all, { costUsd }) => all + (costUsd ?? 0), 0), 6);
  }, { timeout: 30_000, interval: 300 });
  const all = JSON.stringify([await of(kiwi), await of(plum)]);
  expect(all).not.toMatch(/shirts|Girassol|Lanterna|Marmelo|Anyone|Move me/);
}, 60_000);
