// A bot's tables and Data sheet are its conversation's audience's (ADR 0011, item 2.8), proven through the real server.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DATA_ROUTES } from "../../shared/data-surface.ts";
import { DATA_TOOLS_POINTER } from "../data-prompt.ts";
import { startIdentityServer, type EventStreamReader, type IdentityServer } from "../testing/identity-server.ts";
import { BUILT_IN_DATA_SYSTEM_PROMPT } from "./instructions.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const KEY = "data-per-layer";
const OF_A = "value-of-person-a", OF_ROOM = "value-of-the-room";
type Any = Record<string, any>;
type Tool = (name: string, args: Any) => Promise<Any>;

let server: IdentityServer;
let personA: string, personB: string, manager: string;
let bot: Any, room: Any, threadA: string, threadA2: string, threadB: string;
let toolA: Tool, toolA2: Tool, toolB: Tool, toolRoom: Tool;
const live: Record<string, EventStreamReader> = {};

const open = async (cookie: string, title: string) => {
  const made = await server.answer("POST", `/api/bots/${bot.id}/tasks`, cookie, {}, { title });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return (made.body as Any).task.threadId as string;
};
const turnOf = async (cookie: string, threadId: string, botId = bot.id): Promise<Tool> => {
  const { status, body } = await server.answer("POST", "/api/testing/internal-capability", cookie, { "x-dmzbot-test-capability": KEY }, { botId, threadId, kind: "data" });
  expect(status, JSON.stringify(body)).toBe(201);
  return async (name, args) => {
    const got = await server.answer("POST", "/api/internal/data/mcp", undefined, { authorization: `Bearer ${(body as Any).token}` }, { method: "tools/call", params: { name, arguments: args } });
    expect(got.status, JSON.stringify(got.body)).toBe(200);
    return (got.body as Any).result;
  };
};
const works = async (answered: Promise<Any>) => {
  const got = await answered;
  expect(got.isError, JSON.stringify(got).slice(0, 400)).not.toBe(true);
  return got;
};
const titlesOn = (stream: EventStreamReader) => stream.events.filter((one) => one.event === "data").flatMap((one) => (one.data.sheet as Any).cards.map((card: Any) => card.title as string));

beforeAll(async () => {
  server = await startIdentityServer({ DMZ_TEST_INTERNAL_CAPABILITY_KEY: KEY });
  const owner = server.ownerCookie();
  personA = server.cookieFor([]);
  personB = server.cookieFor([]);
  manager = server.cookieFor(["bots.manage", "server.manage"]);
  bot = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Helper", visibility: "everyone" }, "data", "pages"))).body as Any).bot;
  const other = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Second", visibility: "everyone" }, "data", "pages"))).body as Any).bot;
  const made = await server.answer("POST", "/api/groups", owner, {}, { name: "Shared room", memberIds: [bot.id, other.id] });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  room = (made.body as Any).group;
  for (const [name, cookie] of Object.entries({ owner, personA, personB, manager })) {
    live[name] = server.stream(cookie);
    await live[name]!.waitFor((one) => one.event === "hello");
  }
  threadA = await open(personA, "Conversation A");
  threadA2 = await open(personA, "Conversation A, again");
  threadB = await open(personB, "Conversation B");
  toolA = await turnOf(personA, threadA);
  toolA2 = await turnOf(personA, threadA2);
  toolB = await turnOf(personB, threadB);
  toolRoom = await turnOf(owner, room.threadId);
  await works(toolA("data_sql", { sql: `CREATE TABLE of_a AS SELECT '${OF_A}' AS v` }));
  await works(toolA("data_show", { kind: "table", title: "Sheet of A", sql: "SELECT * FROM of_a" }));
  await works(toolRoom("data_sql", { sql: `CREATE TABLE of_room AS SELECT '${OF_ROOM}' AS v` }));
  await works(toolRoom("data_show", { kind: "table", title: "Sheet of the room", sql: "SELECT * FROM of_room" }));
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("the event stream", () => {
  const sees = { owner: ["Sheet of the room"], personA: ["Sheet of A", "Sheet of the room"], personB: ["Sheet of the room"], manager: ["Sheet of the room"] };

  it("brings a sheet only to its audience, live", async () => {
    for (const [name, titles] of Object.entries(sees)) {
      await live[name]!.waitFor((one) => one.event === "data" && JSON.stringify(one.data).includes("Sheet of the room"));
      expect([...new Set(titlesOn(live[name]!))].sort(), name).toEqual(titles);
    }
  });

  it("brings it only to its audience when a stream resumes", async () => {
    for (const [name, cookie] of Object.entries({ personA, personB, manager })) {
      const cursor = String((live[name]!.events.find((one) => one.event === "hello")!.data as Any).cursor);
      const resumed = server.stream(cookie, `?since=${encodeURIComponent(cursor)}`);
      expect((await resumed.waitFor((one) => one.event === "hello")).data.resumed, name).toBe(true);
      await resumed.waitFor((one) => one.event === "data" && JSON.stringify(one.data).includes("Sheet of the room"));
      expect([...new Set(titlesOn(resumed))].sort(), name).toEqual(sees[name as keyof typeof sees]);
      resumed.close();
    }
  });

  it("names the bot and the scope, never whose layer it is", () => {
    const frames = live.personA!.events.filter((one) => one.event === "data");
    expect(new Set(frames.map((one) => `${one.data.botId} ${one.data.scope} ${(one.data.sheet as Any).scope}`))).toEqual(new Set([`${bot.id} member member`, `${bot.id} room:${room.id} room:${room.id}`]));
    expect(JSON.stringify(frames)).not.toMatch(/audience|--member-|p_[\w-]{22}/);
  });
});

describe("a turn", () => {
  it("reads its conversation's tables, one set for all of a person's conversations with the bot", async () => {
    expect(JSON.stringify(await works(toolA2("data_sql", { sql: "SELECT * FROM of_a" })))).toContain(OF_A);
    expect(JSON.stringify(await works(toolRoom("data_sql", { sql: "SELECT * FROM of_room" })))).toContain(OF_ROOM);
  });

  it("reaches no other person's and no room's", async () => {
    for (const [tool, table] of [[toolB, "of_a"], [toolRoom, "of_a"], [toolB, "of_room"], [toolA, "of_room"]] as const) {
      const got = await tool("data_sql", { sql: `SELECT * FROM ${table}` });
      expect(got.isError, JSON.stringify(got)).toBe(true);
      expect(got.structuredContent.code).toBe("table_not_found");
    }
    const described = JSON.stringify(await toolB("data_describe", {}));
    for (const text of ["of_a", "of_room", "Sheet of"]) expect(described).not.toContain(text);
  });
});

describe("the Data tab", () => {
  const sheetOf = async (cookie: string, threadId: string, botId = bot.id) => {
    const { status, body } = await server.answer("GET", DATA_ROUTES.sheet(botId, threadId), cookie);
    return { status, tables: (body as Any).tables?.map((table: Any) => table.name), cards: (body as Any).sheet?.cards.map((card: Any) => card.title), scope: (body as Any).sheet?.scope, error: (body as Any).error };
  };

  it("shows what the bot sees in the open conversation", async () => {
    for (const threadId of [threadA, threadA2]) expect(await sheetOf(personA, threadId)).toMatchObject({ status: 200, tables: ["of_a"], cards: ["Sheet of A"], scope: "member" });
    expect(await sheetOf(personB, threadB)).toMatchObject({ status: 200, tables: [], cards: [], scope: "member" });
    for (const cookie of [personA, personB]) expect(await sheetOf(cookie, room.threadId)).toMatchObject({ status: 200, tables: ["of_room"], cards: ["Sheet of the room"], scope: `room:${room.id}` });
  });

  it("answers another person's conversation, another bot's, a room without the bot and one that never was alike", async () => {
    const without = ((await server.answer("POST", "/api/bots", server.ownerCookie(), {}, withOnly({ name: "Outside the room", visibility: "everyone" }, "data", "pages"))).body as Any).bot;
    const refused = await sheetOf(personB, "never-was");
    expect(refused).toMatchObject({ status: 404, error: { code: "source_not_found", message: "no such conversation" } });
    for (const cookie of [personB, manager, server.ownerCookie()]) expect(await sheetOf(cookie, threadA)).toEqual(refused);
    expect(await sheetOf(personB, threadB, without.id)).toEqual(refused);
    expect(await sheetOf(personB, room.threadId, without.id)).toEqual(refused);
    for (const cookie of [personB, manager]) {
      const rows = await server.answer("POST", DATA_ROUTES.page(bot.id, threadA), cookie, {}, { table: "of_a", offset: 0, limit: 10 });
      expect([rows.status, JSON.stringify(rows.body).includes(OF_A)]).toEqual([404, false]);
    }
    expect((await server.answer("GET", `/api/bots/${bot.id}/data`, personA)).status).toBe(400);
  });
});

describe("a room's bots with data", () => {
  const list = async (cookie: string | undefined, groupId: string) => {
    const got = await server.answer("GET", DATA_ROUTES.room(groupId), cookie);
    return [got.status, got.body];
  };
  const notThere = [404, { error: "no such channel" }];

  it("are those with tables in the room's own layer, for whoever reads the room", async () => {
    for (const cookie of [personA, personB, manager]) expect(await list(cookie, room.id)).toEqual([200, { bots: [bot.id] }]);
    expect(await list(manager, "never-was")).toEqual(notThere);
    expect((await list(undefined, room.id))[0]).toBe(401);
  });

  it("are not told to whoever does not read the room, even one who manages its bots, and a loaded table without a card counts", async () => {
    const owner = server.ownerCookie();
    const make = async (name: string) => ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, visibility: "everyone" }, "data", "pages"))).body as Any).bot;
    const kept = await make("Kept"), other = await make("Idle");
    const made = await server.answer("POST", "/api/groups", owner, {}, { name: "Kept room", memberIds: [kept.id, other.id] });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const closed = (made.body as Any).group;
    const people = ((await server.answer("GET", "/api/team/people", owner)).body as Any).people as Any[];
    const me = ((await server.answer("GET", "/api/identity/me", personA)).body as Any).person;
    const key = people.find((person) => person.email === me.email)!.key;
    await works((await turnOf(owner, closed.threadId, kept.id))("data_sql", { sql: "CREATE TABLE loaded AS SELECT 1 AS n" }));
    expect((await server.answer("PATCH", `/api/bots/${kept.id}`, owner, {}, { visibility: { people: [key] } })).status).toBe(200);
    expect(await list(personA, closed.id)).toEqual([200, { bots: [kept.id] }]);
    for (const cookie of [personB, manager]) expect(await list(cookie, closed.id)).toEqual(notThere);
  });
});

describe("the whole tab", () => {
  const post = (cookie: string, route: string, body: unknown, method = "POST") => server.answer(method, route, cookie, {}, body);

  it("works for a person without any administrative permission, in their own conversation", async () => {
    const mine = await open(personA, "Working in the tab");
    const ran = await post(personA, DATA_ROUTES.run(bot.id, mine), { sql: "SELECT v, 1 AS n FROM of_a", title: "Edited by hand" });
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const id = (ran.body as Any).card.id as string;
    expect((await post(personA, DATA_ROUTES.card(bot.id, mine, id), { title: "Renamed" }, "PATCH")).body).toMatchObject({ card: { title: "Renamed" } });
    expect((await post(personA, DATA_ROUTES.cancel(bot.id, mine), { cardId: id })).status).toBe(200);
    expect((await server.answer("GET", DATA_ROUTES.stats(bot.id, mine, "of_a"), personA)).body).toMatchObject({ rowCount: 1 });
    expect((await server.answer("GET", DATA_ROUTES.histogram(bot.id, mine, "of_a", "v"), personA)).status).toBe(200);
    expect((await post(personA, DATA_ROUTES.export(bot.id, mine), { table: "of_a", format: "csv" })).status).toBe(200);
    const chart = (await works(toolA("data_show", { kind: "chart", title: "Chart of A", sql: "SELECT 1 AS x, 2 AS y", chart: { type: "bar", x: "x", y: "y" } }))).structuredContent.id as string;
    expect(await server.call("GET", DATA_ROUTES.image(bot.id, mine, chart), personA)).toBe(200);
    expect(await server.call("GET", DATA_ROUTES.image(bot.id, threadA, chart), personB)).toBe(404);
    expect((await post(personA, DATA_ROUTES.card(bot.id, mine, id), {}, "DELETE")).body).toEqual({ ok: true });
  });

  it("is closed to everyone else, whatever they manage", async () => {
    for (const cookie of [personB, manager, server.ownerCookie()]) {
      const requests: Array<[string, string, unknown?]> = [
        ["POST", DATA_ROUTES.run(bot.id, threadA), { sql: "SELECT * FROM of_a" }], ["POST", DATA_ROUTES.cancel(bot.id, threadA), { cardId: "c_1" }],
        ["PATCH", DATA_ROUTES.card(bot.id, threadA, "c_1"), { title: "x" }], ["DELETE", DATA_ROUTES.card(bot.id, threadA, "c_1")],
        ["GET", DATA_ROUTES.stats(bot.id, threadA, "of_a")], ["GET", DATA_ROUTES.histogram(bot.id, threadA, "of_a", "v")],
        ["GET", DATA_ROUTES.image(bot.id, threadA, "c_1")], ["POST", DATA_ROUTES.export(bot.id, threadA), { table: "of_a", format: "csv" }],
      ];
      for (const [method, route, body] of requests) {
        const got = await server.answer(method, route, cookie, {}, body ?? {});
        expect([got.status, got.body], `${method} ${route}`).toEqual([404, { error: { code: "source_not_found", message: "no such conversation" } }]);
      }
    }
    const { body } = await server.answer("GET", DATA_ROUTES.sheet(bot.id, threadA), personA);
    expect((body as Any).sheet.cards.map((card: Any) => card.title)).toContain("Sheet of A");
  });
});

describe("files", () => {
  const data = () => dirname(server.dumpPath);
  const write = (folder: string, name: string) => { mkdirSync(folder, { recursive: true }); const path = join(folder, name); writeFileSync(path, "id\n1\n"); return path; };
  const refused = async (answered: Promise<Any>, code: string) => { const got = await answered; expect([got.isError, got.structuredContent?.code], JSON.stringify(got).slice(0, 300)).toEqual([true, code]); };
  const ownFolder = (threadId: string) => join(data(), "task-workspaces", bot.id, threadId);

  it("load from the conversation's own folder, and from no other conversation's, the bot's common one or another layer's", async () => {
    await works(toolA("data_load", { source: write(ownFolder(threadA), "mine.csv"), name: "mine" }));
    await works(toolA("data_load", { source: "mine.csv", name: "mine_relative" }));
    await refused(toolB("data_load", { source: join(ownFolder(threadA), "mine.csv"), name: "stolen" }), "source_not_found");
    const common = write(join(data(), "workspaces", bot.id), "common.csv");
    for (const tool of [toolA, toolB, toolRoom]) await refused(tool("data_load", { source: common, name: "common" }), "source_not_found");
    const roomLayer = join(data(), "bots", `${bot.id}--room-${room.id}`);
    expect(existsSync(roomLayer)).toBe(true);
    await refused(toolA("data_load", { source: roomLayer, kind: "folder", name: "database" }), "source_not_found");
  });

  it("are exported by the bot to the conversation's own folder and nowhere else, and by the tab to no folder", async () => {
    const made = await works(toolA("data_export", { sql: "SELECT v FROM of_a", format: "csv" }));
    expect(dirname(made.structuredContent.path)).toBe(ownFolder(threadA));
    const tab = await server.answer("POST", DATA_ROUTES.export(bot.id, threadA2), personA, {}, { table: "of_a", format: "csv" });
    // The tab's file goes to the browser: the server keeps none and names no path.
    expect([tab.status, tab.body]).toEqual([200, {}]);
    expect(existsSync(join(ownFolder(threadA2), "of_a.csv"))).toBe(false);
    mkdirSync(join(data(), "Downloads"), { recursive: true });
    for (const folder of [join(data(), "Downloads"), join(data(), "workspaces", bot.id), ownFolder(threadB)]) {
      await refused(toolA("data_export", { sql: "SELECT 1", format: "csv", path: join(folder, "out.csv") }), "invalid_input");
      expect(existsSync(join(folder, "out.csv"))).toBe(false);
    }
  });

  it("of a room are exported to the room's folder, load back from it and can be attached there", async () => {
    const made = (await works(toolRoom("data_export", { sql: "SELECT v FROM of_room", format: "csv" }))).structuredContent.path as string;
    expect(dirname(made)).toBe(join(data(), "workspaces", `${bot.id}--room-${room.id}`));
    await works(toolRoom("data_load", { source: made, name: "again" }));
    await refused(toolA("data_load", { source: made, name: "stolen" }), "source_not_found");
    const attach = async (cookie: string, threadId: string) => {
      const { body } = await server.answer("POST", "/api/testing/internal-capability", cookie, { "x-dmzbot-test-capability": KEY }, { botId: bot.id, threadId });
      return server.answer("POST", "/api/internal/attach-file", undefined, { authorization: `Bearer ${(body as Any).token}` }, { path: made });
    };
    const sent = await attach(server.ownerCookie(), room.threadId);
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    expect((await attach(personA, threadA)).status).toBeGreaterThanOrEqual(400);
  });

  it("in a configured folder load from it, and are exported to the person's own", async () => {
    const project = join(data(), "project");
    write(project, "shared.csv");
    const made = await server.answer("POST", `/api/bots/${bot.id}/tasks`, server.ownerCookie(), {}, { title: "In a project", cwd: project });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const tool = await turnOf(server.ownerCookie(), (made.body as Any).task.threadId);
    await works(tool("data_load", { source: "shared.csv", name: "shared" }));
    const path = (await works(tool("data_export", { table: "shared", format: "csv" }))).structuredContent.path as string;
    expect(dirname(path).startsWith(join(data(), "workspaces", `${bot.id}--member-`))).toBe(true);
    await refused(tool("data_export", { table: "shared", format: "csv", path: join(project, "out.csv") }), "invalid_input");
  });
});

describe("the prompt", () => {
  const asked = async (cookie: string, threadId: string, text: string) => {
    const sent = await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    let dump = "";
    await expect.poll(async () => {
      const { body } = await server.answer("GET", `/api/threads/${threadId}/messages`, cookie);
      dump = existsSync(server.dumpPath) ? readFileSync(server.dumpPath, "utf8") : "";
      return dump.includes(text) && (body as Any).messages.some((line: Any) => line.role === "bot" && line.text);
    }, { timeout: 30_000 }).toBe(true);
    return JSON.stringify(JSON.parse(dump));
  };
  const within = (text: string) => JSON.stringify(text).slice(1, -1);

  it("carries the guide where the conversation has data, and the short line where only another person's has", async () => {
    const personC = server.cookieFor([]);
    const forC = await asked(personC, await open(personC, "Greeting C"), "Good morning, person C here.");
    expect([forC.includes(within(DATA_TOOLS_POINTER)), forC.includes(within(BUILT_IN_DATA_SYSTEM_PROMPT))]).toEqual([true, false]);
    const forA = await asked(personA, await open(personA, "Greeting A"), "Good morning, person A here.");
    expect([forA.includes(within(DATA_TOOLS_POINTER)), forA.includes(within(BUILT_IN_DATA_SYSTEM_PROMPT))]).toEqual([false, true]);
  }, 90_000);
});

describe("a page the bot made", () => {
  it("reads the data of its own conversation alone, for whoever may open it", async () => {
    const cards: Record<string, string> = {};
    for (const [threadId, cookie] of [[threadA, personA], [threadB, personB], [room.threadId, personB]] as const) {
      const minted = await server.answer("POST", "/api/testing/internal-capability", cookie, { "x-dmzbot-test-capability": KEY }, { botId: bot.id, threadId });
      const shown = await server.answer("POST", "/api/internal/options-card", undefined, { authorization: `Bearer ${(minted.body as Any).token}` }, { tool: "show_html", html: "<p>Totals</p>", title: "Totals", uses: ["data"] });
      expect(shown.status, JSON.stringify(shown.body)).toBe(201);
      cards[threadId] = (shown.body as Any).messageId;
    }
    const query = (cookie: string, threadId: string, table: string) => server.answer("POST", `/api/bots/${bot.id}/apps/${cards[threadId]}/rpc`, cookie, {}, { threadId, method: "dmzbot/data/query", params: { sql: `SELECT * FROM ${table}` } });
    const own = await query(personA, threadA, "of_a"), inRoom = await query(personB, room.threadId, "of_room");
    expect([own.status, JSON.stringify(own.body).includes(OF_A)], JSON.stringify(own.body)).toEqual([200, true]);
    expect([inRoom.status, JSON.stringify(inRoom.body).includes(OF_ROOM)], "a page reads no data in a room").toEqual([409, false]);
    for (const got of [await query(personB, threadB, "of_a"), await query(personB, threadB, "of_room")]) {
      expect((got.body as Any).error?.message, JSON.stringify(got.body)).toMatch(/^of_(?:a|room)\b/);
      expect(JSON.stringify(got.body)).not.toMatch(new RegExp(`${OF_A}|${OF_ROOM}`));
    }
    for (const cookie of [personB, manager, server.ownerCookie()]) {
      const got = await query(cookie, threadA, "of_a");
      expect([got.status, JSON.stringify(got.body).includes(OF_A)]).toEqual([404, false]);
    }
  });
});

// Last: the restart ends the streams and the turns above.
describe("a conversation whose person was lost", () => {
  it("is read by whoever manages bots, apart from their own", async () => {
    const lost = await open(personB, "Nobody's now"), mine = await open(manager, "The manager's own");
    await works((await turnOf(manager, mine))("data_sql", { sql: "CREATE TABLE of_manager AS SELECT 1 AS n" }));
    await server.restart((dataDir) => {
      const path = join(dataDir, "thread-starters.json"), kept = readFileSync(path, "utf8"), file = JSON.parse(kept);
      const forget = (at: Any) => { for (const key of Object.keys(at)) if (key === lost) delete at[key]; else if (at[key] && typeof at[key] === "object") forget(at[key]); };
      forget(file);
      expect(JSON.stringify(file)).not.toBe(JSON.stringify(JSON.parse(kept)));
      writeFileSync(path, JSON.stringify(file));
    });
    await works((await turnOf(manager, lost))("data_sql", { sql: "CREATE TABLE of_lost AS SELECT 1 AS n" }));
    const tab = async (cookie: string, threadId: string) => {
      const { status, body } = await server.answer("GET", DATA_ROUTES.sheet(bot.id, threadId), cookie);
      return [status, (body as Any).sheet?.scope, (body as Any).tables?.map((table: Any) => table.name)];
    };
    expect(await tab(manager, lost)).toEqual([200, "managers", ["of_lost"]]);
    expect(await tab(manager, mine)).toEqual([200, "member", ["of_manager"]]);
    for (const cookie of [personA, personB]) expect(await tab(cookie, lost)).toEqual([404, undefined, undefined]);
    // What was there before the restart is still each person's.
    expect((await tab(personA, threadA))[2]).toContain("of_a");
  });
});
