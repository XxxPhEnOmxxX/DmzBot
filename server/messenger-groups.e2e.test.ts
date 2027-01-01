// The examples of the spec of 2026-12-27-96 end to end, on one real server with a fake engine, a fake Telegram and a fake
// WhatsApp: two groups, two bots, linked and outside members at once, the server killed at each step, and nothing of who
// or what was there left where it should not be. Here the groups are in "called"; the other modes are not yet on.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import type { FakePerson, FakePhone } from "./messengers/testing/fake-whatsapp.ts";
import { startTelegram, type Death, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import { startWhatsApp, type WhatsAppServer } from "./messengers/testing/whatsapp-qr-server.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { liveFiles } from "./testing/live-files.ts";

type Any = Record<string, any>;
const WAIT = { timeout: 90_000, interval: 150 };
const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`;
const CONDO = { id: -7_005_550_123, type: "group", title: "Zircondo Towers" };
const BOT = { id: 123456789, is_bot: true, first_name: "Bot", username: "caixa_bot" };
const RESIDENT = { id: 7_001_234_567, is_bot: false, first_name: "Moradilda" }, QUIET = { id: 7_003_333_333, is_bot: false, first_name: "Quietovaldo" };
const LINKED = { id: 7_002_222_222, is_bot: false, first_name: "Gerencia" };
const OURS: FakePhone = { phone: "5511900000001", lid: "90000000000001" };
const RUI = { phone: "5511911111102", lid: "91111111111102", name: "Fornecildo" };
const BOSS = { phone: "5511911111103", lid: "91111111111103", name: "Engenhildo" };
const MUTE = { phone: "5511911111104", lid: "91111111111104", name: "Silenciano" };
const FIELD = "120363000000000001@g.us", FIELD_NAME = "Obrazinco crew";
/** What is said there without calling the bot. */
const IDLE = { condo: "zzfofoca-condo-4471", field: "zzfofoca-obra-4472" };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the groups of a condominium and of a building site", () => {
  let folder: string, telegram: TelegramServer, whatsapp: WhatsAppServer, server: IdentityServer, boss: string, number = 10;
  const bots = { condo: "", field: "" }, channels = { condo: "", field: "" };
  const people = new Map<string, FakePerson>();
  const at = (name: string) => join(folder, name), tail = () => server.output().slice(-2_500);
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = (await server.answer(method, path, boss, {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); return await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };
  const now = () => Math.floor(Date.now() / 1000);
  const view = async (channel: string): Promise<Any> => await ok("GET", `/api/messengers/${channel}`);
  const on = async (channel: string) => { await vi.waitFor(async () => { expect(await view(channel), tail()).toMatchObject({ state: "on" }); }, WAIT); };
  const hold = () => { rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true }); }, letGo = () => writeFileSync(at("release"), "");
  const reached = async (words: string) => { await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), tail()).toContain(words); }, WAIT); };

  const condoWrites = (text: string, from: typeof RESIDENT = RESIDENT, call = false) => {
    telegram.fake.tell({ message: { message_id: number += 1, date: now(), chat: CONDO, from, text: call ? `@caixa_bot ${text}` : text, ...(call ? { entities: [{ type: "mention", offset: 0, length: 10 }] } : {}) } });
  };
  const person = (who: typeof RUI) => people.get(who.lid) ?? people.set(who.lid, whatsapp.fake.person(who.phone, who.lid, who.name)).get(who.lid)!;
  const fieldWrites = async (text: string, who: typeof RUI, call = false) => {
    await person(who).writeIn(FIELD, call ? { extendedTextMessage: { text: `@x ${text}`, contextInfo: { mentionedJid: [`${OURS.lid}@lid`] } } } : text);
  };
  const condoSent = () => telegram.fake.calls.filter(({ method, params }) => method === "sendMessage" && Number(params.chat_id) === CONDO.id).map(({ params }) => String(params.text));
  const fieldSent = () => whatsapp.fake.sent.filter(({ to }) => to === FIELD).map(({ text }) => text);
  const answers = (list: () => string[], reply: string) => list().filter((one) => one.includes(reply)).length;
  const gets = async (list: () => string[], reply: string, copies = 1) => { await vi.waitFor(() => { expect(answers(list, reply), `${reply}\n${JSON.stringify(list())}\n${tail()}`).toBeGreaterThanOrEqual(copies); }, WAIT); };

  const activate = async (channel: string, bot: string) => {
    const group = async () => (await view(channel)).groups[0] as Any;
    await vi.waitFor(async () => { expect(await group(), tail()).toMatchObject({ state: "pending" }); }, WAIT);
    const { id, revision } = await group();
    await studio({ op: "activate_messenger_group", group: id, revision, mode: "called", bots: [bot], tools: [] });
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-groups-e2e-"));
    writeFileSync(at("replies.json"), JSON.stringify({
      "pool hours": "The pool opens at nine.", "cement delivery": "Cement noted.", "gate code": "Ask at the front desk.", "crane booking": "Crane noted.",
      "lift repair": "Repair on Monday.", "steel order": "Steel noted.", "bin day": "Bins go out on Friday.", "paint stock": "Paint noted.",
      "laundry rules": "Laundry closes at ten.", "fire drill": "Drill on Friday.", "parking rules": "Park on the left.", "sand load": "Sand noted.",
    }));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    [telegram, whatsapp] = await Promise.all([startTelegram(TOKEN, { groups: true }), startWhatsApp()]);
    server = await startIdentityServer({
      ...telegram.env, ...whatsapp.env, NODE_OPTIONS: `${telegram.env.NODE_OPTIONS} ${whatsapp.env.NODE_OPTIONS}`,
      FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    }, { features: { singleLine: true } });
    boss = server.ownerCookie();
    bots.condo = (await ok("POST", "/api/bots", { name: "caretaker", visibility: "everyone" })).bot.id;
    bots.field = (await ok("POST", "/api/bots", { name: "buyer", visibility: "everyone" })).bot.id;
    for (const [key, kind, name] of [["condo", "telegram", "Front"], ["field", "whatsapp-qr", "Yard"]] as const) {
      await studio({ op: "add_channel", kind, name, place: { at: "company" }, bot: { bot: bots[key] } });
      const made = ((await ok("GET", "/api/messengers")).channels as Any[]).find((one) => one.name === name)!;
      channels[key] = made.id;
      await studio({ op: "change_link", channel: made.id, revision: made.revision, link: made.links[0].id, permissions: ["reply-direct", "groups"] });
    }
    // Who answers for a bot sees that there is a line of the group, which this looks at.
    const me = (await ok("GET", "/api/identity/me")).person.email, key = ((await ok("GET", "/api/team/people")).people as { key: string; email: string }[]).find((one) => one.email === me)!.key;
    for (const bot of [bots.condo, bots.field]) await ok("PUT", `/api/bots/${bot}/operators`, { operators: [`person:${key}`] });
    const linked = server.cookieFor([]), { email } = (await server.answer("GET", "/api/identity/me", linked)).body.person as { email: string };
    await server.restart((dataDir) => server.database((db) => {
      const seal = readSeal(dataDir)!, idOf = (one: string) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(one)!.id);
      for (const [space, id, name] of [["telegram", String(LINKED.id), LINKED.first_name], [`whatsapp-qr/${channels.field}`, BOSS.lid, BOSS.name]] as const) {
        const row = randomUUID();
        db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
          .run(row, space, seal.refOf(space, id), idOf(email), sealSender(seal, "person", row, { id, name }), idOf("owner@example.test"), Date.now());
      }
    }));
    await ok("POST", `/api/messengers/${channels.condo}/connect`, { revision: (await view(channels.condo)).revision, fields: { token: TOKEN } });
    await on(channels.condo);
    await ok("POST", `/api/messengers/${channels.field}/connect`, { revision: (await view(channels.field)).revision, fields: {} });
    let qr = "";
    await vi.waitFor(async () => { const { step } = await ok("GET", `/api/messengers/${channels.field}/pairing`); expect(step?.show, tail()).toBe("qr"); qr = String(step.value); }, WAIT);
    expect(whatsapp.fake.scan(qr, OURS)).toBe(true);
    await on(channels.field);
    await vi.waitFor(() => { expect(whatsapp.fake.connected(), tail()).toBe(true); }, WAIT);

    telegram.fake.tell({ my_chat_member: { chat: CONDO, from: RESIDENT, date: now(), old_chat_member: { user: BOT, status: "left" }, new_chat_member: { user: BOT, status: "member" } } });
    const members = [RUI, BOSS, MUTE].map((one) => `${one.lid}@lid`);
    whatsapp.fake.group(FIELD, members, FIELD_NAME);
    whatsapp.fake.addAccount(FIELD, members[0]!);
    await activate(channels.condo, bots.condo);
    await activate(channels.field, bots.field);
    // Both services date a message by the second, and what is of the second it was let in counts as from before.
    const since = now();
    await vi.waitFor(() => { expect(now()).toBeGreaterThan(since); }, WAIT);
  }, 300_000);
  afterAll(async () => { writeFileSync(at("release"), ""); await server?.stop(); await whatsapp?.close(); await telegram?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("answers a resident about the pool and keeps nothing of the rest of the talk", async () => {
    condoWrites(IDLE.condo, QUIET);
    await fieldWrites(IDLE.field, MUTE);
    condoWrites("what are the pool hours?", RESIDENT, true);
    await gets(condoSent, "The pool opens at nine.");
    expect(condoSent()).toHaveLength(1);
    expect(fieldSent(), "nothing was called there").toEqual([]);
  }, 240_000);

  it("answers two groups at once, each by its bot, linked and outside", async () => {
    condoWrites("the gate code, please", RESIDENT, true);
    condoWrites("when is the lift repair?", LINKED, true);
    await fieldWrites("the cement delivery, is it today?", RUI, true);
    await fieldWrites("is the crane booking done?", BOSS, true);
    for (const reply of ["Ask at the front desk.", "Repair on Monday."]) await gets(condoSent, reply);
    for (const reply of ["Cement noted.", "Crane noted."]) await gets(fieldSent, reply);
    for (const reply of ["Cement noted.", "Crane noted."]) expect(answers(condoSent, reply), reply).toBe(0);
    for (const reply of ["Ask at the front desk.", "Repair on Monday."]) expect(answers(fieldSent, reply), reply).toBe(0);
    const lines = async (bot: string) => ((await ok("GET", `/api/bots/${bot}/lines`)).lines as Any[]).filter(({ origin }) => origin === "group");
    for (const bot of [bots.condo, bots.field]) expect(await lines(bot), bot).toHaveLength(1);
  }, 240_000);

  it.each([
    ["before the service had the answer", "bin day, anyone?", "Bins go out on Friday.", "before" as Death, 1],
    // Telegram does not say whether it got it: it goes again, as in a talk with one person.
    ["with the answer at the door", "the laundry rules?", "Laundry closes at ten.", "after" as Death, 2],
  ])("loses nothing and takes no message for two when it dies %s", async (_, words, reply, death, copies) => {
    const gone = telegram.dies(death, "sendMessage", ({ text }) => String(text).includes(reply));
    condoWrites(words, RESIDENT, true);
    await gone;
    await server.restart();
    await on(channels.condo);
    await gets(condoSent, reply, copies);
    await pause(5_000);
    expect(answers(condoSent, reply), tail()).toBe(copies);
  }, 300_000);

  it.each([
    ["what came and was not kept", "the fire drill date?", "Drill on Friday.", () => telegram.dies("after", "getUpdates", (_, got) => JSON.stringify(got).includes("fire drill"))],
    ["what was kept and not confirmed", "the parking rules?", "Park on the left.", () => telegram.dies("before", "getUpdates", ({ offset }) => offset !== undefined)],
  ])("answers once a call it dies with, being %s", async (_, words, reply, dies) => {
    const gone = dies();
    condoWrites(words, RESIDENT, true);
    await gone;
    await server.restart();
    await on(channels.condo);
    await gets(condoSent, reply);
    await vi.waitFor(() => { expect(telegram.fake.waiting()).toBe(0); }, WAIT);
    await pause(5_000);
    expect(answers(condoSent, reply), tail()).toBe(1);
  }, 300_000);

  // The turn that takes it up again is not told the words again: what counts is that the group hears once, not which words.
  it.each([
    ["Telegram", () => condoWrites("hold-condo: the pool hours again?", RESIDENT, true), "hold-condo", condoSent],
    ["WhatsApp", () => fieldWrites("hold-field: the steel order?", RUI, true), "hold-field", fieldSent],
  ])("answers once a call of %s it was killed while working on", async (_, call, words, list) => {
    const had = list().length;
    hold();
    await call();
    await reached(words);
    await server.restart(undefined, "SIGKILL");
    letGo();
    await on(channels.condo);
    await on(channels.field);
    await vi.waitFor(() => { expect(list().length, tail()).toBeGreaterThan(had); }, WAIT);
    await pause(8_000);
    expect(list().slice(had), tail()).toHaveLength(1);
  }, 300_000);

  it("answers once what was called while the server was down", async () => {
    await server.restart(async () => {
      condoWrites("the paint stock?", RESIDENT, true);
      await fieldWrites("the sand load?", RUI, true);
    });
    await gets(condoSent, "Paint noted.");
    await gets(fieldSent, "Sand noted.");
    await pause(5_000);
    expect([answers(condoSent, "Paint noted."), answers(fieldSent, "Sand noted.")], tail()).toEqual([1, 1]);
  }, 300_000);

  it("leaves no phone, id or unheeded word anywhere, and no name or text in the log or the audit", async () => {
    const backup = await server.answer("POST", "/api/teams/export", boss, {}, { format: "backup" }), audit = await server.answer("GET", "/api/identity/audit?limit=100", boss);
    expect([backup.status, audit.status], JSON.stringify(backup.body)).toEqual([200, 200]);
    const data = dirname(server.dumpPath);
    const told = new Map<string, Buffer>([["the log", Buffer.from(server.output())], ["the audit", Buffer.from(JSON.stringify(audit.body))]]);
    const all = new Map<string, Buffer>([...told, ["the backup", Buffer.from(JSON.stringify(backup.body))], ...liveFiles(data)]);
    const holding = (places: Map<string, Buffer>, mark: string) => [...places].filter(([, bytes]) => bytes.includes(mark)).map(([name]) => name);
    expect([...all.keys()].filter((name) => name.endsWith(".db")).length).toBeGreaterThan(1);
    expect(holding(all, "pool hours"), "it looks where things are").not.toEqual([]);
    const ids = [String(-CONDO.id), ...[RESIDENT, QUIET, LINKED].map(({ id }) => String(id)), FIELD.split("@")[0]!, OURS.phone, OURS.lid, ...[RUI, BOSS, MUTE].flatMap(({ phone, lid }) => [phone, lid])];
    for (const mark of [...ids, IDLE.condo, IDLE.field, QUIET.first_name, MUTE.name]) expect(holding(all, mark), mark).toEqual([]);
    for (const mark of [CONDO.title, FIELD_NAME, RESIDENT.first_name, LINKED.first_name, RUI.name, BOSS.name, "pool hours", "cement delivery", "The pool opens at nine.", "Cement noted."]) {
      expect(holding(told, mark), mark).toEqual([]);
    }
    const db = new DatabaseSync(join(data, "messengers.db"), { readOnly: true });
    try {
      expect(db.prepare("SELECT count(*) AS n FROM conversations WHERE kind = 'group'").get()!.n).toBe(2);
    } finally { db.close(); }
    telegram.fake.check();
  }, 120_000);
});
