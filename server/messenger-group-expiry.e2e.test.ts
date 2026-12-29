// The term of what is kept of a group, on a real server with a fake engine and a fake Telegram (spec 2026-12-27-96,
// section 3): a server that was off past the term cuts as it starts, and no byte of what someone from outside wrote, or of
// what the bot answered them, is left in its data.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { startTelegram, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const WAIT = { timeout: 90_000, interval: 150 };
const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`, DAYS_40 = 40 * 24 * 60 * 60_000;
const GROUP = { id: -7_005_550_123, type: "group", title: "Harbour crew" };
const EVE = { id: 7_001_234_567, is_bot: false, first_name: "Eve" }, ANA = { id: 7_002_222_222, is_bot: false, first_name: "Ana" };
const BOT = { id: 123456789, is_bot: true, first_name: "Bot", username: "caixa_bot" };
const OUTSIDE = "zzfora7731", QUOTED = "zzcitado5520", ANSWER = "zzresposta9914", LINKED = "zzmembro3307", LINKED_ANSWER = "zzretorno6642";

describe("what a group keeps, past its term", () => {
  let folder: string, telegram: TelegramServer, server: IdentityServer, owner: string, data = "", number = 10;
  const at = (name: string) => join(folder, name), tail = () => server.output().slice(-2_500);
  const ok = async (method: string, path: string, body?: unknown, who = owner) => {
    const answer = (await server.answer(method, path, who, {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };
  const now = () => Math.floor(Date.now() / 1000);
  const says = (from: typeof EVE, text: string, more: object = {}) => telegram.fake.tell({ message: { message_id: number += 1, date: now(), chat: GROUP, from, text: `@caixa_bot ${text}`, entities: [{ type: "mention", offset: 0, length: 10 }], ...more } });
  const inGroup = () => telegram.fake.calls.filter(({ method, params }) => method === "sendMessage" && Number(params.chat_id) === GROUP.id).map(({ params }) => String(params.text));
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : entry.isFile() ? [join(dir, entry.name)] : []));
  /** Every file of the server's data that holds the word; what the fake engine was told is the test's own. */
  const holding = (word: string) => files(data).filter((file) => !file.endsWith("fake-claude-dump.json") && readFileSync(file).includes(word)).map((file) => file.slice(data.length + 1));

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-group-term-"));
    writeFileSync(at("replies.json"), JSON.stringify({ [OUTSIDE]: ANSWER, [LINKED]: LINKED_ANSWER }));
    telegram = await startTelegram(TOKEN, { groups: true });
    server = await startIdentityServer({ ...telegram.env, FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json") }, { features: { singleLine: true } });
    owner = server.ownerCookie();
    const ana = server.cookieFor([]);
    const bot = (await ok("POST", "/api/bots", { name: "sales", visibility: "everyone" })).bot.id;
    await studio({ op: "add_channel", kind: "telegram", name: "Front", place: { at: "company" }, bot: { bot } });
    const made = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!;
    await studio({ op: "change_link", channel: made.id, revision: made.revision, link: made.links[0].id, permissions: ["reply-direct", "groups"] });
    const { email } = (await ok("GET", "/api/identity/me", undefined, ana)).person;
    await server.restart((dataDir) => server.database((db) => {
      const row = randomUUID(), seal = readSeal(dataDir)!, idOf = (one: string) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(one)!.id);
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
        .run(row, "telegram", seal.refOf("telegram", String(ANA.id)), idOf(email), sealSender(seal, "person", row, { id: String(ANA.id), name: "Ana" }), idOf("owner@example.test"), Date.now());
    }));
    const channel = `/api/messengers/${made.id}`;
    await ok("POST", `${channel}/connect`, { revision: (await ok("GET", channel)).revision, fields: { token: TOKEN } });
    await vi.waitFor(async () => { expect(await ok("GET", channel)).toMatchObject({ state: "on" }); }, WAIT);
    telegram.fake.tell({ my_chat_member: { chat: GROUP, from: EVE, date: now(), old_chat_member: { user: BOT, status: "left" }, new_chat_member: { user: BOT, status: "member" } } });
    const group = async () => ((await ok("GET", channel)) as Any).groups[0] as Any;
    await vi.waitFor(async () => { expect(await group(), tail()).toMatchObject({ state: "pending" }); }, WAIT);
    const { id, revision } = await group();
    await studio({ op: "activate_messenger_group", group: id, revision, mode: "called", bots: [bot], tools: [] });
    const since = now();
    await vi.waitFor(() => { expect(now()).toBeGreaterThan(since); }, WAIT);
    says(EVE, `${OUTSIDE} what are the hours?`, { reply_to_message: { message_id: 5, date: now(), chat: GROUP, from: EVE, text: `${QUOTED} the pier closes early` } });
    await vi.waitFor(() => { expect(inGroup(), tail()).toHaveLength(1); }, WAIT);
    says(ANA, `${LINKED} and on Sunday?`);
    await vi.waitFor(() => { expect(inGroup(), tail()).toHaveLength(2); }, WAIT);
    await server.restart((dataDir) => { data = dataDir; });
  }, 300_000);
  afterAll(async () => { await server?.stop(); await telegram?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("is still all there a day before", async () => {
    await server.restart(() => age(29 * 24 * 60 * 60_000));
    for (const word of [OUTSIDE, QUOTED, ANSWER, LINKED, LINKED_ANSWER]) expect(holding(word), word).not.toEqual([]);
  }, 240_000);

  it("leaves in no byte what someone from outside wrote or was told, and keeps what a linked person said", async () => {
    await server.restart(() => age(2 * 24 * 60 * 60_000));
    await vi.waitFor(() => {
      for (const word of [OUTSIDE, QUOTED, ANSWER]) expect(holding(word), `${word}\n${tail()}`).toEqual([]);
    }, WAIT);
    expect(holding(LINKED)).not.toEqual([]);
    expect(holding(LINKED_ANSWER)).not.toEqual([]);
  }, 240_000);

  /** With the server off: everything it keeps of the group gets this much older. */
  function age(by: number): void {
    expect(by).toBeLessThan(DAYS_40);
    for (const [file, statements] of [
      ["messages.db", ["UPDATE messages SET at = at - ?1, json = json_set(json, '$.at', json_extract(json, '$.at') - ?1)"]],
      ["work-lines.db", ["UPDATE sessions SET opened_at = opened_at - ?1"]],
    ] as const) {
      const db = new DatabaseSync(join(data, file));
      for (const statement of statements) db.prepare(statement).run(by);
      db.close();
    }
  }
});
