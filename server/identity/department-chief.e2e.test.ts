// A room finds its group's coordinator, told only to who may see that bot (ADR 0033). Three people, on the real server.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string };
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
const state = async (cookie: string) => (await server.answer("GET", "/api/bots", cookie)).body as { bots: Bot[]; groups: Room[] };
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
