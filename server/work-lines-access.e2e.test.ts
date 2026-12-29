// Reading across the lines of work of a bot (ADR 0034), on the real server: who may, by which way, and what it leaves on record.
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import type { LineDetail, LinesPage } from "../shared/work-lines.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { openWorkLines } from "./work-lines/lines.ts";

let server: IdentityServer, owner: string, admin: string, chats: string, op: string, bot: string, opKey: string, chatsKey: string;
const threads: Record<"private" | "item" | "contact" | "group", string> = { private: "", item: "", contact: "", group: "" };
const WORDS = { private: "Girassol", item: "Sardinha", contact: "Lanterna", group: "Marmelo" };

const send = async (cookie: string, method: string, path: string, body?: unknown) => {
  const { status, body: said } = await server.answer(method, path, cookie, {}, body);
  expect(status, `${method} ${path}: ${JSON.stringify(said)}`).toBeLessThan(300);
  return said as Record<string, any>;
};
const get = async (cookie: string, path = "") => { const { status, body } = await server.answer("GET", `/api/bots/${bot}/lines${path}`, cookie); return { status, body: body as unknown as LinesPage & LineDetail }; };
const linesOf = async (cookie: string) => (await get(cookie)).body.lines;
const operators = (keys: string[]) => send(owner, "PUT", `/api/bots/${bot}/operators`, { operators: keys });
const reads = () => server.database((db) => db.prepare("SELECT actor, target, details FROM audit WHERE event = 'agents.line-read' ORDER BY seq").all()) as { actor: string; target: string | null; details: string }[];

beforeAll(async () => {
  server = await startIdentityServer({}, { features: { singleLine: true } });
  owner = server.ownerCookie();
  [admin, chats, op] = [server.cookieFor(["bots.manage"]), server.cookieFor([]), server.cookieFor([])];
  bot = (await send(owner, "POST", "/api/bots", { name: "Orders", visibility: "everyone" })).bot.id;
  const listed = (await send(owner, "GET", "/api/team/people")).people as { key: string; email: string }[];
  const keyOf = async (cookie: string) => { const { email } = (await send(cookie, "GET", "/api/identity/me")).person; return listed.find((one) => one.email === email)!.key; };
  [opKey, chatsKey] = [await keyOf(op), await keyOf(chats)];
  await send(owner, "PUT", `/api/bots/${bot}/access`, { everyone: "none", people: { [chatsKey]: "chat" } });
  for (const name of ["private", "item", "contact", "group"] as const) {
    const { threadId } = (await send(chats, "POST", `/api/bots/${bot}/tasks`, { title: `${name} talk` })).task;
    threads[name] = threadId;
    await send(chats, "POST", `/api/bots/${bot}/messages`, { text: `${WORDS[name]} said`, threadId, sendId: randomUUID() });
    await vi.waitFor(async () => { expect(JSON.stringify(await send(chats, "GET", `/api/threads/${threadId}/messages`))).toContain("hello from fake claude"); }, { timeout: 60_000, interval: 100 });
    await vi.waitFor(async () => { expect((await send(chats, "GET", "/api/bots")).bots.find((one: any) => one.id === bot).tasks.find((task: any) => task.threadId === threadId).busy ?? false).toBe(false); }, { timeout: 60_000, interval: 100 });
  }
  await server.restart((dataDir) => {
    const lines = openWorkLines(dataDir);
    for (const origin of ["item", "contact", "group"] as const) { lines.forgetThread(threads[origin]); lines.startSession({ bot, origin, source: "ch", ref: null, label: `A ${origin}` }, threads[origin]); }
    lines.close();
    const file = join(dataDir, "bots.json"), saved = JSON.parse(readFileSync(file, "utf8"));
    const own = (Array.isArray(saved) ? saved : saved.bots).find((one: any) => one.id === bot);
    for (const task of own.tasks) if ([threads.item, threads.contact, threads.group].includes(task.threadId)) task.openedBy = { kind: "channel", botId: bot, name: "Orders", at: 1 };
    writeFileSync(file, JSON.stringify(saved));
  });
}, 300_000);
afterAll(async () => { await server?.stop(); });

it("gives nobody a contact's or a group's conversation by any other way, however much of the bot they have", async () => {
  for (const cookie of [chats, owner, admin]) for (const name of ["contact", "group"] as const) {
    expect((await server.answer("GET", `/api/threads/${threads[name]}/messages`, cookie)).status).toBe(404);
    expect((await server.answer("GET", `/api/bots/${bot}/memory/thread/${threads[name]}`, cookie)).status).toBe(404);
    expect(JSON.stringify((await server.answer("GET", `/api/search?q=${WORDS[name]}`, cookie)).body)).not.toContain(threads[name]);
    expect(JSON.stringify((await server.answer("GET", "/api/bots", cookie)).body)).not.toContain(threads[name]);
  }
  // Who edits the bot and does not operate it sees no more of other people than who chats with it.
  for (const cookie of [chats, owner]) expect((await linesOf(cookie)).map(({ origin, mine }) => [origin, mine]).sort()).toEqual([["item", false], ["person", true]]);
  const item = (await linesOf(chats)).find(({ origin }) => origin === "item")!;
  expect(JSON.stringify((await get(chats, `/${item.id}`)).body)).toContain(WORDS.item);
  expect(reads()).toEqual([]);
}, 60_000);

it("shows an operator every line, with each read on record, and stops at the next call once the grant is gone", async () => {
  expect((await get(op)).status).toBe(404);
  await operators([`person:${opKey}`]);
  const lines = await linesOf(op);
  expect(lines.map(({ origin }) => origin).sort()).toEqual(["contact", "group", "item", "person", "person"]);
  expect(reads(), "a list says nothing of what is in them").toEqual([]);
  expect(lines.filter(({ mine }) => mine), "none of these people is them").toEqual([]);
  const read = new Map<string, string>();
  for (const { id } of lines) { const { status, body } = await get(op, `/${id}`); expect(status).toBe(200); read.set(id, JSON.stringify(body.messages)); }
  for (const word of Object.values(WORDS)) expect([word, [...read.values()].filter((text) => text.includes(word)).length], "in its own line alone").toEqual([word, 1]);
  const ofChats = [...read].find(([, text]) => text.includes(WORDS.private))![0], whose = (await send(chats, "GET", "/api/identity/me")).person.id;
  expect(reads()).toHaveLength(5);
  expect(reads().find(({ details }) => JSON.parse(details).line === ofChats)!.target).toBe(whose);

  for (const [name, thread] of Object.entries(threads)) expect([name, (await server.answer("GET", `/api/threads/${thread}/messages`, op)).status], "no other way opens").toEqual([name, 404]);
  expect(JSON.stringify((await server.answer("GET", `/api/search?q=${WORDS.contact}`, op)).body)).not.toContain(threads.contact);
  expect(JSON.stringify((await server.answer("GET", "/api/bots", op)).body)).not.toContain(bot);

  await operators([]);
  expect([(await get(op)).status, (await get(op, `/${lines[0]!.id}`)).status]).toEqual([404, 404]);
}, 60_000);

it("does not read what it cannot record, nor opens to who only manages bots", async () => {
  await operators([`person:${opKey}`]);
  const contact = (await linesOf(op)).find(({ origin }) => origin === "contact")!, person = (await linesOf(op)).find(({ origin }) => origin === "person")!;
  for (const id of [contact.id, person.id]) expect((await get(admin, `/${id}`)).status).toBe(404);
  expect(await linesOf(admin)).toEqual([]);
  server.database((db) => db.exec("CREATE TRIGGER no_audit BEFORE INSERT ON audit WHEN NEW.event = 'agents.line-read' BEGIN SELECT RAISE(ABORT, 'no record'); END"));
  try { expect((await get(op, `/${contact.id}`)).status).toBe(404); } finally { server.database((db) => db.exec("DROP TRIGGER no_audit")); }
  expect((await get(op, `/${contact.id}`)).status).toBe(200);
}, 60_000);

it("lets each person read, and only read, what their own bot talks in groups and with people from outside", async () => {
  const shared = bot, own = (await send(chats, "GET", "/api/bots")).bots.find((one: any) => one.defaultBot?.person).id as string, talks: Record<string, string> = {};
  for (const name of ["group", "contact", "event"]) {
    const { threadId } = (await send(chats, "POST", `/api/bots/${own}/tasks`, { title: `${name} talk` })).task;
    talks[name] = threadId;
    await send(chats, "POST", `/api/bots/${own}/messages`, { text: `Tangerina of ${name}`, threadId, sendId: randomUUID() });
    await vi.waitFor(async () => { expect(JSON.stringify(await send(chats, "GET", `/api/threads/${threadId}/messages`))).toContain("hello from fake claude"); }, { timeout: 60_000, interval: 100 });
  }
  await server.restart((dataDir) => {
    const lines = openWorkLines(dataDir);
    for (const [name, origin, source] of [["group", "group", "messenger:ch"], ["contact", "contact", "ch"], ["event", "group", "ch"]] as const) { lines.forgetThread(talks[name]!); lines.startSession({ bot: own, origin, source, ref: null, label: null }, talks[name]!); }
    lines.close();
    const file = join(dataDir, "bots.json"), saved = JSON.parse(readFileSync(file, "utf8"));
    for (const task of (Array.isArray(saved) ? saved : saved.bots).find((one: any) => one.id === own).tasks) if (Object.values(talks).includes(task.threadId)) task.openedBy = { kind: "contact", botId: own, name: "DmzBot", at: 1 };
    writeFileSync(file, JSON.stringify(saved));
  });
  bot = own;
  try {
    const before = reads().length, theirs = (await linesOf(chats)).filter(({ origin }) => origin !== "person");
    expect(theirs.map(({ origin, mine }) => [origin, mine]).sort(), "not what another system sends it as a group").toEqual([["contact", false], ["group", false]]);
    for (const { id, origin } of theirs) {
      expect(JSON.stringify((await get(chats, `/${id}`)).body.messages)).toContain(`Tangerina of ${origin}`);
      for (const cookie of [admin, owner, op]) expect([origin, (await get(cookie, `/${id}`)).status], "who manages bots and channels, the owner of the server, or who operates another").toEqual([origin, 404]);
      for (const action of ["take", "pause", "guide"]) expect([action, (await server.answer("POST", `/api/bots/${own}/lines/${id}/actions`, chats, {}, { action, ...(action === "guide" ? { text: "x" } : {}) })).status]).toEqual([action, 404]);
      expect((await server.answer("POST", `/api/bots/${own}/lines/${id}/reply`, chats, {}, { text: "Hi.", sendId: `operator-${randomUUID()}` })).status).toBe(404);
    }
    expect(reads().slice(before).map(({ details }) => JSON.parse(details).origin).sort()).toEqual(["contact", "group"]);
  } finally { bot = shared; }
}, 240_000);
