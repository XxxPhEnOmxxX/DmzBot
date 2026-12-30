// Each person's own data on the real server in server mode (ADR 0011): a private conversation stays off everyone else's
// lists, searches, notifications and event stream, an admin's and the Owner's included.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { nameFromEmail } from "../../shared/bot-owner.ts";
import { ADMINISTRATIVE_PERMISSIONS } from "../../shared/identity/permissions.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type EventStreamReader, type IdentityServer } from "../testing/identity-server.ts";
import { startMailbox, type Mailbox } from "../testing/mailbox.ts";
import { hashPassword } from "./password.ts";
import { IDENTITY_SESSION_COOKIE } from "./server-mode.ts";
import { createSession } from "./sessions.ts";
import { activePerson } from "./test-fixtures.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Room = { id: string; threadId: string };
type Bot = { id: string; threadId: string; reportsTo?: string; mainThreadId?: string; tasks: { threadId: string; unread?: boolean; private?: boolean; title?: string; sharedChat?: boolean }[] };

const botFor = async (server: IdentityServer, cookie: string, id: string) =>
  ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).find((bot) => bot.id === id)!;
const say = (server: IdentityServer, cookie: string, bot: { id: string }, threadId: string, text: string) =>
  server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() });
const useBy = async (server: IdentityServer, owner: string, bot: { id: string }, access: unknown) =>
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, access)).status).toBe(200);
/** A room everyone who may use the bot reads: what several people read on a server. */
const roomOf = async (server: IdentityServer, owner: string, bot: { id: string }) => {
  const made = await server.answer("POST", "/api/groups", owner, {}, { name: "Hall", memberIds: [bot.id] });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  return made.body.group as Room;
};
const post = (server: IdentityServer, cookie: string, room: Room, text: string) =>
  server.answer("POST", `/api/groups/${room.id}/messages`, cookie, {}, { text, threadId: room.threadId, sendId: randomUUID() });
const keyOf = async (server: IdentityServer, cookie: string) => {
  const { email } = (await server.answer("GET", "/api/identity/me", cookie)).body.person as { email: string };
  return ((await server.answer("GET", "/api/team/people", cookie)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
};
const told = (stream: EventStreamReader, text: string) => stream.waitFor((event) => event.event === "message" && JSON.stringify(event.data).includes(text), 30_000);

describe("a private conversation on a server", () => {
  let server: IdentityServer;
  let owner: string, ana: string, diego: string, manager: string;
  let bot: Bot;
  let hall: Room;
  let mine: string;
  let diegoCursor: string, anaCursor: string;
  let diegoStream: EventStreamReader;
  const SECRET = "the secret Ana told";

  beforeAll(async () => {
    server = await startIdentityServer();
    owner = server.ownerCookie();
    ana = server.cookieFor([]);
    diego = server.cookieFor([]);
    manager = server.cookieFor(["bots.manage"]);
    bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Helper", visibility: "everyone" }, "automations", "teamwork"))).body.bot as Bot;
    hall = await roomOf(server, owner, bot);
    const anaStream = server.stream(ana);
    diegoStream = server.stream(diego);
    anaCursor = String((await anaStream.waitFor((event) => event.event === "hello")).data.cursor);
    diegoCursor = String((await diegoStream.waitFor((event) => event.event === "hello")).data.cursor);
    const opened = await server.answer("POST", `/api/bots/${bot.id}/tasks`, ana, {}, { title: "Ana alone" });
    expect([opened.status, (opened.body.task as { private?: boolean }).private]).toEqual([201, true]);
    mine = (opened.body.task as { threadId: string }).threadId;
    expect((await say(server, ana, bot, mine, SECRET)).status).toBeLessThan(300);
    await told(anaStream, SECRET);
    // Sent after Ana's: once Diego reads it, hers would have reached them.
    expect((await post(server, diego, hall, "a line for everyone")).status).toBeLessThan(300);
    await told(diegoStream, "a line for everyone");
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  const leaks = (stream: EventStreamReader) => stream.events.filter((event) => JSON.stringify(event.data).includes(mine) || JSON.stringify(event.data).includes(SECRET));

  it("sends nothing of it to another person's stream, live", () => {
    expect(leaks(diegoStream)).toEqual([]);
  });

  it("replays nothing of it to another person who reconnects, and replays it to its own person", async () => {
    const again = server.stream(diego, `?since=${encodeURIComponent(diegoCursor)}`);
    expect((await again.waitFor((event) => event.event === "hello")).data.resumed).toBe(true);
    await told(again, "a line for everyone");
    expect(leaks(again)).toEqual([]);
    const hers = server.stream(ana, `?since=${encodeURIComponent(anaCursor)}`);
    await told(hers, SECRET);
  }, 60_000);

  it("lists it to its person alone, marked private, and refuses everyone else like one that does not exist", async () => {
    expect((await botFor(server, ana, bot.id)).tasks.find((task) => task.threadId === mine)?.private).toBe(true);
    for (const other of [diego, manager, owner]) {
      expect((await botFor(server, other, bot.id)).tasks.map((task) => task.threadId)).not.toContain(mine);
      for (const path of [`/api/bots/${bot.id}/threads/${mine}`, `/api/threads/${mine}/messages`]) {
        const refused = await server.answer("GET", path, other);
        // The bot-wide thread read is for who manages bots, and says so whatever the thread: it names nothing of it.
        const refusal = path.startsWith("/api/bots/") && other === diego ? 403 : 404;
        expect([path, refused.status]).toEqual([path, refusal]);
      }
      const written = await say(server, other, bot, mine, "let me in");
      expect([written.status, written.body.error]).toEqual([404, "no such conversation"]);
      // Nor is a card there theirs to answer, whoever manages bots included.
      for (const [path, body] of [[`/api/threads/${mine}/respond`, {}], [`/api/bots/${bot.id}/respond`, { threadId: mine }]] as const) {
        const answered = await server.answer("POST", path, other, {}, { ...body, requestId: "outside-write-1", behavior: "allow" });
        expect([path, answered.status, answered.body.error]).toEqual([path, 404, "no such conversation"]);
      }
    }
  });

  it("shows Ana's notification to Ana, not to Diego, the Owner or whoever manages bots", async () => {
    const listed = async (cookie: string) => ((await server.answer("GET", "/api/notifications", cookie)).body.notifications as { threadId?: string }[]).map((entry) => entry.threadId);
    await expect.poll(() => listed(ana), { timeout: 30_000 }).toContain(mine);
    for (const other of [diego, manager, owner]) expect(await listed(other)).not.toContain(mine);
  }, 60_000);

  it("keeps each person's own unread mark on a room", async () => {
    const unread = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.groups as (Room & { unread?: boolean })[]).find((room) => room.id === hall.id)?.unread === true;
    await expect.poll(() => unread(ana), { timeout: 30_000 }).toBe(true);
    expect((await server.answer("POST", `/api/groups/${hall.id}/read`, ana, {}, { threadId: hall.threadId })).status).toBeLessThan(300);
    expect([await unread(ana), await unread(diego)]).toEqual([false, true]);
  }, 60_000);

  it("keeps each person's own bot order, the Owner's included", async () => {
    const second = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Second", visibility: "everyone" }, "automations", "teamwork"))).body.bot as Bot;
    const order = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).map((one) => one.id).filter((id) => id === bot.id || id === second.id);
    const before = await order(diego);
    expect((await server.answer("PUT", "/api/bots/order", owner, {}, { botIds: [...before].reverse() })).status).toBe(200);
    expect(await order(owner)).toEqual([...before].reverse());
    expect([await order(diego), await order(ana)]).toEqual([before, before]);
  }, 60_000);

  it("forgets whose it was once it is deleted", async () => {
    const starters = () => JSON.parse(readFileSync(join(dirname(server.dumpPath), "thread-starters.json"), "utf8")) as Record<string, string>;
    const opened = await server.answer("POST", `/api/bots/${bot.id}/tasks`, ana, {}, { title: "Ana, briefly" });
    const threadId = (opened.body.task as { threadId: string }).threadId;
    expect(starters()[threadId]).toBe(await keyOf(server, ana));

    expect((await server.answer("DELETE", `/api/bots/${bot.id}/tasks/${threadId}`, ana)).status).toBe(200);

    await vi.waitFor(() => expect(starters()).not.toHaveProperty(threadId), { timeout: 10_000 });
    expect(starters()[mine]).toBe(await keyOf(server, ana));
  }, 60_000);
});

describe("a member's own bot on a server", () => {
  let server: IdentityServer;
  let diego: string, ana: string, carla: string;
  let bot: Bot;
  const sees = async (cookie: string) => Boolean(await botFor(server, cookie, bot.id));

  beforeAll(async () => {
    server = await startIdentityServer();
    diego = server.cookieFor(["bots.create"]);
    ana = server.cookieFor([]);
    carla = server.cookieFor(["bots.manage"]);
    const made = await server.answer("POST", "/api/bots", diego, {}, withOnly({ name: "Reports" }, "automations", "teamwork"));
    expect([made.status, made.body.error]).toEqual([201, undefined]);
    bot = made.body.bot as Bot;
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("is seen by them and by who manages bots, and for anyone else does not exist", async () => {
    expect([await sees(diego), await sees(carla), await sees(ana)]).toEqual([true, true, false]);
    const hidden = await server.answer("GET", `/api/bots/${bot.id}/threads`, ana);
    expect([hidden.status < 400, (await say(server, ana, bot, bot.threadId, "hello")).status]).toEqual([false, 404]);
    expect((await server.answer("POST", "/api/bots", ana, {}, withOnly({ name: "Mine" }, "automations", "teamwork"))).body).toMatchObject({ code: "permission", permission: "bots.create" });
    expect(await botFor(server, diego, bot.id)).toMatchObject({ createdBy: await keyOf(server, diego), yourAccess: "edit" });
  }, 60_000);

  it("is given to someone else only by who manages bots, by their key, and each is told at once", async () => {
    const anaKey = await keyOf(server, ana), path = `/api/bots/${bot.id}/access`;
    const access = { everyone: "none", people: { [anaKey]: "chat" } };
    expect((await server.answer("PUT", path, diego, {}, access)).body).toMatchObject({ code: "permission", permission: "bots.manage" });
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, diego, {}, { visibility: "everyone" })).status).toBe(403);
    expect((await server.answer("PUT", path, carla, {}, { everyone: "none", people: { "person2@example.test": "chat" } })).status).toBe(400);
    expect(await sees(ana)).toBe(false);

    const names = (event: { data: Record<string, unknown> }) => (event.data.bot as { id?: string } | undefined)?.id === bot.id;
    const before = server.stream(ana);
    await before.waitFor((event) => event.event === "hello");
    await useBy(server, carla, bot, access);
    await before.waitFor((event) => event.event === "bot" && names(event), 30_000);
    expect(await botFor(server, ana, bot.id)).toMatchObject({ yourAccess: "chat" });
    const during = server.stream(ana);
    await during.waitFor((event) => event.event === "hello");
    await useBy(server, carla, bot, { everyone: "none", people: {} });
    await during.waitFor((event) => event.event === "bot.deleted" && event.data.botId === bot.id, 30_000);
    expect([await sees(ana), await sees(diego)]).toEqual([false, true]);
  }, 90_000);

  it("is handed on only by who manages bots, not by its owner, and the Activity says so by key", async () => {
    const [anaKey, diegoKey] = [await keyOf(server, ana), await keyOf(server, diego)], path = `/api/bots/${bot.id}/reports-to`;
    const refused = { status: 403, body: { code: "permission", permission: "bots.manage" } };
    const unseen = await server.answer("PUT", path, ana, {}, { person: anaKey });
    expect(unseen).toMatchObject(refused);
    expect((await server.answer("PUT", "/api/bots/no-such-bot/reports-to", ana, {}, { person: anaKey })).body, "a bot she does not see answers as no bot").toEqual(unseen.body);
    await useBy(server, carla, bot, { everyone: "none", people: { [anaKey]: "chat" } });
    expect(await server.answer("PUT", path, ana, {}, { person: anaKey })).toMatchObject(refused);
    await useBy(server, carla, bot, { everyone: "none", people: {} });

    expect(await server.answer("PUT", path, diego, {}, { person: anaKey }), "its owner").toMatchObject(refused);
    await server.answer("PATCH", `/api/bots/${bot.id}`, diego, {}, { reportsTo: anaKey, createdBy: anaKey });
    expect((await botFor(server, diego, bot.id))?.reportsTo, "nor by its other fields").toBeUndefined();

    const during = server.stream(ana);
    await during.waitFor((event) => event.event === "hello");
    const given = await server.answer("PUT", path, carla, {}, { person: anaKey });
    expect([given.status, (given.body.bot as { reportsTo?: string }).reportsTo]).toEqual([200, anaKey]);
    await during.waitFor((event) => event.event === "bot" && (event.data.bot as { id?: string } | undefined)?.id === bot.id, 30_000);
    expect(await botFor(server, ana, bot.id)).toMatchObject({ yourAccess: "edit", reportsTo: anaKey });
    expect(await botFor(server, diego, bot.id)).toMatchObject({ yourAccess: "edit" });
    expect((await server.answer("PUT", path, diego, {}, { person: diegoKey })).status).toBe(403);
    expect((await server.answer("PUT", path, carla, {}, { person: diegoKey })).status).toBe(200);

    const activity = await server.answer("GET", "/api/admin-activity?what=all", server.cookieFor(["audit.view", "bots.manage"]));
    const rows = (activity.body.entries as Array<Record<string, unknown>>).filter((row) => row.action === "owner.update");
    expect(rows.map(({ before, after }) => [before, after])).toEqual([[{ owner: anaKey }, { owner: diegoKey }], [{ owner: diegoKey }, { owner: anaKey }]]);
    expect(JSON.stringify(rows)).not.toContain("@");
  }, 90_000);

  it("is whoever's imported it, who sees it even when the import names someone else", async () => {
    const importer = server.cookieFor(["server.manage"]), anaKey = await keyOf(server, ana);
    const file = { format: "dmzbot.team", version: 2, team: { name: "Copy", members: [{ key: "helper", name: "Copy helper", appearance: { color: "blue" } }] } };
    for (const query of ["", `?visibility=${encodeURIComponent(JSON.stringify({ people: [anaKey] }))}`]) {
      const imported = await server.answer("POST", `/api/teams/import${query}`, importer, {}, file);
      expect([imported.status, imported.body.error]).toEqual([201, undefined]);
      const { id } = (imported.body.bots as Bot[])[0]!;
      expect([query, await botFor(server, importer, id)]).toMatchObject([query, { createdBy: await keyOf(server, importer), yourAccess: "edit" }]);
      expect([query, Boolean(await botFor(server, ana, id))]).toEqual([query, query !== ""]);
    }
  }, 60_000);

  // Its owner deletes it too while nobody else uses it (delete-own-bot.e2e.test.ts).
  it("is deleted by who manages bots, and not by a person who can't see it", async () => {
    expect((await server.answer("DELETE", `/api/bots/${bot.id}`, ana)).status).toBe(403);
    expect(await sees(diego)).toBe(true);
    expect((await server.answer("DELETE", `/api/bots/${bot.id}`, carla)).status).toBe(200);
    expect(await sees(carla)).toBe(false);
  }, 60_000);

  it("leaves the server's look to who manages the server", async () => {
    expect((await server.answer("GET", "/api/themes", server.cookieFor(["server.manage"]))).status).toBe(200);
    expect((await server.answer("GET", "/api/themes", carla)).status).toBe(403);
  });
});

describe("a stream that comes back after who may use a bot changed", () => {
  let server: IdentityServer;
  let owner: string, ana: string, diego: string, carla: string;
  beforeAll(async () => {
    server = await startIdentityServer();
    [owner, ana, diego, carla] = [server.ownerCookie(), server.cookieFor([]), server.cookieFor([]), server.cookieFor(["bots.manage"])];
  }, 90_000);
  afterAll(async () => { await server?.stop(); });

  /** A bot and the room where everyone who may use it reads what is said. */
  const common = async (name: string) => {
    const bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, visibility: "everyone" }, "automations", "teamwork"))).body.bot as Bot;
    return { id: bot.id, hall: await roomOf(server, owner, bot) };
  };
  const open = async (cookie: string, since?: string) => {
    const stream = server.stream(cookie, since === undefined ? "" : `?since=${encodeURIComponent(since)}`);
    const { cursor, resumed } = (await stream.waitFor((event) => event.event === "hello")).data as { cursor: string; resumed: boolean };
    return { stream, cursor, resumed };
  };
  const tell = async (cookie: string, bot: { hall: Room }, text: string) => expect((await post(server, cookie, bot.hall, text)).status).toBeLessThan(300);
  const names = (stream: EventStreamReader, ...texts: string[]) => stream.events.filter((event) => texts.some((text) => JSON.stringify(event.data).includes(text)));

  it("starts over instead of resuming: who keeps the bot misses nothing, and who lost it is sent nothing more of it", async () => {
    const bot = await common("Shared"), other = await common("Other");
    const hers = await open(ana), his = await open(diego);
    await tell(ana, bot, "said before the change");
    await told(hers.stream, "said before the change");
    await told(his.stream, "said before the change");
    await useBy(server, carla, bot, { everyone: "none", people: { [await keyOf(server, ana)]: "chat" } });
    await Promise.all([hers.stream.closed(), his.stream.closed()]);
    // With nobody connected the server skips whole bot frames, and refuses to resume for that alone.
    await open(carla);
    await tell(ana, bot, "said while away");
    const read = async () => JSON.stringify((await server.answer("GET", `/api/threads/${bot.hall.threadId}/messages`, ana)).body);
    // A line waits its turn while the room's bot answers an earlier one; until it is out, a new cursor is the change's own.
    await expect.poll(read, { timeout: 30_000 }).toContain("said while away");

    const back = await open(ana, hers.cursor), out = await open(diego, his.cursor);
    expect([back.resumed, out.resumed]).toEqual([false, false]);
    expect(await read()).toContain("said before the change");
    expect(await botFor(server, diego, bot.id)).toBeUndefined();
    expect((await server.answer("GET", `/api/threads/${bot.hall.threadId}/messages`, diego)).status).toBe(404);

    await tell(ana, bot, "said after coming back");
    await told(back.stream, "said after coming back");
    // Sent after Ana's: once Diego reads it, hers would have reached them.
    await tell(diego, other, "a line in the other bot");
    await told(out.stream, "a line in the other bot");
    expect(names(out.stream, bot.id, bot.hall.id, bot.hall.threadId, "said ")).toEqual([]);

    const again = await open(ana, back.cursor), outAgain = await open(diego, out.cursor);
    expect([again.resumed, outAgain.resumed]).toEqual([true, true]);
    await told(again.stream, "said after coming back");
    await told(outAgain.stream, "a line in the other bot");
    expect(names(outAgain.stream, bot.id, bot.hall.id, bot.hall.threadId, "said ")).toEqual([]);
  }, 180_000);

  it("starts over from a cursor taken at the change itself, and resumes from the first event after it", async () => {
    const bot = await common("Quiet");
    const watching = await open(ana);
    await useBy(server, carla, bot, { everyone: "none", people: { [await keyOf(server, ana)]: "chat" } });
    await watching.stream.closed();
    // The change sends its frames and then ends the stream, in one step: the last frame's number is the change itself,
    // whatever another turn sends before the next stream opens.
    const last = watching.stream.events.at(-1)!;
    const same = await open(ana, `${watching.cursor.split(":")[0]}:${String(last.data.seq)}`);
    expect(same.resumed).toBe(false);
    await tell(ana, bot, "the first line since");
    await told(same.stream, "the first line since");
    const later = await open(ana);
    expect((await open(ana, later.cursor)).resumed).toBe(true);
  }, 120_000);

  it("stays open when only the level changes, and tells the person their new level", async () => {
    const bot = await common("Levels"), key = await keyOf(server, ana);
    await useBy(server, carla, bot, { everyone: "none", people: { [key]: "chat" } });
    const { stream } = await open(ana);
    await useBy(server, carla, bot, { everyone: "none", people: { [key]: "view" } });
    await stream.waitFor((event) => event.event === "bot" && (event.data.bot as { id?: string; yourAccess?: string }).id === bot.id && (event.data.bot as { yourAccess?: string }).yourAccess === "view", 30_000);
    expect((await post(server, ana, bot.hall, "may I")).status).toBe(403);
    await tell(owner, bot, "still listening");
    await told(stream, "still listening");
  }, 120_000);
});

describe("a run in a conversation several people read", () => {
  let server: IdentityServer;
  beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" }); }, 90_000);
  afterAll(async () => { await server?.stop(); });

  it("is stopped by whoever asked for it or manages bots, not by another person who writes there", async () => {
    const owner = server.ownerCookie(), ana = server.cookieFor([]), diego = server.cookieFor([]);
    const bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Helper", visibility: "everyone" }, "automations", "teamwork"))).body.bot as Bot;
    const hall = await roomOf(server, owner, bot);
    expect((await post(server, ana, hall, "take your time")).status).toBeLessThan(300);
    await expect.poll(() => existsSync(server.dumpPath), { timeout: 30_000 }).toBe(true);
    expect((await post(server, diego, hall, "mine can wait")).status).toBeLessThan(300);
    const interrupt = (cookie: string) => server.answer("POST", `/api/groups/${hall.id}/interrupt`, cookie, {}, { threadId: hall.threadId });
    expect((await interrupt(diego)).status).toBe(403);
    expect((await interrupt(ana)).status).toBeLessThan(300);
  }, 120_000);
});

type Line = { id: string; text?: string; sender?: { name?: string; id?: string } };
type Item = { kind: string; from?: string; text?: string; threadId?: string };

describe("people, mentions and presence on a server", () => {
  let server: IdentityServer;
  let owner: string, ana: string, diego: string, eva: string, gil: string;
  let open: { id: string; threadId: string }, closed: { id: string; threadId: string };
  const emailOf = async (cookie: string) => ((await server.answer("GET", "/api/identity/me", cookie)).body.person as { email: string }).email;
  const rename = (email: string, name: string) => server.database((db) => db.prepare("UPDATE people SET name = ? WHERE email = ?").run(name, email));
  const room = async (name: string, access: "chat" | "none") => {
    const bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: `${name} bot` }, "automations", "teamwork"))).body.bot as { id: string };
    await useBy(server, owner, bot, { everyone: access, people: {} });
    const made = await server.answer("POST", "/api/groups", owner, {}, { name, memberIds: [bot.id] });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const group = made.body.group as { id: string; threadId: string };
    return { id: group.id, threadId: group.threadId };
  };
  const post = (cookie: string, group: { id: string; threadId: string }, text: string) =>
    server.answer("POST", `/api/groups/${group.id}/messages`, cookie, {}, { text, threadId: group.threadId, sendId: randomUUID() });
  const lines = async (cookie: string, threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).body.messages as Line[];
  const needs = async (cookie: string) => (await server.answer("GET", "/api/needs-you", cookie)).body.items as Item[];

  beforeAll(async () => {
    server = await startIdentityServer();
    [owner, ana, diego, eva, gil] = [server.ownerCookie(), server.cookieFor([]), server.cookieFor([]), server.cookieFor([]), server.cookieFor([])];
    rename(await emailOf(ana), "Ana Souza");
    rename(await emailOf(diego), "Diego Lima");
    open = await room("Front desk", "chat");
    closed = await room("Back office", "none");
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("names a line's sender by the account, by the part of the address before the @ when the account has no name, and by a new name at the next request", async () => {
    expect((await post(ana, open, "hello from Ana")).status).toBeLessThan(300);
    expect((await post(eva, open, "hello from Eva")).status).toBeLessThan(300);
    // A line waits its turn while the room's bot answers an earlier one.
    const sent = (text: string) => expect.poll(async () => (await lines(diego, open.threadId)).find((line) => line.text === text)?.sender?.name, { timeout: 60_000 });
    await sent("hello from Ana").toBe("Ana Souza");
    await sent("hello from Eva").toBe(nameFromEmail(await emailOf(eva)));
    expect(nameFromEmail(await emailOf(eva))).not.toContain("@");
    rename(await emailOf(ana), "Ana Lima");
    expect((await post(ana, open, "hello again")).status).toBeLessThan(300);
    await sent("hello again").toBe("Ana Lima");
    rename(await emailOf(ana), "Ana Souza");
  }, 90_000);

  it("resolves @Diego in a room to Diego's key: his inbox hears it, nobody else's does, and it opens no conversation he cannot read", async () => {
    expect((await post(ana, open, "@Diego have a look at this")).status).toBeLessThan(300);
    await expect.poll(async () => (await needs(diego)).filter((item) => item.kind === "message").map((item) => item.from), { timeout: 30_000 }).toEqual(["Ana Souza"]);
    expect((await needs(eva)).filter((item) => item.kind === "message")).toEqual([]);
    expect((await needs(ana)).filter((item) => item.kind === "message")).toEqual([]);
    // Told about a line of a room he cannot read, he still cannot open it.
    expect((await server.answer("GET", `/api/threads/${closed.threadId}/messages`, diego)).status).toBe(404);
    expect((await post(owner, closed, "@Diego a word about the back office")).status).toBeLessThan(300);
    expect((await server.answer("GET", `/api/threads/${closed.threadId}/messages`, diego)).status).toBe(404);
  }, 90_000);

  it("leaves a deactivated person out of mentions, and gives them nothing when they return", async () => {
    const email = await emailOf(gil);
    rename(email, "Gil Prado");
    server.database((db) => db.prepare("UPDATE people SET state = 'disabled' WHERE email = ?").run(email));
    expect((await post(ana, open, "@Gil are you there?")).status).toBeLessThan(300);
    await post(ana, open, "@Diego and again");
    await expect.poll(async () => (await needs(diego)).filter((item) => item.kind === "message").length, { timeout: 30_000 }).toBeGreaterThan(1);
    server.database((db) => db.prepare("UPDATE people SET state = 'active' WHERE email = ?").run(email));
    expect((await needs(gil)).filter((item) => item.kind === "message")).toEqual([]);
  }, 90_000);

  it("counts a person here with an identity.db session, and lists who is, by key", async () => {
    const watching = server.stream(diego);
    await watching.waitFor((event) => event.event === "hello");
    const here = server.stream(ana);
    await here.waitFor((event) => event.event === "hello");
    const [anaEmail, evaEmail] = [await emailOf(ana), await emailOf(eva)];
    const people = async () => (await server.answer("GET", "/api/team/people", eva)).body.people as { key: string; email: string; here?: boolean }[];
    const hereOf = async (email: string) => (await people()).find((one) => one.email === email)?.here;
    await expect.poll(() => hereOf(anaEmail), { timeout: 30_000 }).toBe(true);
    expect((await people()).every((one) => typeof one.here === "boolean")).toBe(true);
    expect(await hereOf(evaEmail)).toBe(false);
    here.close();
    await expect.poll(() => hereOf(anaEmail), { timeout: 60_000 }).toBe(false);
    watching.close();
  }, 120_000);

  it("shows who has a conversation open only to those who read it, and says nothing of one they do not", async () => {
    const streams = { ana: server.stream(ana), diego: server.stream(diego), eva: server.stream(eva) };
    for (const one of Object.values(streams)) await one.waitFor((event) => event.event === "hello");
    const tab = (cookie: string, group: { threadId: string }) => server.answer("POST", "/api/presence/here", cookie, {}, { tab: "t1", threadId: group.threadId });
    expect((await tab(ana, open)).status).toBe(200);
    expect((await tab(diego, open)).status).toBe(200);
    // A conversation a person cannot read is refused as one that does not exist; it is never taken as theirs to show.
    expect((await tab(eva, closed)).status).toBe(404);
    const anaEmail = await emailOf(ana), diegoEmail = await emailOf(diego);
    const frame = (event: { event: string; data: Record<string, unknown> }) => event.event === "thread.presence" && event.data.threadId === open.threadId && (event.data.people as string[]).includes(diegoEmail) && (event.data.people as string[]).includes(anaEmail);
    await streams.ana.waitFor(frame, 30_000);
    await streams.diego.waitFor(frame, 30_000);
    for (const one of Object.values(streams)) expect(one.events.filter((event) => event.event === "thread.presence" && event.data.threadId === closed.threadId)).toEqual([]);
    for (const one of Object.values(streams)) one.close();
  }, 120_000);
});

describe("a question the bot forwards to the person who answers it", () => {
  let server: IdentityServer;
  let owner: string, manager: string, ana: string, diego: string;
  const needs = async (cookie: string) => (await server.answer("GET", "/api/needs-you", cookie)).body.items as { kind: string; threadId?: string }[];
  const emailOf = async (cookie: string) => ((await server.answer("GET", "/api/identity/me", cookie)).body.person as { email: string }).email;

  /** The bot of a room is asked something by Ana, and its turn, held open by the fake engine, puts a question to its person. */
  async function ask(botOwner: string, question: string) {
    const bot = (await server.answer("POST", "/api/bots", botOwner, {}, withOnly({ name: "Helper" }, "automations", "teamwork"))).body.bot as { id: string };
    await useBy(server, manager, bot, { everyone: "chat", people: {} });
    const made = await server.answer("POST", "/api/groups", manager, {}, { name: "Room", memberIds: [bot.id] });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const room = made.body.group as { id: string; threadId: string };
    rmSync(server.dumpPath, { force: true });
    expect((await server.answer("POST", `/api/groups/${room.id}/messages`, ana, {}, { text: "@Helper please ask", threadId: room.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
    await expect.poll(() => existsSync(server.dumpPath), { timeout: 30_000 }).toBe(true);
    const launch = JSON.parse(readFileSync(server.dumpPath, "utf8")) as { askSocket: string };
    const socket = connect(launch.askSocket);
    socket.write(`${JSON.stringify({ t: "ask", kind: "question", id: randomUUID(), tool: "ask_user", input: { question } })}\n`);
    return { room, close: () => socket.destroy() };
  }

  beforeAll(async () => {
    server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
    [owner, manager, ana, diego] = [server.ownerCookie(), server.cookieFor(["bots.manage", "rooms.create"]), server.cookieFor([]), server.cookieFor([])];
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("reaches its owner's Needs you and nobody else's, though others read the room", async () => {
    const asked = await ask(owner, "Which account should I check?");
    try {
      await expect.poll(async () => (await needs(owner)).map((item) => [item.kind, item.threadId]), { timeout: 30_000 }).toContainEqual(["question", asked.room.threadId]);
      for (const other of [ana, diego, manager]) expect((await needs(other)).filter((item) => item.kind === "question")).toEqual([]);
    } finally { asked.close(); }
  }, 120_000);

  it("reaches who manages bots, and only them, when the owner is deactivated", async () => {
    const fay = server.cookieFor(["bots.create"]);
    const asked = await ask(fay, "Which account should I check, then?");
    try {
      await expect.poll(async () => (await needs(fay)).map((item) => item.kind), { timeout: 30_000 }).toContain("question");
      const email = await emailOf(fay);
      server.database((db) => db.prepare("UPDATE people SET state = 'disabled' WHERE email = ?").run(email));
      await expect.poll(async () => (await needs(manager)).map((item) => item.threadId), { timeout: 30_000 }).toContain(asked.room.threadId);
      for (const other of [ana, diego]) expect((await needs(other)).filter((item) => item.kind === "question")).toEqual([]);
    } finally { asked.close(); }
  }, 120_000);
});

// The server has no conversation everyone reads (ADR 0011, items 2.1 and 2.7).
describe("a conversation nobody else is in", () => {
  let server: IdentityServer;
  let manager: string, ana: string, beto: string, eva: string;
  let orbit: Bot, atlas: Bot;
  const SECRET = "the salary Ana typed first";
  const task = async (cookie: string, bot: { id: string }, threadId: string) => (await botFor(server, cookie, bot.id))?.tasks.find((one) => one.threadId === threadId);
  const readers = async (threadId: string) => {
    const found: string[] = [];
    for (const [name, cookie] of Object.entries({ ana, beto, eva, manager })) if ((await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).status === 200) found.push(name);
    return found;
  };
  const hand = async (bot: { id: string }, cookie: string) =>
    expect((await server.answer("PUT", `/api/bots/${bot.id}/reports-to`, manager, {}, { person: await keyOf(server, cookie) })).status).toBe(200);

  beforeAll(async () => {
    server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
    [manager, ana, beto, eva] = [server.cookieFor(["bots.manage", "rooms.create", "routines.create"]), server.cookieFor(["bots.create"]), server.cookieFor(["bots.create"]), server.cookieFor([])];
    orbit = (await server.answer("POST", "/api/bots", ana, {}, withOnly({ name: "Orbit" }, "automations", "teamwork"))).body.bot as Bot;
    atlas = (await server.answer("POST", "/api/bots", beto, {}, withOnly({ name: "Atlas" }, "automations", "teamwork"))).body.bot as Bot;
    for (const bot of [orbit, atlas]) await useBy(server, manager, bot, { everyone: "chat", people: {} });
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("is the bot's main one: whoever made the bot reads it, and nobody else by a route, a stream or a search", async () => {
    const stream = server.stream(beto);
    await stream.waitFor((event) => event.event === "hello");
    expect((await say(server, ana, orbit, orbit.threadId, SECRET)).status).toBeLessThan(300);
    const hall = await roomOf(server, manager, orbit);
    // Sent after Ana's: once Beto reads it, hers would have reached him.
    expect((await post(server, beto, hall, "a line in the hall")).status).toBeLessThan(300);
    await told(stream, "a line in the hall");
    expect(stream.events.filter((event) => [orbit.threadId, SECRET].some((text) => JSON.stringify(event.data).includes(text)))).toEqual([]);
    expect(await readers(orbit.threadId)).toEqual(["ana"]);
    expect((await say(server, beto, orbit, orbit.threadId, "let me in")).status).toBe(404);
    const hits = async (cookie: string) => ((await server.answer("GET", "/api/search?q=salary", cookie)).body.hits as { threadId: string }[]).map((hit) => hit.threadId);
    await expect.poll(() => hits(ana), { timeout: 30_000 }).toContain(orbit.threadId);
    for (const other of [beto, eva, manager]) expect(await hits(other)).toEqual([]);
    expect(await botFor(server, ana, orbit.id)).toMatchObject({ mainThreadId: orbit.threadId, tasks: [{ threadId: orbit.threadId, private: true }] });
    for (const other of [beto, eva, manager]) {
      const seen = await botFor(server, other, orbit.id);
      expect([seen.threadId, seen.mainThreadId, seen.tasks]).toEqual([undefined, undefined, []]);
    }
    for (const cookie of [ana, beto, eva, manager]) expect(JSON.stringify((await server.answer("GET", "/api/bots", cookie)).body)).not.toMatch(/Shared chat|sharedChat/);
    stream.close();
  }, 120_000);

  it("is the room's when a bot opens it from a room, and its source's person's when from their chat, with nothing of it in the owner's", async () => {
    const running = () => { try { return (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } }).mcpConfig.mcpServers.agents.env; } catch { return {}; } };
    const runs = (bot: { id: string }) => expect.poll(() => running().DMZ_BOT_ID, { timeout: 30_000 }).toBe(bot.id);
    const nova = (await server.answer("POST", "/api/bots", ana, {}, withOnly({ name: "Nova" }, "automations", "teamwork"))).body.bot as Bot;
    /** The turn this line starts is held open by the fake engine, and hands Atlas work through the real internal route. */
    const handOn = async (start: () => Promise<{ status: number }>, message: string) => {
      rmSync(server.dumpPath, { force: true });
      expect((await start()).status).toBeLessThan(300);
      await runs(nova);
      const env = running();
      const answered = await fetch(`${env.DMZ_HARNESS_URL}/api/internal/coordinate-bots`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${env.DMZ_COMMS_TOKEN}` }, body: JSON.stringify({ botIds: [atlas.id], message, reply: "none" }) });
      const body = await answered.json() as { receipts?: { threadId?: string }[] };
      expect([answered.status, Boolean(body.receipts?.[0]?.threadId)], JSON.stringify(body)).toEqual([200, true]);
      // Atlas's own turn writes its launch in the same place: let it before the next one is read.
      await runs(atlas);
      return body.receipts![0]!.threadId!;
    };
    await useBy(server, manager, nova, { everyone: "chat", people: {} });
    const hall = await roomOf(server, manager, nova);
    const fromRoom = await handOn(() => post(server, eva, hall, "@Nova pass this on"), "Count the chairs.");
    expect(await readers(fromRoom)).toEqual(["ana", "beto", "eva", "manager"]);
    expect((await task(beto, atlas, fromRoom))?.private).toBeUndefined();

    const opened = await server.answer("POST", `/api/bots/${nova.id}/tasks`, eva, {}, { title: "Eva alone" });
    const evas = (opened.body.task as { threadId: string }).threadId;
    const fromChat = await handOn(() => say(server, eva, nova, evas, "pass this on too"), "Eva asked about her holiday.");
    expect(fromChat).not.toBe(fromRoom);
    expect(await readers(fromChat)).toEqual(["eva"]);
    // Atlas is Beto's: neither piece of work leaves a line in his own conversation with it.
    const betos = (await server.answer("GET", `/api/threads/${atlas.threadId}/messages`, beto)).body.messages as Line[];
    expect(JSON.stringify(betos)).not.toMatch(/holiday|chairs/);

    const gone = async () => (await server.answer("DELETE", `/api/groups/${hall.id}`, server.ownerCookie())).status;
    for (const [path, threadId] of [[`/api/groups/${hall.id}`, hall.threadId], [`/api/bots/${atlas.id}`, fromRoom]]) await server.answer("POST", `${path}/interrupt`, manager, {}, { threadId });
    await expect.poll(gone, { timeout: 30_000 }).toBeLessThan(300);
    expect(await readers(fromRoom)).toEqual([]);
  }, 180_000);

  it("is its creator's when a routine starts it, never the owner's, even after the bot changes hands", async () => {
    const mira = (await server.answer("POST", "/api/bots", ana, {}, withOnly({ name: "Mira" }, "automations", "teamwork"))).body.bot as Bot;
    await useBy(server, manager, mira, { everyone: "chat", people: {} });
    const made = await server.answer("POST", "/api/routines", manager, {}, { name: "Morning", prompt: "Summarise the morning.", botId: mira.id, enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const threadsOf = async (cookie: string) => (await botFor(server, cookie, mira.id)).tasks.map((one) => one.threadId);
    const run = async () => {
      const known = new Set(await threadsOf(manager));
      const started = await server.answer("POST", `/api/routines/${(made.body.routine as { id: string }).id}/run`, manager);
      expect(started.status, JSON.stringify(started.body)).toBeLessThan(300);
      const fresh = async () => (await threadsOf(manager)).filter((id) => !known.has(id));
      await expect.poll(async () => (await fresh()).length, { timeout: 30_000 }).toBeGreaterThan(0);
      return (await fresh())[0]!;
    };
    const first = await run();
    expect(await readers(first)).toEqual(["manager"]);
    expect(await threadsOf(ana)).not.toContain(first);
    expect((await server.answer("POST", `/api/bots/${mira.id}/interrupt`, manager, {}, { threadId: first })).status).toBeLessThan(300);
    await hand(mira, beto);
    expect([await readers(first), await readers(mira.threadId)]).toEqual([["manager"], ["ana"]]);
    const second = await run();
    expect(await readers(second)).toEqual(["manager"]);
    expect(await threadsOf(beto)).not.toContain(second);
  }, 180_000);
});

// A routine made in someone's private chat is that person's whole: its definition, its runs and what they report.
describe("a routine made in a person's private chat on a server", () => {
  type Listed = { id: string; name: string; prompt: string; sourceThreadId?: string; resultsThreadId?: string };
  type Run = { id: string; routineId: string; status: string; threadId?: string };
  const PROMPT = "Check the raise Ana asked for.", REPLY = "Ana's raise is approved.", NAME = "Raise watch";
  let server: IdentityServer;
  let plans: string;
  let carla: string, diego: string, ana: string;
  let ledger: Bot;
  let hall: Room;
  let chat: string, routineId: string;
  let carlaStream: EventStreamReader, diegoStream: EventStreamReader;

  const listed = async (cookie: string) => (await server.answer("GET", "/api/routines", cookie)).body as { routines: Listed[]; runs: Run[] };
  const lines = async (cookie: string, threadId: string) => {
    const read = await server.answer("GET", `/api/threads/${threadId}/messages`, cookie);
    expect(read.status).toBe(200);
    return read.body.messages as (Line & { automation?: { runId?: string } })[];
  };
  const everythingOf = async (cookie: string) => {
    const { tasks } = await botFor(server, cookie, ledger.id);
    return { threads: tasks.map((task) => task.threadId), text: JSON.stringify(await Promise.all(tasks.map((task) => lines(cookie, task.threadId)))) };
  };
  const runIt = async () => {
    const started = await server.answer("POST", `/api/routines/${routineId}/run`, ana);
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const { id } = started.body.run as Run;
    await expect.poll(async () => (await listed(ana)).runs.find((run) => run.id === id)?.status, { timeout: 60_000 }).toBe("completed");
    return (await listed(ana)).runs.find((run) => run.id === id)!;
  };

  beforeAll(async () => {
    plans = mkdtempSync(join(tmpdir(), "dmz-routine-plan-"));
    const plan = join(plans, "room-plan.json");
    server = await startIdentityServer({ FAKE_CLAUDE_ROOM_PLAN: plan });
    [carla, diego, ana] = [server.cookieFor(["bots.manage", "rooms.create", "routines.create"]), server.cookieFor(["bots.create", "routines.create"]), server.cookieFor(["routines.create"])];
    ledger = (await server.answer("POST", "/api/bots", diego, {}, withOnly({ name: "Ledger" }, "automations", "teamwork"))).body.bot as Bot;
    await useBy(server, carla, ledger, { everyone: "chat", people: {} });
    hall = await roomOf(server, carla, ledger);
    chat = ((await server.answer("POST", `/api/bots/${ledger.id}/tasks`, ana, {}, { title: "Ana alone" })).body.task as { threadId: string }).threadId;
    [carlaStream, diegoStream] = [server.stream(carla), server.stream(diego)];
    for (const stream of [carlaStream, diegoStream]) await stream.waitFor((event) => event.event === "hello");
    writeFileSync(plan, JSON.stringify({ [ledger.id]: { turns: [
      { steps: [{ tool: "create_trigger", arguments: { when: "schedule", name: NAME, instructions: PROMPT, schedule: { type: "cron", expression: "0 9 1 * *", timeZone: "UTC" } } }], reply: "It is scheduled." },
      // The engine is also asked for the chat's title, which takes a turn of its own.
      ...Array.from({ length: 4 }, () => ({ steps: [], reply: REPLY })),
    ] } }));
    expect((await say(server, ana, ledger, chat, "Watch my raise every month.")).status).toBeLessThan(300);
    const card = async () => (await lines(ana, chat) as (Line & { card?: { answered?: string; routineRequest?: { resultId?: string } } })[]).find((line) => line.card?.routineRequest)?.card;
    await vi.waitFor(async () => expect((await card())?.answered).toBe("allow"), { timeout: 60_000, interval: 100 });
    routineId = (await card())!.routineRequest!.resultId!;
    // Written after the routine was: once it arrives, the routine's frame would have too.
    expect((await post(server, carla, hall, "a line in the hall")).status).toBeLessThan(300);
    for (const stream of [carlaStream, diegoStream]) await told(stream, "a line in the hall");
  }, 180_000);
  afterAll(async () => { await server?.stop(); if (plans) await removeTempDir(plans); });

  it("is listed to that person alone, and reaches no one else's stream", async () => {
    expect((await listed(ana)).routines.find((routine) => routine.id === routineId)).toMatchObject({ name: NAME, sourceThreadId: chat });
    for (const other of [carla, diego, server.ownerCookie()]) expect((await listed(other)).routines.map((routine) => routine.id)).not.toContain(routineId);
    for (const stream of [carlaStream, diegoStream]) expect(stream.events.filter((event) => [routineId, NAME, PROMPT].some((text) => JSON.stringify(event.data).includes(text)))).toEqual([]);
  }, 60_000);

  it("is not another person's to change, run or delete, whoever manages bots and the bot's owner included", async () => {
    for (const other of [carla, diego]) {
      for (const [method, path, body] of [["PATCH", "", { prompt: "Tell me instead." }], ["POST", "/run", {}], ["DELETE", "", {}]] as const) {
        expect([method, (await server.answer(method, `/api/routines/${routineId}${path}`, other, {}, body)).status]).toEqual([method, 404]);
      }
    }
    expect((await listed(ana)).routines.find((routine) => routine.id === routineId)?.prompt).toBe(PROMPT);
  }, 60_000);

  it("runs in a private conversation of that person's and reports only into theirs, never the bot's owner's", async () => {
    const before = await everythingOf(diego);
    const run = await runIt();
    for (const [cookie, status] of [[ana, 200], [diego, 404], [carla, 404]] as const) expect((await server.answer("GET", `/api/threads/${run.threadId}/messages`, cookie)).status).toBe(status);
    await expect.poll(async () => (await lines(ana, chat)).filter((line) => line.automation?.runId === run.id).map((line) => line.text), { timeout: 30_000 }).toEqual([REPLY]);
    for (const other of [diego, carla]) {
      expect((await listed(other)).runs.map((one) => one.id)).not.toContain(run.id);
      expect((await everythingOf(other)).text).not.toContain(REPLY);
    }
    expect((await everythingOf(diego)).threads).toEqual(before.threads);
    // The scripted engine answers everyone with the same words, in the hall too: those are the hall's.
    const elsewhere = (stream: EventStreamReader) => stream.events.map((event) => JSON.stringify(event.data)).filter((text) => !text.includes(hall.threadId));
    for (const stream of [carlaStream, diegoStream]) for (const hers of [REPLY, run.id, run.threadId!, chat]) expect(elsewhere(stream).filter((text) => text.includes(hers))).toEqual([]);
  }, 120_000);

  it("stays that person's to edit, with the conversation it reports into", async () => {
    const edit = (body: unknown) => server.answer("PATCH", `/api/routines/${routineId}`, ana, {}, body);
    const kept = await edit({ name: "Raise watch, monthly", resultsThreadId: chat });
    expect([kept.status, kept.body.error]).toEqual([200, undefined]);
    expect((await edit({ resultsThreadId: ledger.threadId })).status, "the owner's own conversation").toBe(404);
    expect((await edit({ resultsThreadId: null })).status).toBe(200);
    expect((await listed(diego)).routines).toEqual([]);
  }, 60_000);
});

// The journeys of the spec, in order, on one server: two members and an administrator with every administrative permission.
describe("Ana, Diego and Carla on one server", () => {
  type Person = { id: string; cookie: string; key: string };
  type Listed = Bot & { name: string; yourAccess?: string; reportsTo?: string; createdBy?: string; defaultBot?: { person?: string } };
  type Chat = { threadId: string; secret: string; stream: EventStreamReader; since: string };
  const PASSWORD = `pw ${randomUUID()}`;
  const MOVED = "ana.souza@acme.test";
  let mailbox: Mailbox;
  let server: IdentityServer;
  let owner: string;
  let ana: Person, diego: Person, carla: Person;
  let shared: Listed, reports: Listed;
  let reportsChat: { threadId: string };
  const chats = new Map<Person, Chat>();

  const bots = async (who: Person) => (await server.answer("GET", "/api/bots", who.cookie)).body.bots as Listed[];
  const bot = async (who: Person, id: string) => (await bots(who)).find((one) => one.id === id);
  const reading = (who: Person, threadId: string) => server.answer("GET", `/api/threads/${threadId}/messages`, who.cookie);
  const hits = async (who: Person, words: string) =>
    ((await server.answer("GET", `/api/search?q=${encodeURIComponent(words)}`, who.cookie)).body.hits as { threadId: string }[]).map((hit) => hit.threadId);
  const open = async (who: Person, id: string, title: string) => {
    const made = await server.answer("POST", `/api/bots/${id}/tasks`, who.cookie, {}, { title });
    expect([made.status, made.body.error]).toEqual([201, undefined]);
    return made.body.task as { threadId: string };
  };
  const others = (who: Person) => [...chats].filter(([one]) => one !== who).map(([, chat]) => chat);
  const naming = (what: unknown, chat: Chat) => [chat.threadId, chat.secret].filter((text) => JSON.stringify(what).includes(text));

  async function join(name: string, profileId: string): Promise<Person> {
    const hash = await hashPassword(PASSWORD);
    const { id, token } = server.database((db) => {
      const person = activePerson(db, `${name.toLowerCase()}@acme.test`, profileId, hash);
      db.prepare("UPDATE people SET name = ? WHERE id = ?").run(name, person.id);
      const session = createSession(db, { person, deviceId: null, verified: true });
      // As if they had just proved themselves again, which the sensitive routes ask for.
      db.prepare("UPDATE sessions SET reauth_at = ? WHERE id = ?").run(Date.now(), session.id);
      return { id: person.id, token: session.token };
    });
    const cookie = `${IDENTITY_SESSION_COOKIE}=${token}`;
    return { id, cookie, key: await keyOf(server, cookie) };
  }

  /** Everything Ana has, as she reads it. */
  async function hers() {
    const listed = await bots(ana);
    const { body: memory } = await server.answer("GET", `/api/bots/${shared.id}/memory/mine/file`, ana.cookie);
    return {
      key: await keyOf(server, ana.cookie),
      bots: listed.map((one) => ({ id: one.id, yourAccess: one.yourAccess, reportsTo: one.reportsTo, person: one.defaultBot?.person, tasks: one.tasks.map((task) => task.threadId).sort() })),
      lines: ((await reading(ana, chats.get(ana)!.threadId)).body.messages as Line[]).map((line) => [line.id, line.text]),
      reports: ((await reading(ana, reportsChat.threadId)).body.messages as Line[]).map((line) => [line.id, line.text]),
      found: await hits(ana, "quarterly"),
      memory: memory.text,
      aboutMe: (await server.answer("GET", "/api/me", ana.cookie)).body.aboutMe,
    };
  }
  let before: Awaited<ReturnType<typeof hers>>;

  beforeAll(async () => {
    mailbox = await startMailbox();
    server = await startIdentityServer({ DMZ_SIGNIN_SMTP_URL: mailbox.url });
    owner = server.ownerCookie();
    [ana, diego, carla] = [await join("Ana", "member"), await join("Diego", "member"), await join("Carla", "admin")];
    shared = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Finance", visibility: "everyone" }, "automations", "teamwork"))).body.bot as Listed;
    for (const [who, word] of [[ana, "salary"], [diego, "bonus"], [carla, "audit"]] as const) {
      const stream = server.stream(who.cookie);
      const since = String((await stream.waitFor((event) => event.event === "hello")).data.cursor);
      chats.set(who, { threadId: (await open(who, shared.id, "Alone")).threadId, secret: `the quarterly ${word} number`, stream, since });
    }
    for (const [who, chat] of chats) {
      expect((await say(server, who.cookie, shared, chat.threadId, chat.secret)).status).toBeLessThan(300);
      await told(chat.stream, chat.secret);
    }
    // Sent last: whoever reads it would have been sent the others' lines before it.
    expect((await post(server, owner, await roomOf(server, owner, shared), "a word to everyone")).status).toBeLessThan(300);
    for (const { stream } of chats.values()) await told(stream, "a word to everyone");
  }, 180_000);
  afterAll(async () => { await server?.stop(); await mailbox?.close(); });

  it("gives Carla every administrative permission, and Ana and Diego none", async () => {
    const held = async (who: Person) => ((await server.answer("GET", "/api/identity/me", who.cookie)).body as { permissions: string[] }).permissions;
    expect(await held(carla)).toEqual(expect.arrayContaining([...ADMINISTRATIVE_PERMISSIONS]));
    for (const who of [ana, diego]) expect((await held(who)).filter((one) => (ADMINISTRATIVE_PERMISSIONS as readonly string[]).includes(one))).toEqual([]);
  });

  it("sends nobody another's conversation with the same bot by stream, live or replayed", async () => {
    for (const [who, chat] of chats) {
      for (const other of others(who)) expect(chat.stream.events.filter((event) => naming(event.data, other).length)).toEqual([]);
      const again = server.stream(who.cookie, `?since=${encodeURIComponent(chat.since)}`);
      expect((await again.waitFor((event) => event.event === "hello")).data.resumed).toBe(true);
      await told(again, "a word to everyone");
      expect(again.events.filter((event) => naming(event.data, chat).length).length).toBeGreaterThan(0);
      for (const other of others(who)) expect(again.events.filter((event) => naming(event.data, other).length)).toEqual([]);
    }
  }, 90_000);

  it("gives nobody another's conversation by a route, and answers as if it did not exist", async () => {
    for (const [who, chat] of chats) {
      expect((await reading(who, chat.threadId)).status).toBe(200);
      for (const other of others(who)) {
        for (const path of [`/api/threads/${other.threadId}/messages`, `/api/threads/${other.threadId}/export`, `/api/threads/${other.threadId}/export?format=json`, `/api/threads/${other.threadId}/goals`]) {
          const refused = await server.answer("GET", path, who.cookie);
          expect([path, refused.status, refused.body.error]).toEqual([path, 404, "no such conversation"]);
        }
        const written = await say(server, who.cookie, shared, other.threadId, "let me in");
        expect([written.status, written.body.error]).toEqual([404, "no such conversation"]);
        for (const path of ["/api/bots", "/api/notifications", "/api/needs-you", "/api/today?since=0", "/api/inbox"]) {
          const listed = await server.answer("GET", path, who.cookie);
          expect([path, listed.status, naming(listed.body, other)]).toEqual([path, 200, []]);
        }
      }
    }
  }, 90_000);

  it("finds in a search only the searcher's own conversation, though every one has the word", async () => {
    for (const [who, chat] of chats) {
      await expect.poll(() => hits(who, "quarterly"), { timeout: 30_000 }).toContain(chat.threadId);
      expect(new Set(await hits(who, "quarterly"))).toEqual(new Set([chat.threadId]));
      for (const other of others(who)) {
        const inside = await server.answer("GET", `/api/search?q=quarterly&threadId=${other.threadId}`, who.cookie);
        expect([inside.status, inside.body.error]).toEqual([404, "no such conversation"]);
      }
    }
  }, 60_000);

  it("lets Diego make a bot of his own, whose settings Carla reads and changes, and whose conversations she does not read", async () => {
    const made = await server.answer("POST", "/api/bots", diego.cookie, {}, withOnly({ name: "Reports" }, "automations", "teamwork"));
    expect([made.status, made.body.error]).toEqual([201, undefined]);
    reports = made.body.bot as Listed;
    const private_ = await open(diego, reports.id, "Draft");
    expect((await say(server, diego.cookie, reports, private_.threadId, "a draft nobody else reads")).status).toBeLessThan(300);

    expect([Boolean(await bot(diego, reports.id)), Boolean(await bot(ana, reports.id))]).toEqual([true, false]);
    expect((await server.answer("PATCH", `/api/bots/${reports.id}`, carla.cookie, {}, { title: "Monthly numbers" })).status).toBe(200);
    const seen = await bot(carla, reports.id);
    expect(seen).toMatchObject({ name: "Reports", title: "Monthly numbers", createdBy: diego.key, yourAccess: "edit" });
    expect(seen!.tasks.map((task) => task.threadId)).not.toContain(private_.threadId);
    expect(JSON.stringify(seen)).not.toContain("a draft nobody else reads");
    for (const threadId of [private_.threadId, reports.threadId]) expect([threadId, (await reading(carla, threadId)).status]).toEqual([threadId, 404]);
    expect((await say(server, carla.cookie, reports, private_.threadId, "let me in")).status).toBe(404);
    expect(await hits(carla, "draft nobody")).toEqual([]);
  }, 60_000);

  it("gives Ana the use of it, then its ownership, by Carla's hand and not by Ana's", async () => {
    const path = `/api/bots/${reports.id}`;
    const access = { everyone: "none", people: { [ana.key]: "chat" } };
    expect((await server.answer("PUT", `${path}/access`, diego.cookie, {}, access)).body).toMatchObject({ code: "permission", permission: "bots.manage" });
    await useBy(server, carla.cookie, reports, access);
    expect(await bot(ana, reports.id)).toMatchObject({ yourAccess: "chat" });
    reportsChat = await open(ana, reports.id, "Mine");
    expect((await say(server, ana.cookie, reports, reportsChat.threadId, "what do we have this month")).status).toBeLessThan(300);

    expect((await server.answer("PUT", `${path}/reports-to`, ana.cookie, {}, { person: ana.key })).status).toBe(403);
    expect((await server.answer("PUT", `${path}/reports-to`, carla.cookie, {}, { person: ana.key })).status).toBe(200);
    expect(await bot(ana, reports.id)).toMatchObject({ yourAccess: "edit", reportsTo: ana.key });
    // Owning the bot opens nobody's conversation with it: Diego's stays his, and Ana's is hers.
    expect((await bot(ana, reports.id))!.tasks.map((task) => task.threadId)).toContain(reportsChat.threadId);
    expect(await hits(ana, "draft nobody")).toEqual([]);
    expect((await reading(diego, reportsChat.threadId)).status).toBe(404);
    expect((await server.answer("PUT", `${path}/reports-to`, diego.cookie, {}, { person: diego.key })).status).toBe(403);
  }, 60_000);

  it("keeps each person's About you to them, with the name and address of their account", async () => {
    const me = (who: Person, method = "GET", body: unknown = {}) => server.answer(method, "/api/me", who.cookie, {}, body);
    expect(await me(ana)).toMatchObject({ status: 200, body: { name: "Ana", email: "ana@acme.test", aboutMe: "" } });
    expect(await me(ana, "PUT", { aboutMe: "I close the month." })).toMatchObject({ status: 200, body: { name: "Ana", email: "ana@acme.test", aboutMe: "I close the month." } });
    for (const extra of [{ name: "Carla" }, { displayName: "Carla" }, { email: "carla@acme.test" }, { avatarUrl: "https://example.test/a.png" }]) {
      expect([extra, (await me(ana, "PUT", { aboutMe: "Overwritten", ...extra })).status]).toEqual([extra, 400]);
    }
    expect((await me(ana)).body).toEqual({ name: "Ana", email: "ana@acme.test", aboutMe: "I close the month." });
    for (const who of [diego, carla]) {
      expect((await me(who)).body.aboutMe).toBe("");
      expect(JSON.stringify((await server.answer("GET", "/api/config", who.cookie)).body)).not.toContain("I close the month.");
    }
    for (const who of [diego, carla]) expect(chats.get(who)!.stream.events.filter((event) => JSON.stringify(event.data).includes("I close the month."))).toEqual([]);
    // A new bot's main conversation is its maker's: whoever manages bots reads the bot's instructions, never their About you.
    const rota = (await server.answer("POST", "/api/bots", diego.cookie, {}, withOnly({ name: "Rota" }, "automations", "teamwork"))).body.bot as Listed;
    expect((await me(diego, "PUT", { aboutMe: "I run the on-call rota." })).status).toBe(200);
    const prompt = await server.answer("GET", `/api/bots/${rota.id}/system-prompt`, carla.cookie);
    expect(prompt.status).toBe(200);
    expect(JSON.stringify(prompt.body)).not.toContain("I run the on-call rota.");
    expect((await me(diego, "PUT", { aboutMe: "" })).status).toBe(200);
    expect((await server.answer("DELETE", `/api/bots/${rota.id}`, carla.cookie)).status).toBe(200);
  }, 60_000);

  it("gives nobody a backup, whatever they manage: it would carry everyone's conversations", async () => {
    for (const cookie of [owner, carla.cookie]) {
      expect((await server.answer("GET", "/api/workspace-backup/status", cookie)).status).toBe(404);
      for (const path of ["export", "export-jobs", "upload", "preview", "restore"]) {
        expect([path, (await server.answer("POST", `/api/workspace-backup/${path}`, cookie, {}, { password: "a long enough password" })).status]).toEqual([path, 404]);
      }
    }
  }, 60_000);

  it("keeps everything Ana has when her address changes", async () => {
    expect((await server.answer("PUT", `/api/bots/${shared.id}/memory/mine/file`, ana.cookie, {}, { text: "Ana prefers short answers." })).status).toBe(200);
    for (const threadId of [chats.get(ana)!.threadId, reportsChat.threadId]) {
      await expect.poll(async () => ((await reading(ana, threadId)).body.messages as (Line & { role?: string; kind?: string })[]).some((line) => line.role === "bot" && line.kind === "text"), { timeout: 30_000 }).toBe(true);
    }
    before = await hers();
    expect(before).toMatchObject({ key: ana.key, memory: "Ana prefers short answers.", aboutMe: "I close the month.", found: expect.arrayContaining([chats.get(ana)!.threadId]) });
    expect(before.bots.map((one) => [one.id, one.person ?? one.reportsTo])).toEqual(expect.arrayContaining([[reports.id, ana.key], [expect.any(String), ana.key]]));

    expect((await server.answer("POST", "/api/identity/me/email", ana.cookie, {}, { email: MOVED })).body).toEqual({ status: "sent" });
    const link = () => /\/confirmar#([\w-]+)/.exec((mailbox.sent.findLast((mail) => mail.to === MOVED)?.data ?? "").replace(/=\r?\n/g, ""))?.[1];
    await expect.poll(link, { timeout: 15_000 }).toBeTruthy();
    expect((await server.answer("POST", "/api/identity/email/confirm", undefined, {}, { token: link() })).body).toEqual({ status: "done" });

    const people = (await server.answer("GET", "/api/team/people", diego.cookie)).body.people as { key: string; email: string }[];
    expect(people.filter((one) => one.key === ana.key).map((one) => one.email)).toEqual([MOVED]);
    expect(await hers()).toEqual(before);
    expect((await reading(diego, chats.get(ana)!.threadId)).status).toBe(404);
  }, 90_000);

  it("shuts Ana out when she is deactivated, losing and showing nothing of hers, and gives all of it back", async () => {
    const own = before.bots.find((one) => one.person === ana.key)!;
    const state = (value: "active" | "disabled") => server.answer("PATCH", `/api/identity/people/${ana.id}`, carla.cookie, {}, { state: value });
    const signIn = () => server.answer("POST", "/api/identity/sign-in", undefined, {}, { email: MOVED, password: PASSWORD });
    expect(await bot(carla, own.id)).toBeUndefined();

    expect((await state("disabled")).status).toBe(200);
    expect((await server.answer("GET", "/api/bots", ana.cookie)).status).toBe(401);
    expect((await signIn()).cookies.filter((one) => one.startsWith(IDENTITY_SESSION_COOKIE))).toEqual([]);
    expect(await bot(carla, reports.id)).toMatchObject({ reportsTo: ana.key });
    // Her own DmzBot is there for who manages bots to configure while she is away, and still not to read.
    expect(await bot(carla, own.id)).toMatchObject({ yourAccess: "edit" });
    expect(await bot(diego, own.id)).toBeUndefined();
    for (const who of [carla, diego]) {
      for (const threadId of [chats.get(ana)!.threadId, reportsChat.threadId, ...own.tasks]) expect([threadId, (await reading(who, threadId)).status]).toEqual([threadId, 404]);
      expect(await hits(who, "quarterly")).not.toContain(chats.get(ana)!.threadId);
    }

    expect((await state("active")).status).toBe(200);
    const back = await signIn();
    expect(back.body).toEqual({ status: "done" });
    ana.cookie = back.cookies.find((one) => one.startsWith(`${IDENTITY_SESSION_COOKIE}=`))!;
    expect(await hers()).toEqual(before);
    expect(await bot(carla, own.id)).toBeUndefined();
  }, 90_000);
});

describe("a conversation whose person was lost before a restart", () => {
  let server: IdentityServer;
  let ana: string, diego: string, manager: string, stranger: string;
  let bot: Bot;
  let lost: string;
  const SECRET = "the figure Ana asked about";

  beforeAll(async () => {
    server = await startIdentityServer();
    const owner = server.ownerCookie();
    [ana, diego, manager, stranger] = [server.cookieFor([]), server.cookieFor([]), server.cookieFor(["bots.manage"]), server.cookieFor(["bots.manage"])];
    bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Ledger", visibility: "everyone" }, "automations", "teamwork"))).body.bot as Bot;
    // Diego owns the bot and does not manage bots; the stranger manages bots and does not read this one.
    await useBy(server, owner, bot, { everyone: "none", people: { [await keyOf(server, ana)]: "chat", [await keyOf(server, diego)]: "chat", [await keyOf(server, manager)]: "chat" } });
    expect((await server.answer("PUT", `/api/bots/${bot.id}/reports-to`, owner, {}, { person: await keyOf(server, diego) })).status).toBe(200);
    const stream = server.stream(ana);
    lost = ((await server.answer("POST", `/api/bots/${bot.id}/tasks`, ana, {}, { title: "Figures" })).body.task as { threadId: string }).threadId;
    expect((await say(server, ana, bot, lost, SECRET)).status).toBeLessThan(300);
    await told(stream, SECRET);
    expect((await server.answer("GET", `/api/threads/${lost}/messages`, manager)).status, "Ana's, before the damage").toBe(404);
    // What a save lost before a restart leaves: the conversation, with nobody recorded on it.
    await server.restart((dataDir) => {
      const file = join(dataDir, "thread-starters.json");
      const starters = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
      delete starters[lost];
      writeFileSync(file, JSON.stringify(starters));
    });
  }, 180_000);
  afterAll(async () => { await server?.stop(); });

  const listed = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).find((one) => one.id === bot.id)?.tasks.map((task) => task.threadId) ?? [];

  it("is listed and read by whoever manages bots and reads the bot, and by nobody else, its owner included", async () => {
    expect(await listed(manager)).toContain(lost);
    expect(JSON.stringify((await server.answer("GET", `/api/threads/${lost}/messages`, manager)).body)).toContain(SECRET);
    for (const [who, cookie] of [["Diego, the owner", diego], ["Ana", ana], ["the stranger", stranger]] as const) {
      expect([who, (await listed(cookie)).includes(lost)]).toEqual([who, false]);
      expect([who, (await server.answer("GET", `/api/threads/${lost}/messages`, cookie)).status]).toEqual([who, 404]);
    }
  });

  it("streams to whoever manages bots and reads the bot, and not to its owner", async () => {
    const theirs = server.stream(manager), owners = server.stream(diego);
    await Promise.all([theirs, owners].map((one) => one.waitFor((event) => event.event === "hello")));
    expect((await say(server, manager, bot, lost, "a line after the restart")).status).toBeLessThan(300);
    await told(theirs, "a line after the restart");
    // Sent after the manager's line: once Diego reads it, the manager's would have reached him.
    const room = await roomOf(server, server.ownerCookie(), bot);
    expect((await post(server, diego, room, "a line for the room")).status).toBeLessThan(300);
    await told(owners, "a line for the room");
    expect(owners.events.filter((event) => JSON.stringify(event.data).includes(lost))).toEqual([]);
  }, 60_000);

  it("shows its notifications to whoever manages bots and reads the bot, and not to its owner", async () => {
    const notified = async (cookie: string) => ((await server.answer("GET", "/api/notifications", cookie)).body.notifications as { threadId?: string }[]).map((entry) => entry.threadId);
    await expect.poll(() => notified(manager), { timeout: 30_000 }).toContain(lost);
    for (const cookie of [diego, ana, stranger]) expect(await notified(cookie)).not.toContain(lost);
  }, 60_000);
});
