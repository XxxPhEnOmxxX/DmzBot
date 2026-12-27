// A subject's conversation (ADR 0020, item 7) on the real server in server mode: who reads it by the API, the search and
// the stream, and what a turn in it is given of another subject. Nothing opens one yet, so the test marks two on disk.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { createHarnessClient } from "../drivers/agents-client.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { openWorkLines } from "../work-lines/lines.ts";
import { startIdentityServer, type EventStreamReader, type IdentityServer } from "../testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-subject-e2e-")), gate = join(folder, "finish");
let server: IdentityServer;
let owner: string, chats: string, views: string, manager: string, none: string, writer: string;
let bot: { id: string }, room: { id: string; threadId: string };
let first: string, second: string, mine: string, again: string, line: string;
const FIRST = "Sardinha", SECOND = "Tangerina", NOTE = "Lanterna", MINE = "Girassol", AGAIN = "Marmelo";

const send = async (cookie: string, method: string, path: string, body?: unknown) => {
  const result = await server.answer(method, path, cookie, {}, body);
  expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
  return result.body as Record<string, any>;
};
const say = (cookie: string, threadId: string, text: string) => send(cookie, "POST", `/api/bots/${bot.id}/messages`, { text, threadId, sendId: randomUUID() });
const access = async (people: Record<string, string>) => {
  const listed = (await send(owner, "GET", "/api/team/people")).people as { key: string; email: string }[];
  const entries = await Promise.all(Object.entries(people).map(async ([cookie, level]) => {
    const { email } = (await send(cookie, "GET", "/api/identity/me")).person as { email: string };
    return [listed.find((one) => one.email === email)!.key, level];
  }));
  await send(owner, "PUT", `/api/bots/${bot.id}/access`, { everyone: "none", people: Object.fromEntries(entries) });
};
const status = async (cookie: string, threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).status;
const told = (stream: EventStreamReader, text: string) => stream.waitFor((event) => event.event === "message" && JSON.stringify(event.data).includes(text), 30_000);

const idle = (cookie: string, threadId: string) => vi.waitFor(async () => expect(((await send(cookie, "GET", "/api/bots")).bots as { id: string; tasks: { threadId: string; busy?: boolean }[] }[])
  .find((one) => one.id === bot.id)!.tasks.find((task) => task.threadId === threadId)?.busy ?? false).toBe(false), { timeout: 60_000, interval: 100 });

beforeAll(async () => {
  writeFileSync(gate, "finish");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });
  owner = server.ownerCookie();
  [writer, chats, views, manager, none] = [server.cookieFor([]), server.cookieFor([]), server.cookieFor([]), server.cookieFor(["bots.manage"]), server.cookieFor([])];
  bot = (await send(owner, "POST", "/api/bots", { name: "Support", visibility: "everyone" })).bot;
  await access({ [chats]: "chat", [writer]: "chat", [views]: "view", [manager]: "chat" });
  room = (await send(owner, "POST", "/api/groups", { name: "Hall", memberIds: [bot.id] })).group;
  // Each by someone else: while they are still private, one person's would recall another of theirs.
  const open = async (cookie: string, title: string, text: string) => {
    const { threadId } = (await send(cookie, "POST", `/api/bots/${bot.id}/tasks`, { title })).task as { threadId: string };
    const stream = server.stream(cookie);
    await stream.waitFor((event) => event.event === "hello");
    await say(cookie, threadId, text);
    await told(stream, text);
    stream.close();
    await vi.waitFor(async () => expect(JSON.stringify(await send(cookie, "GET", `/api/threads/${threadId}/messages`))).toContain("hello from fake claude"), { timeout: 60_000, interval: 100 });
    await idle(cookie, threadId);
    return threadId;
  };
  first = await open(chats, `${FIRST} title`, `${FIRST} said`);
  second = await open(owner, `${SECOND} title`, `${SECOND} said`);
  mine = await open(writer, `${MINE} title`, `${MINE} said`);
  again = await open(manager, `${AGAIN} title`, `${AGAIN} said`);
  await access({ [chats]: "chat", [writer]: "chat", [views]: "view" });
  await server.restart((dataDir) => {
    // Two conversations of one line; the second has none and is a subject by itself.
    const lines = openWorkLines(dataDir);
    // Opened by people, they have a line of theirs, which an entry channel's never had.
    for (const threadId of [first, second, again]) lines.forgetThread(threadId);
    line = lines.lineFor({ bot: bot.id, origin: "item", source: "orders", ref: null }).id;
    for (const threadId of [first, again]) lines.openSession(line, threadId);
    lines.close();
    const file = join(dataDir, "bots.json");
    const saved = JSON.parse(readFileSync(file, "utf8")) as { id: string; tasks: { threadId: string; openedBy?: unknown }[] }[] | { bots: { id: string; tasks: { threadId: string; openedBy?: unknown }[] }[] };
    const marked = (Array.isArray(saved) ? saved : saved.bots).find((one) => one.id === bot.id)!.tasks.filter((task) => [first, second, again].includes(task.threadId));
    expect(marked).toHaveLength(3);
    for (const task of marked) task.openedBy = { kind: "channel", botId: bot.id, name: "Support", at: 1 };
    writeFileSync(file, JSON.stringify(saved));
    const notes = join(dataDir, "workspaces", `${bot.id}--subject-${line}`, "memory", "threads");
    mkdirSync(notes, { recursive: true });
    writeFileSync(join(notes, `${line}.md`), `- ${NOTE}\n`);
  });
}, 240_000);
afterAll(async () => { try { await server?.stop(); } finally { await removeTempDir(folder); } });

it("is read by who chats with the bot or edits it, and does not exist for who sees it, manages bots or has no access", async () => {
  for (const cookie of [chats, owner]) expect(await status(cookie, first)).toBe(200);
  for (const [who, cookie] of [["views", views], ["manages bots", manager], ["no access", none]] as const) {
    expect([who, await status(cookie, first)]).toEqual([who, 404]);
    expect([who, JSON.stringify((await server.answer("GET", "/api/bots", cookie)).body).includes(FIRST)]).toEqual([who, false]);
    expect([who, JSON.stringify((await server.answer("GET", `/api/search?q=${FIRST}`, cookie)).body).includes(first)]).toEqual([who, false]);
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text: "hi", threadId: first, sendId: randomUUID() })).status).toBeGreaterThanOrEqual(400);
  }
  expect(JSON.stringify((await server.answer("GET", `/api/search?q=${FIRST}`, chats)).body)).toContain(first);
  expect([await status(writer, mine), await status(chats, mine), await status(owner, mine)], "a private conversation stays its person's").toEqual([200, 404, 404]);
}, 60_000);

/** A turn held open, with everything its engine was given and the tools' routes. */
async function held(cookie: string, threadId: string, text: string) {
  rmSync(gate, { force: true });
  rmSync(server.dumpPath, { force: true });
  await say(cookie, threadId, text);
  let given = "";
  const prompted = () => { try { return JSON.stringify(JSON.parse(given)).includes(text); } catch { return false; } };
  await expect.poll(() => { given = existsSync(server.dumpPath) ? readFileSync(server.dumpPath, "utf8") : ""; return prompted(); }, { timeout: 60_000 }).toBe(true);
  const { mcpServers } = (JSON.parse(given) as { mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } }).mcpConfig;
  const { env } = mcpServers.agents!;
  const client = createHarnessClient(env.DMZ_HARNESS_URL!, env.DMZ_COMMS_TOKEN!);
  const from = { fromBotId: env.DMZ_BOT_ID!, fromThreadId: env.DMZ_THREAD_ID! };
  const read = async (path: string, query: Record<string, string> = {}) => JSON.stringify((await client.apiResponse(`${path}?${new URLSearchParams({ ...from, ...query })}`)).body);
  const save = async (path: string, body: Record<string, unknown>) => {
    const { status, body: said } = await client.apiResponse(path, { method: "POST", body: JSON.stringify({ ...from, ...body }) });
    return [status, status === 200 ? said.scope : String(said.error).startsWith("Not saved. ")];
  };
  return { given, read, save, end: () => writeFileSync(gate, "finish") };
}

it("gives a turn nothing of another conversation: no word, title, id or note, whichever way it asks", async () => {
  const secrets = (text: string, but: string[]) => [FIRST, SECOND, NOTE, MINE, AGAIN, first, second, mine, again, line].filter((one) => !but.includes(one) && text.includes(one));
  for (const [cookie, threadId, own] of [[chats, second, [SECOND, second]], [writer, mine, [MINE, mine]]] as const) {
    const turn = await held(cookie, threadId, `What about it? ${randomUUID()}`);
    try {
      expect(secrets(turn.given, [...own])).toEqual([]);
      const answers = [
        await turn.read("/api/internal/session-search", { since: "3d" }), await turn.read("/api/internal/session-search", { scope: "threads" }),
        await turn.read("/api/internal/threads"),
        ...await Promise.all([FIRST, NOTE, MINE].filter((word) => !(own as readonly string[]).includes(word)).flatMap((q) => ["all", "memory", "conversations", "threads"].map((scope) => turn.read("/api/internal/session-search", { q, scope })))),
        await turn.read("/api/internal/session-search", { scope: "threads", threadId: first }),
      ];
      // An answer may repeat the word asked for; what it must not carry is anything found with it.
      expect(answers.flatMap((text) => secrets(text.replace(/"(?:q|query|threadId|error|message)":"[^"]*"/g, (found) => (found.includes(`"threadId"`) ? found : "")), [...own]))).toEqual([]);
      expect(answers[0], "its own is found").toContain(threadId);
    } finally { turn.end(); }
    await idle(cookie, threadId);
  }
}, 180_000);

it("gives a turn of a line the notes and the conversations of that line, and nothing of another", async () => {
  const turn = await held(owner, again, `What do we know? ${randomUUID()}`);
  try {
    expect(turn.given).toContain(NOTE);
    expect([SECOND, MINE].filter((word) => turn.given.includes(word))).toEqual([]);
    const found = await turn.read("/api/internal/session-search", { q: FIRST, scope: "conversations" });
    expect(found).toContain(first);
    for (const word of [SECOND, MINE]) expect((await turn.read("/api/internal/session-search", { q: word })).match(new RegExp(`${second}|${mine}`))).toBeNull();
    expect(await turn.save("/api/internal/memory", { action: "append", text: "Lanterna went out" })).toEqual([200, "thread"]);
  } finally { turn.end(); }
  await idle(owner, again);
  const notes = join(server.dumpPath, "..", "workspaces", `${bot.id}--subject-${line}`, "memory", "threads");
  expect([readdirSync(notes), readFileSync(join(notes, `${line}.md`), "utf8")]).toEqual([[`${line}.md`], expect.stringContaining("Lanterna went out")]);
  await send(owner, "DELETE", `/api/bots/${bot.id}/tasks/${again}`);
}, 90_000);

it("saves a turn's notes in the subject's own, whoever asks, and nothing in the bot's memory", async () => {
  const folder = join(server.dumpPath, "..", "workspaces"), layer = join(folder, `${bot.id}--subject-${second}`), notes = join(layer, "memory", "threads", `${second}.md`);
  const text = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");
  const common = () => [text(join(folder, bot.id, "MEMORY.md")), text(join(layer, "MEMORY.md")), existsSync(join(layer, "memory", "log"))];
  const turn = await held(owner, second, `Note it. ${randomUUID()}`);
  try {
    const before = common(), memory = "/api/internal/memory";
    expect(turn.given).toContain("saves to this conversation's own notes");
    expect(await turn.save(memory, { action: "append", text: "Papaya is waiting" })).toEqual([200, "thread"]);
    expect(await turn.save(memory, { action: "replace", oldText: "waiting", text: "paid", scope: "thread" })).toEqual([200, "thread"]);
    for (const body of [{ action: "append", text: "Kiwi", scope: "everywhere" }, { action: "prefer", text: "Kiwi" }, { action: "forget", oldText: "Papaya" }, { action: "remove", oldText: "Kiwi" }]) {
      expect(await turn.save(memory, body), JSON.stringify(body)).toEqual([400, true]);
    }
    expect(await turn.save(`${memory}/log`, { text: "Kiwi" })).toEqual([400, true]);
    expect(text(notes)).toContain("Papaya is paid");
    expect(common()).toEqual(before);
  } finally { turn.end(); }
  await idle(owner, second);
}, 90_000);

// After the held turns: its lines start turns of their own.
it("streams to who chats with the bot, and nothing of it to who only sees it", async () => {
  const theirs = server.stream(chats), others = server.stream(views);
  await Promise.all([theirs, others].map((one) => one.waitFor((event) => event.event === "hello")));
  await say(owner, first, "a line for the subject");
  await told(theirs, "a line for the subject");
  // Sent after it: once the viewer reads the room's line, the subject's would have reached them.
  await send(owner, "POST", `/api/groups/${room.id}/messages`, { text: "a line for the hall", threadId: room.threadId, sendId: randomUUID() });
  await told(others, "a line for the hall");
  expect(others.events.filter((event) => JSON.stringify(event.data).includes(first))).toEqual([]);
}, 60_000);

it("closes at once for who drops to seeing the bot", async () => {
  await access({ [chats]: "view", [views]: "view" });
  expect(await status(chats, first)).toBe(404);
  await access({ [chats]: "chat", [views]: "view" });
  expect(await status(chats, first)).toBe(200);
}, 60_000);

it("keeps a line's memory until its last conversation is deleted", async () => {
  const layer = join(server.dumpPath, "..", "workspaces", `${bot.id}--subject-${line}`);
  expect(existsSync(layer)).toBe(true);
  await idle(chats, first);
  await send(owner, "DELETE", `/api/bots/${bot.id}/tasks/${first}`);
  await vi.waitFor(() => expect(existsSync(layer)).toBe(false), { timeout: 20_000, interval: 100 });
}, 60_000);
