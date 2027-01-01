// A message that comes while the bot answers another (2027-01-01-17), on a real server with a fake engine and a fake
// Telegram: the engine ends its first answer and only then reads the second message, all in one turn. Each is answered.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { openMessengers } from "./messengers/db.ts";
import { createVault } from "./messengers/secrets.ts";
import { startTelegram, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const WAIT = { timeout: 60_000, interval: 150 };
const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`, INVITED = "invitationForLia_22ch_";
const LIA = { id: 7_001_234_567, is_bot: false, first_name: "Lia", language_code: "en" };

let folder: string, telegram: TelegramServer, server: IdentityServer, lia: string, bot: { id: string; threadId: string }, numbers = 1_000;
const at = (name: string) => join(folder, name);
const tail = () => server.output().slice(-2_000);
const writes = (text: string) => telegram.fake.tell({ message: { message_id: numbers += 1, date: Math.floor(Date.now() / 1000), chat: { id: LIA.id, type: "private" }, from: LIA, text } });
const texts = () => telegram.fake.calls.filter(({ method, params }) => method === "sendMessage" && Number(params.chat_id) === LIA.id).map(({ params }) => String(params.text));
const lines = async () => (await server.answer("GET", `/api/threads/${bot.threadId}/messages?limit=100`, lia)).body.messages as Any[];

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-answer-ended-"));
  telegram = await startTelegram(TOKEN);
  server = await startIdentityServer({
    ...telegram.env, FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_QUEUED_TURN_COUNT: "zero",
    FAKE_CLAUDE_SLOW_FINISH_GATE: at("first"), FAKE_CLAUDE_LATE_STEER_GATE: at("second"), FAKE_CLAUDE_STEER_RECEIVED: at("received"),
  }, { features: { singleLine: true } });
  server.ownerCookie();
  lia = server.cookieFor(["bots.create", "bots.manage"]);
  bot = ((await server.answer("GET", "/api/bots", lia)).body.bots as Array<typeof bot & { defaultBot?: object }>).find((one) => one.defaultBot)!;
  await server.restart((dataDir) => server.database((db) => {
    const idOf = (email: string) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(email)!.id), by = idOf("owner@example.test");
    const messengers = createMessengers(db, createOrg(db).read), store = openMessengers(dataDir);
    messengers.judgeWith({ bot: () => null, ownBotOf: () => bot.id, gaps: () => ({}) });
    const { id } = messengers.add(by, { kind: "telegram", name: "Front", place: { at: "company" }, default: { own: true } });
    messengers.changeLink(by, id, messengers.channel(id)!.revision, messengers.linksOf(id)[0]!.id, { permissions: ["reply-direct"] });
    messengers.change(by, id, messengers.channel(id)!.revision, { on: true });
    createVault(store).secretsOf(id).write("token", Buffer.from(TOKEN));
    db.prepare("INSERT INTO messenger_codes (id, kind, person_id, channel, code_ref, created_by, created_at, expires_at) VALUES (?, 'invite', ?, ?, ?, ?, ?, ?)")
      .run(randomUUID(), idOf("person1@example.test"), id, store.refOf(`code/${id}`, INVITED), by, Date.now(), Date.now() + 3_600_000);
    store.close();
  }));
  writes(`/start ${INVITED}`);
  const codes = await vi.waitFor(async () => {
    const found = ((await server.answer("GET", "/api/me/messengers", lia)).body.codes as Any[]).filter(({ from }) => from);
    expect(found, tail()).toHaveLength(1);
    return found;
  }, WAIT);
  expect((await server.answer("POST", `/api/me/messengers/codes/${codes[0]!.id}/confirm`, lia, {}, {})).status).toBe(200);
}, 240_000);
afterAll(async () => { await server?.stop(); await telegram?.close(); rmSync(folder, { recursive: true, force: true }); });

it("sends the first answer as soon as it ends, and the second after it", async () => {
  const before = texts().length, said = () => texts().slice(before);
  writes("a long story please");
  await vi.waitFor(async () => { expect((await lines()).some(({ kind }) => kind === "activity"), tail()).toBe(true); }, WAIT);
  writes("and the time");
  await vi.waitFor(() => { expect(existsSync(at("received")), tail()).toBe(true); }, WAIT);
  writeFileSync(at("first"), "finish");
  await vi.waitFor(() => { expect(said(), tail()).toHaveLength(1); }, WAIT);
  expect(said()[0]).toContain("a long story please");
  writeFileSync(at("second"), "finish");
  await vi.waitFor(() => { expect(said(), tail()).toHaveLength(2); }, WAIT);
  expect(said()[1]).toContain("and the time");
  const answers = (await lines()).filter(({ role, kind, turnId }) => role === "bot" && kind === "text" && turnId);
  expect(new Set(answers.map(({ turnId }) => turnId)).size).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  expect(said()).toHaveLength(2);
}, 200_000);
