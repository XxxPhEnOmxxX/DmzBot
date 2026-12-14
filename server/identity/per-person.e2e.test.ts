// Each person's own data on the real server in server mode (ADR 0011): a private conversation stays off everyone else's
// lists, searches, notifications and event stream, an admin's and the Owner's included.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { nameFromEmail } from "../../shared/bot-owner.ts";
import { startIdentityServer, type EventStreamReader, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId: string; tasks: { threadId: string; unread?: boolean; private?: boolean }[] };

const botFor = async (server: IdentityServer, cookie: string, id: string) =>
  ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).find((bot) => bot.id === id)!;
const say = (server: IdentityServer, cookie: string, bot: { id: string }, threadId: string, text: string) =>
  server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() });
const useBy = async (server: IdentityServer, owner: string, bot: { id: string }, access: unknown) =>
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, access)).status).toBe(200);
const keyOf = async (server: IdentityServer, cookie: string) => {
  const { email } = (await server.answer("GET", "/api/identity/me", cookie)).body.person as { email: string };
  return ((await server.answer("GET", "/api/team/people", cookie)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
};
const told = (stream: EventStreamReader, text: string) => stream.waitFor((event) => event.event === "message" && JSON.stringify(event.data).includes(text), 30_000);

describe("a private conversation on a server", () => {
  let server: IdentityServer;
  let owner: string, ana: string, diego: string, manager: string;
  let bot: Bot;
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
    bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Helper", visibility: "everyone" })).body.bot as Bot;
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
    expect((await say(server, diego, bot, bot.threadId, "a line for everyone")).status).toBeLessThan(300);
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

  it("keeps each person's own unread mark on the shared chat", async () => {
    const unread = async (cookie: string) => (await botFor(server, cookie, bot.id)).tasks.find((task) => task.threadId === bot.threadId)?.unread === true;
    await expect.poll(() => unread(ana), { timeout: 30_000 }).toBe(true);
    expect((await server.answer("POST", `/api/bots/${bot.id}/read`, ana, {}, { threadId: bot.threadId })).status).toBeLessThan(300);
    expect([await unread(ana), await unread(diego)]).toEqual([false, true]);
  }, 60_000);

  it("keeps each person's own bot order, the Owner's included", async () => {
    const second = (await server.answer("POST", "/api/bots", owner, {}, { name: "Second", visibility: "everyone" })).body.bot as Bot;
    const order = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).map((one) => one.id).filter((id) => id === bot.id || id === second.id);
    const before = await order(diego);
    expect((await server.answer("PUT", "/api/bots/order", owner, {}, { botIds: [...before].reverse() })).status).toBe(200);
    expect(await order(owner)).toEqual([...before].reverse());
    expect([await order(diego), await order(ana)]).toEqual([before, before]);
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
    const made = await server.answer("POST", "/api/bots", diego, {}, { name: "Reports" });
    expect([made.status, made.body.error]).toEqual([201, undefined]);
    bot = made.body.bot as Bot;
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("is seen by them and by who manages bots, and for anyone else does not exist", async () => {
    expect([await sees(diego), await sees(carla), await sees(ana)]).toEqual([true, true, false]);
    const hidden = await server.answer("GET", `/api/bots/${bot.id}/threads`, ana);
    expect([hidden.status < 400, (await say(server, ana, bot, bot.threadId, "hello")).status]).toEqual([false, 404]);
    expect((await server.answer("POST", "/api/bots", ana, {}, { name: "Mine" })).body).toMatchObject({ code: "permission", permission: "bots.create" });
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

  it("is handed on by its owner or who manages bots, and the Activity says so by key", async () => {
    const [anaKey, diegoKey] = [await keyOf(server, ana), await keyOf(server, diego)], path = `/api/bots/${bot.id}/reports-to`;
    expect((await server.answer("PUT", path, ana, {}, { person: anaKey })).status).toBe(404);
    await useBy(server, carla, bot, { everyone: "none", people: { [anaKey]: "chat" } });
    expect((await server.answer("PUT", path, ana, {}, { person: anaKey })).body).toMatchObject({ errorKey: "serverError.owner.notAllowed" });
    await useBy(server, carla, bot, { everyone: "none", people: {} });

    const during = server.stream(ana);
    await during.waitFor((event) => event.event === "hello");
    const given = await server.answer("PUT", path, diego, {}, { person: anaKey });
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

  it("is never asked for nor shared by a conversation, and is deleted only by who manages bots", async () => {
    for (const [method, path] of [["POST", `/api/bots/${bot.id}/access-request`], ["POST", `/api/bots/${bot.id}/tasks/${bot.threadId}/share`]] as const) {
      expect([path, (await server.answer(method, path, diego)).body.code]).toEqual([path, "server_mode"]);
    }
    expect((await server.answer("DELETE", `/api/bots/${bot.id}`, diego)).status).toBe(403);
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

  const common = async (name: string) => (await server.answer("POST", "/api/bots", owner, {}, { name, visibility: "everyone" })).body.bot as Bot;
  const open = async (cookie: string, since?: string) => {
    const stream = server.stream(cookie, since === undefined ? "" : `?since=${encodeURIComponent(since)}`);
    const { cursor, resumed } = (await stream.waitFor((event) => event.event === "hello")).data as { cursor: string; resumed: boolean };
    return { stream, cursor, resumed };
  };
  const tell = async (cookie: string, bot: Bot, text: string) => {
    await expect.poll(async () => (await botFor(server, carla, bot.id) as Bot & { busy?: boolean }).busy === true, { timeout: 30_000 }).toBe(false);
    expect((await say(server, cookie, bot, bot.threadId, text)).status).toBeLessThan(300);
  };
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

    const back = await open(ana, hers.cursor), out = await open(diego, his.cursor);
    expect([back.resumed, out.resumed]).toEqual([false, false]);
    const read = await server.answer("GET", `/api/threads/${bot.threadId}/messages`, ana);
    for (const text of ["said before the change", "said while away"]) expect(JSON.stringify(read.body)).toContain(text);
    expect(await botFor(server, diego, bot.id)).toBeUndefined();
    expect((await server.answer("GET", `/api/threads/${bot.threadId}/messages`, diego)).status).toBe(404);

    await tell(ana, bot, "said after coming back");
    await told(back.stream, "said after coming back");
    // Sent after Ana's: once Diego reads it, hers would have reached them.
    await tell(diego, other, "a line in the other bot");
    await told(out.stream, "a line in the other bot");
    expect(names(out.stream, bot.id, bot.threadId, "said ")).toEqual([]);

    const again = await open(ana, back.cursor), outAgain = await open(diego, out.cursor);
    expect([again.resumed, outAgain.resumed]).toEqual([true, true]);
    await told(again.stream, "said after coming back");
    await told(outAgain.stream, "a line in the other bot");
    expect(names(outAgain.stream, bot.id, bot.threadId, "said ")).toEqual([]);
  }, 180_000);

  it("starts over from a cursor taken at the change itself, and resumes from the first event after it", async () => {
    const bot = await common("Quiet");
    await useBy(server, carla, bot, { everyone: "none", people: { [await keyOf(server, ana)]: "chat" } });
    const first = await open(ana);
    const same = await open(ana, first.cursor);
    expect([same.cursor, same.resumed]).toEqual([first.cursor, false]);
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
    expect((await say(server, ana, bot, bot.threadId, "may I")).status).toBe(403);
    await tell(owner, bot, "still listening");
    await told(stream, "still listening");
  }, 120_000);
});

describe("a run in a conversation several people read", () => {
  let server: IdentityServer;
  beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" }); }, 90_000);
  afterAll(async () => { await server?.stop(); });

  it("is stopped by whoever asked for it or manages bots, and another person's line waits", async () => {
    const owner = server.ownerCookie(), ana = server.cookieFor([]), diego = server.cookieFor([]);
    const bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Helper", visibility: "everyone" })).body.bot as Bot;
    expect((await say(server, ana, bot, bot.threadId, "take your time")).status).toBeLessThan(300);
    await expect.poll(async () => (await botFor(server, ana, bot.id) as Bot & { busy?: boolean }).busy, { timeout: 30_000 }).toBe(true);
    const stream = server.stream(diego);
    expect((await say(server, diego, bot, bot.threadId, "mine can wait")).status).toBeLessThan(300);
    await stream.waitFor((event) => event.event === "bot.queued" && JSON.stringify(event.data).includes("mine can wait"), 30_000);
    const interrupt = (cookie: string) => server.answer("POST", `/api/bots/${bot.id}/interrupt`, cookie, {}, { threadId: bot.threadId });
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
    const bot = (await server.answer("POST", "/api/bots", owner, {}, { name: `${name} bot` })).body.bot as { id: string };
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
    const bot = (await server.answer("POST", "/api/bots", botOwner, {}, { name: "Helper" })).body.bot as { id: string };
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
