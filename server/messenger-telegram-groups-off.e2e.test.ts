// A connection that takes part in no group (2026-12-29-34; Telegram with its groups off): with the bot added to one
// and written to there, on a real server, nothing of it is kept, nobody is asked to let it in and no bot answers.
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { startTelegram, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const WAIT = { timeout: 60_000, interval: 150 };
const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`;
const GROUP = { id: -7_005_550_123, type: "group", title: "Harbour crew" }, MEMBER = { id: 7_001_234_567, is_bot: false, first_name: "Oriel", last_name: "Vance" };
let telegram: TelegramServer, server: IdentityServer, boss: string;

const ok = async (method: string, path: string, body?: unknown) => {
  const answer = (await server.answer(method, path, boss, {}, body)) as { status: number; body: any };
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };

beforeAll(async () => {
  telegram = await startTelegram(TOKEN);
  server = await startIdentityServer(telegram.env);
  boss = server.ownerCookie();
}, 240_000);
afterAll(async () => { await server?.stop(); await telegram?.close(); });

it("keeps nothing of a group and says nothing there", async () => {
  await studio({ op: "add_channel", kind: "telegram", name: "Front", place: { at: "company" }, bot: { own: true } });
  const { id, revision } = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!;
  const view = await ok("GET", `/api/messengers/${id}`) as Any;
  expect(view.gaps).toMatchObject({ groups: "no-groups" });
  await ok("POST", `/api/messengers/${id}/connect`, { revision, fields: { token: TOKEN } });
  await vi.waitFor(async () => { expect(await ok("GET", `/api/messengers/${id}`)).toMatchObject({ state: "on" }); }, WAIT);

  const now = () => Math.floor(Date.now() / 1000), bot = { id: 123456789, is_bot: true, first_name: "Bot", username: "caixa_bot" };
  telegram.fake.tell({ my_chat_member: { chat: GROUP, from: MEMBER, date: now(), old_chat_member: { user: bot, status: "left" }, new_chat_member: { user: bot, status: "member" } } });
  telegram.fake.tell({ message: { message_id: 11, date: now(), chat: GROUP, from: MEMBER, text: "@caixa_bot hello", entities: [{ type: "mention", offset: 0, length: 10 }] } });
  // Whoever writes directly and is linked to nobody is told so: by then what came before was dealt with.
  telegram.fake.tell({ message: { message_id: 12, date: now(), chat: { id: 42, type: "private" }, from: { id: 42, is_bot: false, first_name: "Else" }, text: "is anyone there" } });
  const sent = () => telegram.fake.calls.filter(({ method }) => method.startsWith("send")).map(({ params }) => params.chat_id);
  await vi.waitFor(() => { expect(sent()).toContain(42); }, WAIT);
  await vi.waitFor(() => { expect(telegram.fake.waiting()).toBe(0); }, WAIT);
  await new Promise((resolve) => setTimeout(resolve, 2_000));

  expect(sent()).toEqual([42]);
  expect(existsSync(server.dumpPath), "no engine was called").toBe(false);
  const data = dirname(server.dumpPath), db = new DatabaseSync(join(data, "messengers.db"), { readOnly: true });
  try {
    expect(db.prepare("SELECT kind, count(*) AS n FROM conversations GROUP BY kind").all().map((row) => ({ ...row }))).toEqual([{ kind: "direct", n: 1 }]);
    for (const table of ["group_ids", "group_members"]) expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n, table).toBe(0);
  } finally { db.close(); }
});
