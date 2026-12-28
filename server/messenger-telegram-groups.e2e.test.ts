// On a real server, with the connection to Telegram taking part in groups and the permission given, a group that nobody
// decided on opens no turn and leaves no word of what is written there (spec 2026-12-27-96, section 3). As it ships, the
// connection takes part in none: only a test turns that on, until the rule of what a group's turn may reach is in.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { startTelegram, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import { serverLine } from "./server-lines.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const WAIT = { timeout: 60_000, interval: 150 };
const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`;
const GROUP = { id: -7_005_550_123, type: "group", title: "Harbour crew" }, MEMBER = { id: 7_001_234_567, is_bot: false, first_name: "Oriel", last_name: "Vance" };
const WORD = "zinc-plated-secret", PLANTED = [WORD, String(GROUP.id), String(MEMBER.id), GROUP.title, MEMBER.last_name];
let telegram: TelegramServer, server: IdentityServer, boss: string;

const ok = async (method: string, path: string, body?: unknown) => {
  const answer = (await server.answer(method, path, boss, {}, body)) as { status: number; body: any };
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };

beforeAll(async () => {
  telegram = await startTelegram(TOKEN, { groups: true });
  server = await startIdentityServer(telegram.env);
  boss = server.ownerCookie();
}, 240_000);
afterAll(async () => { await server?.stop(); await telegram?.close(); });

it("opens no turn and keeps nothing of a group nobody decided on, and goes on with who writes directly", async () => {
  await studio({ op: "add_channel", kind: "telegram", name: "Front", place: { at: "company" }, bot: { own: true } });
  const { id, revision, links } = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!;
  await studio({ op: "change_link", channel: id, revision, link: links[0].id, permissions: ["reply-direct", "media", "groups"] });
  const view = await ok("GET", `/api/messengers/${id}`) as Any;
  expect(view).toMatchObject({ gaps: {}, links: [{ permissions: expect.arrayContaining(["groups"]) }] });
  await ok("POST", `/api/messengers/${id}/connect`, { revision: view.revision, fields: { token: TOKEN } });
  await vi.waitFor(async () => { expect(await ok("GET", `/api/messengers/${id}`)).toMatchObject({ state: "on" }); }, WAIT);

  let number = 10;
  const now = () => Math.floor(Date.now() / 1000), member = (status: string) => ({ user: { id: 123456789, is_bot: true, first_name: "Bot", username: "caixa_bot" }, status });
  const writes = (more: object, chat: object = GROUP, from = MEMBER) => { telegram.fake.tell({ message: { message_id: number += 1, date: now(), chat, from, ...more } }); };
  const bot = { id: 123456789, is_bot: true, first_name: "Bot", username: "caixa_bot" };
  telegram.fake.keep("photo-1", Buffer.from(WORD));
  telegram.fake.tell({ my_chat_member: { chat: GROUP, from: MEMBER, date: now(), old_chat_member: member("left"), new_chat_member: member("member") } });
  writes({ text: WORD });
  writes({ text: `@caixa_bot ${WORD}`, entities: [{ type: "mention", offset: 0, length: 10 }] });
  writes({ text: `/ask@caixa_bot ${WORD}`, entities: [{ type: "bot_command", offset: 0, length: 14 }] });
  writes({ text: WORD, reply_to_message: { message_id: 5, date: now(), chat: GROUP, from: bot, text: `earlier ${WORD}` } });
  writes({ caption: WORD, photo: [{ file_id: "photo-1", file_size: WORD.length, width: 1, height: 1 }] });
  telegram.fake.tell({ edited_message: { message_id: number, date: now(), edit_date: now(), chat: GROUP, from: MEMBER, text: `${WORD} again` } });
  telegram.fake.tell({ callback_query: { id: "tap-1", from: MEMBER, data: "0", message: { message_id: 5, date: now(), chat: GROUP, from: bot, text: "?", reply_markup: { inline_keyboard: [[{ text: WORD, callback_data: "0" }]] } } } });
  // Whoever is linked to nobody is told so: by then everything before it was dealt with.
  const other = { id: 42, is_bot: false, first_name: "Someone", last_name: "Else" };
  writes({ text: "is anyone there" }, { id: other.id, type: "private" }, other);
  const sent = () => telegram.fake.calls.filter(({ method }) => method.startsWith("send")).map(({ method, params }) => [method, params.chat_id, params.text]);
  await vi.waitFor(() => { expect(sent(), server.output().slice(-2_000)).toEqual([["sendMessage", other.id, serverLine("en", "server.messengers.nobodyAnswers")]]); }, WAIT);
  await vi.waitFor(() => { expect(telegram.fake.waiting()).toBe(0); }, WAIT);
  await new Promise((resolve) => setTimeout(resolve, 2_000));

  expect(sent()).toHaveLength(1);
  expect(server.output(), "no turn").not.toContain("[dmz-turn]");
  expect(existsSync(server.dumpPath), "no engine was called").toBe(false);
  expect(telegram.fake.handedOver("photo-1")).toBe(0);
  const data = dirname(server.dumpPath), files = readdirSync(data, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name)).filter((file) => statSync(file).size > 0);
  expect(files.some((file) => file.endsWith("messengers.db"))).toBe(true);
  // What is kept is sealed, and would not be found by its words: nothing of the group waits there, not even that.
  const db = new DatabaseSync(join(data, "messengers.db"), { readOnly: true });
  try {
    expect(db.prepare("SELECT kind, count(*) AS n FROM conversations GROUP BY kind ORDER BY kind").all().map((row) => ({ ...row }))).toEqual([{ kind: "direct", n: 1 }, { kind: "group", n: 1 }]);
    for (const table of ["inbox", "outbox"]) expect(db.prepare(`SELECT count(*) AS n FROM ${table} t JOIN conversations v ON v.id = t.conversation WHERE v.kind = 'group'`).get()!.n, table).toBe(0);
  } finally { db.close(); }
  for (const planted of PLANTED) {
    expect(files.filter((file) => readFileSync(file).includes(planted)), planted).toEqual([]);
    expect(server.output().includes(planted), planted).toBe(false);
  }
  telegram.fake.check();
}, 180_000);
