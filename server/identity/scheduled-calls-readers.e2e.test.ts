// A scheduled call opens a room with its bots, so it is made, changed, opened and run only by who reads every one of
// them (ADR 0011). Person A made the bots; person B holds server.manage and reads none of them; person C holds it and does.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Room = { id: string; threadId: string; name: string };
type Call = { id: string; name: string; botIds: string[]; schedule: unknown };

describe("a scheduled call and who reads its bots", () => {
  let server: IdentityServer, personA: string, personB: string, personC: string, owner: string;
  let theirs: string[], mine: string[];

  const send = async (cookie: string, method: string, path: string, body: unknown = {}) => {
    const { status, body: answer } = await server.answer(method, path, cookie, {}, body);
    return { status, body: answer };
  };
  const make = async (cookie: string, name: string) => {
    const made = await send(cookie, "POST", "/api/bots", { name });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    return (made.body.bot as { id: string }).id;
  };
  const input = (name: string, botIds: string[], at = Date.now() + 86_400_000) => ({ name, description: name, botIds, durationMinutes: 30, schedule: { type: "once", at } });
  const callsOf = async (cookie: string) => (await send(cookie, "GET", "/api/calendar-calls")).body.calls as Call[];
  const roomsOf = async (cookie: string) => (await send(cookie, "GET", "/api/bots")).body.groups as Room[];
  /** A call with person A's bots, made by someone who may. */
  const scheduled = async (name: string) => {
    const made = await send(personA, "POST", "/api/calendar-calls", input(name, theirs));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    return made.body.call as Call;
  };
  const MISSING = { status: 404, body: { error: "no such scheduled call" } };

  beforeAll(async () => {
    server = await startIdentityServer();
    personA = server.cookieFor(["bots.create", "rooms.create", "server.manage"]);
    personB = server.cookieFor(["bots.create", "rooms.create", "server.manage"]);
    personC = server.cookieFor(["bots.create", "rooms.create", "server.manage"]);
    owner = server.ownerCookie();
    theirs = [await make(personA, "First"), await make(personA, "Second")];
    mine = [await make(personC, "Third"), await make(personC, "Fourth")];
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("is not made with bots the person does not read", async () => {
    for (const cookie of [personB, owner]) expect((await send(cookie, "POST", "/api/calendar-calls", input("Refused", theirs))).status).toBe(404);
    // An id in another form is the same bot, and one no bot has is answered alike.
    const nested = await send(personB, "POST", "/api/calendar-calls", { ...input("Refused", theirs), botIds: theirs.map((id) => [id]) });
    expect(nested.status).toBe(404);
    expect(await send(personB, "POST", "/api/calendar-calls", input("Refused", ["no-such-bot"]))).toEqual(nested);
    expect((await callsOf(personA)).map((call) => call.name)).not.toContain("Refused");
  });

  it("is not changed into one with them, nor changed at all when it is not theirs to read", async () => {
    const own = (await send(personC, "POST", "/api/calendar-calls", input("C's own", mine))).body.call as Call;
    expect((await send(personC, "PATCH", `/api/calendar-calls/${own.id}`, { botIds: theirs })).status).toBe(404);
    const call = await scheduled("A's call");
    for (const cookie of [personB, owner]) expect(await send(cookie, "PATCH", `/api/calendar-calls/${call.id}`, { name: "Renamed" })).toEqual(MISSING);
    expect((await callsOf(personA)).find((one) => one.id === call.id)?.name).toBe("A's call");
  });

  it("opens no room and shows no line of one", async () => {
    const call = await scheduled("Opened by A"), said = `said by A ${randomUUID()}`;
    const room = (await send(personA, "POST", `/api/calendar-calls/${call.id}/room`)).body.group as Room;
    expect((await send(personA, "POST", `/api/groups/${room.id}/messages`, { text: said, threadId: room.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
    for (const cookie of [personB, owner]) {
      const answer = await send(cookie, "POST", `/api/calendar-calls/${call.id}/room`);
      expect(JSON.stringify(answer.body).includes(said), "the room's lines reached someone who does not read it").toBe(false);
      expect(answer).toEqual(MISSING);
    }
  });

  it("runs nothing at its time once who scheduled it no longer reads the bots", async () => {
    const manager = server.cookieFor(["bots.manage", "bots.create"]);
    const { email } = (await send(personC, "GET", "/api/identity/me")).body.person as { email: string };
    const key = ((await send(manager, "GET", "/api/team/people")).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
    const give = async (level?: "chat") => {
      for (const id of theirs) expect((await send(manager, "PUT", `/api/bots/${id}/access`, { everyone: "none", people: level ? { [key]: level } : {} })).status).toBe(200);
    };
    const at = Date.now() + 6_000, lost = `Lost ${randomUUID()}`, kept = `Kept ${randomUUID()}`;
    await give("chat");
    expect((await send(personC, "POST", "/api/calendar-calls", input(lost, theirs, at))).status).toBe(201);
    expect((await send(personA, "POST", "/api/calendar-calls", input(kept, theirs, at))).status).toBe(201);
    await give();
    expect(Date.now(), "the access changed before its time").toBeLessThan(at);
    // Person A's own call, due at the same moment, says when that moment has passed.
    await expect.poll(async () => (await roomsOf(personA)).map((room) => room.name), { timeout: 20_000 }).toContain(kept);
    expect((await roomsOf(personA)).map((room) => room.name)).not.toContain(lost);
  }, 40_000);

  it("is listed by its time alone to who does not read its bots, who may delete it", async () => {
    const call = await scheduled("Listed"), kept = await scheduled("Kept");
    for (const cookie of [personB, owner]) {
      const answer = (await send(cookie, "GET", "/api/calendar-calls")).body;
      expect((answer.calls as Call[]).find((one) => one.id === call.id)).toEqual({ id: call.id, schedule: call.schedule });
      for (const hidden of ["Listed", ...theirs]) expect(JSON.stringify(answer).includes(hidden), hidden).toBe(false);
    }
    expect((await callsOf(personA)).find((one) => one.id === call.id)).toEqual(call);
    expect(await send(personB, "DELETE", `/api/calendar-calls/${call.id}`)).toEqual({ status: 200, body: { ok: true } });
    const left = (await callsOf(personA)).map((one) => one.id);
    expect(left).not.toContain(call.id);
    expect(left).toContain(kept.id);
  });

  it("control: who reads them makes, changes, opens, lists and has it run", async () => {
    const name = `Control ${randomUUID()}`;
    const made = await send(personC, "POST", "/api/calendar-calls", input(name, mine));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const { id } = made.body.call as Call;
    expect((await callsOf(personC)).map((one) => one.id)).toContain(id);
    expect((await send(personC, "PATCH", `/api/calendar-calls/${id}`, { schedule: { type: "once", at: Date.now() + 1_500 } })).status).toBe(200);
    await expect.poll(async () => (await roomsOf(personC)).map((room) => room.name), { timeout: 20_000 }).toContain(name);
    expect((await send(personC, "POST", `/api/calendar-calls/${id}/room`)).status).toBe(200);
  }, 30_000);
});
