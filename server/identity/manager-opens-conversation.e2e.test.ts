// Who manages bots configures every bot and gets no conversation with one they do not read (ADR 0011): no chat, no
// message, no room, and nothing of a room already there. Person A made the bots; person B manages bots.
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Listed = { id: string; name: string; threadId: string; tasks: { threadId: string }[] };
type Room = { id: string; name: string; threadId: string; memberIds: string[] };

const NO_CONVERSATION = { status: 404, body: { error: "no such conversation" } };

describe("who manages bots and does not read them", () => {
  let server: IdentityServer;
  let personA: string, personB: string, owner: string;
  /** The first two are person A's alone; `shared` is given to person B, who made the last two. */
  let first: Listed, second: Listed, shared: Listed, third: Listed, fourth: Listed;

  const send = async (cookie: string, method: string, path: string, body: unknown = {}) => {
    const { status, body: answer } = await server.answer(method, path, cookie, {}, body);
    return { status, body: answer };
  };
  const listed = async (cookie: string) => (await send(cookie, "GET", "/api/bots")).body as unknown as { bots: Listed[]; groups: Room[] };
  const make = async (cookie: string, name: string, section: string) => {
    const made = await send(cookie, "POST", "/api/bots", { name });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const bot = made.body.bot as Listed;
    expect((await send(personB, "PATCH", `/api/bots/${bot.id}`, { section })).status).toBe(200);
    return bot;
  };
  const keyOf = async (cookie: string) => {
    const { email } = (await send(cookie, "GET", "/api/identity/me")).body.person as { email: string };
    return ((await send(cookie, "GET", "/api/team/people")).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
  };
  const say = (cookie: string, bot: Listed, text: string, threadId?: string) =>
    send(cookie, "POST", `/api/bots/${bot.id}/messages`, { text, sendId: randomUUID(), ...(threadId ? { threadId } : {}) });
  const openDepartment = (cookie: string, section: string) => send(cookie, "POST", "/api/groups/default", { kind: "department", section });

  /** What the server stored, whoever reads it: read once a later write of person A is on disk, so an earlier one is too. */
  const stored = async () => {
    const data = dirname(server.dumpPath), json = (name: string) => readFileSync(join(data, name), "utf8");
    const witness = ((await send(personA, "POST", "/api/groups", { name: `Witness ${randomUUID()}`, memberIds: [first.id] })).body.group as Room).name;
    await expect.poll(() => json("groups.json").includes(witness), { timeout: 30_000 }).toBe(true);
    const opened = ((await send(personA, "POST", `/api/bots/${first.id}/tasks`, { title: "Witness", select: false })).body.task as { threadId: string }).threadId;
    await expect.poll(() => json("bots.json").includes(opened), { timeout: 30_000 }).toBe(true);
    const events = join(data, "events");
    const db = new DatabaseSync(join(data, "messages.db"), { readOnly: true });
    try {
      return { bots: json("bots.json"), rooms: json("groups.json"), lines: JSON.stringify(db.prepare("SELECT * FROM messages").all()),
        events: existsSync(events) ? readdirSync(events, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".ndjson")).map((name) => readFileSync(join(events, name), "utf8")).join("") : "" };
    } finally { db.close(); }
  };
  const threadsOf = (bots: string, id: string) => {
    const file = JSON.parse(bots) as Listed[] | { bots: Listed[] };
    return (Array.isArray(file) ? file : file.bots).find((bot) => bot.id === id)!.tasks.length;
  };

  beforeAll(async () => {
    server = await startIdentityServer();
    personA = server.cookieFor(["bots.create", "rooms.create"]);
    personB = server.cookieFor(["bots.manage", "bots.create", "rooms.create"]);
    owner = server.ownerCookie();
    first = await make(personA, "First", "Ops");
    second = await make(personA, "Second", "Sales");
    shared = await make(personA, "Shared", "Support");
    expect((await send(personB, "PUT", `/api/bots/${shared.id}/access`, { everyone: "none", people: { [await keyOf(personB)]: "chat" } })).status).toBe(200);
    third = await make(personB, "Third", "Design");
    fourth = await make(personB, "Fourth", "Research");
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("opens no conversation with them, the Owner included", async () => {
    const before = threadsOf((await stored()).bots, first.id);
    for (const cookie of [personB, owner]) {
      expect(await send(cookie, "POST", `/api/bots/${first.id}/tasks`, { title: "Mine" })).toEqual(NO_CONVERSATION);
      expect(await send(cookie, "POST", `/api/bots/${first.id}/tasks`, { select: false, prepare: true, sendId: randomUUID() })).toEqual(NO_CONVERSATION);
    }
    // The one more is the second reading's own witness.
    expect(threadsOf((await stored()).bots, first.id)).toBe(before + 1);
  }, 60_000);

  it("sends them no message, with or without a conversation named: nothing is stored and no turn runs", async () => {
    const before = threadsOf((await stored()).bots, first.id), text = `sent by B ${randomUUID()}`;
    for (const cookie of [personB, owner]) {
      expect(await say(cookie, first, text)).toEqual(NO_CONVERSATION);
      expect(await say(cookie, first, text, first.threadId)).toEqual(NO_CONVERSATION);
    }
    const after = await stored();
    expect(threadsOf(after.bots, first.id)).toBe(before + 1);
    expect(after.lines + after.events).not.toContain(text);
  }, 60_000);

  it("makes no room with them, across departments included", async () => {
    const attempts: [string, Record<string, unknown>][] = [
      ["/api/groups", { name: "Refused one", memberIds: [first.id] }],
      ["/api/groups/cross-department", { name: "Refused two", sections: ["Ops", "Sales"], botIds: [first.id, second.id] }],
      ["/api/groups/cross-department", { name: "Refused three", sections: ["Ops", "Sales"] }],
    ];
    for (const [path, body] of attempts) for (const cookie of [personB, owner]) expect([body.name, await send(cookie, "POST", path, body)]).toEqual([body.name, NO_CONVERSATION]);
    expect((await stored()).rooms).not.toContain("Refused");
  }, 60_000);

  it("seats none of them by naming only departments, where bots of different people may share a room", async () => {
    expect((await send(owner, "PUT", "/api/sidebar-sections/coordination", { enabled: true, mode: "all" })).status).toBe(200);
    try {
      for (const more of [{}, { botIds: [] }]) expect(await send(personB, "POST", "/api/groups/cross-department", { name: "Half read", sections: ["Design", "Ops"], ...more })).toEqual(NO_CONVERSATION);
      expect((await stored()).rooms).not.toContain("Half read");
    } finally { await send(owner, "PUT", "/api/sidebar-sections/coordination", { enabled: false }); }
  }, 60_000);

  it("keeps a department's room from who no longer reads a bot it held, and who reads them all still opens it without the one that left", async () => {
    const stays = await make(personA, "Stays", "Harbor"), leaves = await make(personA, "Leaves", "Harbor");
    const access = { everyone: "none", people: { [await keyOf(personB)]: "chat" } };
    for (const bot of [stays, leaves]) expect((await send(personB, "PUT", `/api/bots/${bot.id}/access`, access)).status).toBe(200);
    const made = await openDepartment(personB, "Harbor");
    expect([made.status, new Set((made.body.group as Room).memberIds)]).toEqual([201, new Set([stays.id, leaves.id])]);
    expect((await send(personB, "PATCH", `/api/bots/${leaves.id}`, { section: "Ops" })).status).toBe(200);
    expect((await send(personB, "PUT", `/api/bots/${leaves.id}/access`, { everyone: "none", people: {} })).status).toBe(200);
    // The room holds what that bot said: it left person B's list when the bot did, and opening it gives nothing of it.
    const { id } = made.body.group as Room;
    expect((await listed(personB)).groups.map((room) => room.id)).not.toContain(id);
    for (const cookie of [personB, owner]) expect(await openDepartment(cookie, "Harbor")).toEqual(await openDepartment(cookie, "Nowhere"));
    const again = await openDepartment(personA, "Harbor");
    expect([again.status, (again.body.group as Room).id, (again.body.group as Room).memberIds]).toEqual([200, id, [stays.id]]);
  }, 60_000);

  it("learns nothing of a department's room it does not read: there, not made yet, or in no department, the answer is one", async () => {
    const secret = `said in Ops ${randomUUID()}`;
    const made = await openDepartment(personA, "Ops");
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const room = made.body.group as Room;
    expect((await send(personA, "POST", `/api/groups/${room.id}/messages`, { text: secret, threadId: room.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
    expect(JSON.stringify((await openDepartment(personA, "Ops")).body)).toContain(secret);

    const missing = await openDepartment(personB, "Nowhere");
    expect(missing).toEqual({ status: 404, body: { error: "No such department" } });
    for (const cookie of [personB, owner]) for (const section of ["Ops", "Sales"]) expect([section, await openDepartment(cookie, section)]).toEqual([section, missing]);
    const rooms = JSON.parse((await stored()).rooms) as Room[] | { groups: Room[] };
    expect((Array.isArray(rooms) ? rooms : rooms.groups).map((one) => one.name)).not.toContain("Sales");
  }, 60_000);

  it("adds none of them to a room, one they read or one they do not", async () => {
    const membersOf = async (cookie: string, id: string) => (await listed(cookie)).groups.find((room) => room.id === id)?.memberIds;
    const adding = (cookie: string, id: string, memberIds: string[]) => send(cookie, "PATCH", `/api/groups/${id}`, { memberIds });
    const mine = (await send(personB, "POST", "/api/groups", { name: "B's own", memberIds: [third.id] })).body.group as Room;
    const bridge = (await send(personB, "POST", "/api/groups/cross-department", { name: "B's bridge", sections: ["Design", "Research"], botIds: [third.id, fourth.id] })).body.group as Room;
    const theirs = (await send(personA, "POST", "/api/groups", { name: "A's own", memberIds: [first.id] })).body.group as Room;
    // With and without the departments' link, which lets bots of different people share a room.
    for (const enabled of [true, false]) {
      expect((await send(owner, "PUT", "/api/sidebar-sections/coordination", { enabled, mode: "all" })).status).toBe(200);
      for (const room of [mine, bridge]) {
        expect([enabled, room.name, await adding(personB, room.id, [...room.memberIds, first.id])]).toEqual([enabled, room.name, NO_CONVERSATION]);
        expect(await membersOf(personB, room.id)).toEqual(room.memberIds);
      }
      for (const cookie of [personB, owner]) for (const added of [third.id, second.id]) {
        const refused = await adding(cookie, theirs.id, [first.id, added]);
        expect(refused.status).toBe(404);
        expect(refused).toEqual(await adding(cookie, "no-such-room", [first.id, added]));
      }
      expect(await membersOf(personA, theirs.id)).toEqual([first.id]);
    }
    const both = await adding(personB, mine.id, [third.id, fourth.id]);
    expect(both.status, JSON.stringify(both.body)).toBe(200);
    expect(await membersOf(personB, mine.id)).toEqual([third.id, fourth.id]);
  }, 60_000);

  it("still does all of it with a bot they made or were given", async () => {
    for (const bot of [third, shared]) {
      expect([bot.name, (await say(personB, bot, "hello")).status]).toEqual([bot.name, 202]);
      const opened = await send(personB, "POST", `/api/bots/${bot.id}/tasks`, { title: "Mine" });
      expect([bot.name, opened.status]).toEqual([bot.name, 201]);
      const threadId = (opened.body.task as { threadId: string }).threadId;
      expect([bot.name, (await send(personB, "GET", `/api/threads/${threadId}/messages`)).status]).toEqual([bot.name, 200]);
      expect([bot.name, (await say(personB, bot, "hello", threadId)).status]).toEqual([bot.name, 202]);
      const room = await send(personB, "POST", "/api/groups", { name: `With ${bot.name}`, memberIds: [bot.id] });
      expect([bot.name, room.status]).toEqual([bot.name, 201]);
    }
    for (const body of [{ name: "Bridge one", botIds: [third.id, fourth.id] }, { name: "Bridge two" }]) {
      expect([body.name, (await send(personB, "POST", "/api/groups/cross-department", { ...body, sections: ["Design", "Research"] })).status]).toEqual([body.name, 201]);
    }
    for (const section of ["Design", "Support"]) for (const status of [201, 200]) expect([section, (await openDepartment(personB, section)).status]).toEqual([section, status]);
    expect((await listed(personB)).groups.map((room) => room.name)).toEqual(expect.arrayContaining(["With Third", "With Shared", "Bridge one", "Bridge two", "Design", "Support"]));
  }, 60_000);

  it("and the Owner does too with a bot everyone reads", async () => {
    const open = await make(personA, "Open", "Lobby");
    expect((await send(personB, "PUT", `/api/bots/${open.id}/access`, { everyone: "chat", people: {} })).status).toBe(200);
    expect((await say(owner, open, "hello")).status).toBe(202);
    expect((await send(owner, "POST", `/api/bots/${open.id}/tasks`, {})).status).toBe(201);
    expect((await send(owner, "POST", "/api/groups", { name: "Owner's", memberIds: [open.id] })).status).toBe(201);
    expect((await openDepartment(owner, "Lobby")).status).toBe(201);
  }, 60_000);
});
