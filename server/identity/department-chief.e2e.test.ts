// A person's Chiefs of Staff in server mode (2026-12-17-14): one for each department, and the department's room finds its
// own person's. Two people, on the real server.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; chiefOfStaff?: boolean };
type Room = { id: string; chiefAbsent: { botId: string; name: string } | null };

let server: IdentityServer;
let owner: string, ana: string, bia: string, caio: string;

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  ana = server.cookieFor(["bots.create", "bots.manage", "rooms.create"]);
  bia = server.cookieFor(["bots.create", "bots.manage", "rooms.create"]);
  caio = server.cookieFor([]);
}, 120_000);
afterAll(async () => { await server?.stop(); });

async function make(cookie: string, name: string, section: string, shared = false): Promise<Bot> {
  const made = await server.answer("POST", "/api/bots", cookie, {}, { name, section });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  const bot = made.body.bot as Bot;
  if (shared) expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, cookie, {}, { everyone: "chat", people: {} })).status).toBe(200);
  return bot;
}
const patch = (cookie: string, bot: Bot, body: unknown) => server.answer("PATCH", `/api/bots/${bot.id}`, cookie, {}, body);
const crown = async (cookie: string, bot: Bot) => {
  const patched = await patch(cookie, bot, { chiefOfStaff: true });
  expect(patched.status, JSON.stringify(patched.body)).toBe(200);
};
const state = async (cookie: string) => (await server.answer("GET", "/api/bots", cookie)).body as { bots: Bot[]; groups: Room[] };
const chiefs = async (cookie: string, among: Bot[]) => {
  const seen = (await state(cookie)).bots;
  return among.filter((bot) => seen.find((one) => one.id === bot.id)?.chiefOfStaff).map((bot) => bot.id);
};
/** A group holding these bots, with the first as its coordinator (ADR 0033). */
async function coordinate(lead: { id: string }, others: Array<{ id: string }>) {
  const asOwner = async (method: string, path: string, body?: unknown) => {
    const answered = await server.answer(method, path, owner, {}, body);
    expect(answered.status, `${method} ${path}: ${JSON.stringify(answered.body)}`).toBeLessThan(300);
    return answered.body as { unit: { id: string }; person: { id: string } };
  };
  const unit = (await asOwner("POST", "/api/org/units", { name: "Ledger team" })).unit.id;
  await asOwner("PUT", `/api/org/units/${unit}/people/${(await asOwner("GET", "/api/identity/me")).person.id}`, { role: "responsible" });
  for (const one of [lead, ...others]) await asOwner("PUT", `/api/bots/${one.id}/unit`, { unitId: unit });
  await asOwner("PUT", `/api/org/units/${unit}/coordinator`, { botId: lead.id });
}
async function room(cookie: string, name: string, members: Bot[], section: string): Promise<Room> {
  const made = await server.answer("POST", "/api/groups", cookie, {}, { name, memberIds: members.map((bot) => bot.id), section });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  return made.body.group as Room;
}
const absent = async (cookie: string, id: string) => (await state(cookie)).groups.find((one) => one.id === id)?.chiefAbsent;

describe("a group's room", () => {
  it("offers the group's coordinator, and tells nobody who cannot see that bot", async () => {
    const chief = await make(ana, "Lead", "Ops");
    const clerk = await make(ana, "Clerk", "Ops", true);
    await coordinate(chief, [clerk]);
    const hall = await room(ana, "Ops hall", [clerk], "Ops");
    expect(await absent(ana, hall.id)).toEqual({ botId: chief.id, name: "Lead" });
    // Caio reads the room, whose one bot is shared with everyone, and not Ana's coordinator, which is Ana's alone.
    expect((await state(caio)).groups.map((one) => one.id)).toContain(hall.id);
    expect(await absent(caio, hall.id)).toBeNull();
    // The live stream says no more than the read did.
    const stream = server.stream(caio);
    expect((await server.answer("PATCH", `/api/groups/${hall.id}`, owner, {}, { name: "Ops floor" })).status).toBe(200);
    const frame = await stream.waitFor((one) => (one.data.group as { name?: string } | undefined)?.name === "Ops floor");
    expect((frame.data.group as Room).chiefAbsent).toBeNull();
    stream.close();
    // Whoever manages bots sees every bot, the coordinator too.
    expect(await absent(owner, hall.id)).toEqual({ botId: chief.id, name: "Lead" });
  });
});

describe("a person's Chiefs of Staff", () => {
  it("are one for each department, apart from another person's, and last a restart", async () => {
    const sales = await make(ana, "Vera", "Sales"), support = await make(ana, "Sol", "Support"), second = await make(ana, "Sam", "Sales");
    const hers = await make(bia, "Bo", "Sales");
    await crown(ana, sales);
    await crown(ana, support);
    await crown(bia, hers);
    expect(await chiefs(ana, [sales, support, second])).toEqual([sales.id, support.id]);
    await server.restart();
    expect(await chiefs(ana, [sales, support, second])).toEqual([sales.id, support.id]);
    await crown(ana, second);
    expect(await chiefs(ana, [sales, support, second])).toEqual([support.id, second.id]);
    expect(await chiefs(bia, [hers])).toEqual([hers.id]);
    // Without bots.manage, which shows every bot's settings, a person sees neither one's private Chief.
    const theirs = (await state(caio)).bots.map((bot) => bot.id);
    expect(theirs).not.toContain(second.id);
    expect(theirs).not.toContain(hers.id);
    // A second crown in Sales by moving one there is refused, and nothing moves.
    const moved = await server.answer("POST", "/api/sidebar-sections", ana, {}, { name: "Sales", botIds: [support.id] });
    expect([moved.status, moved.body.errorKey]).toEqual([409, "serverError.department.oneChief"]);
    expect(await chiefs(ana, [support, second])).toEqual([support.id, second.id]);
  });
});
