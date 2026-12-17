// A person's Chiefs of Staff in server mode (2026-12-17-14): one for each department, and the department's room finds its
// own person's. Two people, on the real server.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; chiefOfStaff?: boolean };
type Room = { id: string; chiefAbsent: { botId: string; name: string } | null };

let server: IdentityServer;
let owner: string, ana: string, caio: string;

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  ana = server.cookieFor(["bots.create", "bots.manage", "rooms.create"]);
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
async function room(cookie: string, name: string, members: Bot[], section: string): Promise<Room> {
  const made = await server.answer("POST", "/api/groups", cookie, {}, { name, memberIds: members.map((bot) => bot.id), section });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  return made.body.group as Room;
}
const absent = async (cookie: string, id: string) => (await state(cookie)).groups.find((one) => one.id === id)?.chiefAbsent;

describe("a department's room", () => {
  it("names its own person's Chief, and tells nobody who cannot see that bot", async () => {
    const chief = await make(ana, "Lead", "Ops");
    const clerk = await make(ana, "Clerk", "Ops", true);
    await crown(ana, chief);
    const hall = await room(ana, "Ops hall", [clerk], "Ops");
    expect(await absent(ana, hall.id)).toEqual({ botId: chief.id, name: "Lead" });
    // Caio reads the room, whose one bot is shared with everyone, and not Ana's Chief, which is Ana's alone.
    expect((await state(caio)).groups.map((one) => one.id)).toContain(hall.id);
    expect(await absent(caio, hall.id)).toBeNull();
    // The live stream says no more than the read did.
    const stream = server.stream(caio);
    expect((await server.answer("PATCH", `/api/groups/${hall.id}`, owner, {}, { name: "Ops floor" })).status).toBe(200);
    const frame = await stream.waitFor((one) => (one.data.group as { name?: string } | undefined)?.name === "Ops floor");
    expect((frame.data.group as Room).chiefAbsent).toBeNull();
    stream.close();
    // Whoever manages bots sees every bot, the Chief too.
    expect(await absent(owner, hall.id)).toEqual({ botId: chief.id, name: "Lead" });
  });
});
