// Telegram as a channel of a real server, with a fake engine and a fake Telegram that only the server under test reaches
// (messengers/testing/telegram-server.ts). The server under test has the registry's own connection, over a `fetch` that goes to the fake.
// What is done on the web, from connecting to passing to another bot, is in messenger-telegram-routes.e2e.test.ts.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { connect } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { openMessengers } from "./messengers/db.ts";
import { createVault } from "./messengers/secrets.ts";
import type { FakeCall } from "./messengers/testing/fake-telegram.ts";
import { startTelegram, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import { serverLine } from "./server-lines.ts";
import { oggBytes } from "./testing/audio-fixtures.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { liveFiles } from "./testing/live-files.ts";

type Any = Record<string, any>;
type Bot = { id: string; threadId: string };
type Dump = { prompt: unknown; askSocket: string };
const WAIT = { timeout: 60_000, interval: 150 };
const SECRET = ["AAE", "x7".repeat(16)].join(""), TOKEN = `123456789:${SECRET}`;
const INVITED = "invitationForLia_22ch_", ANOTHER = "invitationForOther22ch";
const LIA = { id: 7_001_234_567, is_bot: false, first_name: "Lia", last_name: "Zanottiverne", username: "lia_zv_91", language_code: "pt-br" };
const OTHER = { id: 7_007_654_321, is_bot: false, first_name: "Otto", language_code: "pt-br" };
const MAY = { id: 7_009_876_543, is_bot: false, first_name: "Mayrabelle", language_code: "en" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

describe("Telegram", () => {
  let folder: string, telegram: TelegramServer, transcriber: Server, server: IdentityServer, boss: string, lia: string, bot: Bot;
  let numbers = 1_000;
  const at = (name: string) => join(folder, name);
  const text = () => server.output().slice(-2_000);
  const writes = (more: object, from: Pick<typeof LIA, "id" | "is_bot" | "first_name"> = LIA) => {
    const message = { message_id: numbers += 1, date: Math.floor(Date.now() / 1000), chat: { id: from.id, type: "private" }, from, ...more };
    telegram.fake.tell({ message });
    return message;
  };
  const sent = (to = LIA.id): FakeCall[] => telegram.fake.calls.filter(({ method, params }) => /^send(?!ChatAction)/.test(method) && Number(params.chat_id) === to);
  /** The number the fake gave a message: it counts them all. */
  const numberOf = (one: FakeCall) => telegram.fake.calls.filter(({ method }) => /^send(?!ChatAction)/.test(method)).indexOf(one) + 1;
  const texts = (to?: number) => sent(to).map(({ params }) => String(params.text ?? params.caption ?? ""));
  /** How many times "typing" was shown to her. */
  const typed = () => telegram.fake.calls.filter(({ method, params }) => method === "sendChatAction" && params.chat_id === LIA.id).length;
  /** Longer than it takes to be shown again. */
  const stays = async (why: string) => { await new Promise((resolve) => setTimeout(resolve, 500)); const had = typed(); await new Promise((resolve) => setTimeout(resolve, 6_000)); expect(typed(), why).toBe(had); };
  const comes = async (words: string, to?: number) => { await vi.waitFor(() => { expect(texts(to).at(-1), text()).toContain(words); }, WAIT); return sent(to).at(-1)!; };
  const lines = async () => (await server.answer("GET", `/api/threads/${bot.threadId}/messages?limit=100`, lia)).body.messages as Any[];
  const theirs = async () => (await lines()).filter(({ role }) => role === "user").map((line) => String(line.text ?? ""));
  const said = async (words: string) => (await theirs()).filter((line) => line.includes(words)).length;
  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-telegram-e2e-"));
    telegram = await startTelegram(TOKEN);
    transcriber = createServer((req, res) => { req.resume(); req.on("end", () => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ text: "remind me what was left of the meeting" })); }); });
    await new Promise<void>((resolve) => { transcriber.listen(0, "127.0.0.1", resolve); });
    writeFileSync(at("replies.json"), JSON.stringify({
      "left of the meeting": "**Two** things: the budget and the date.", "leaking oil": "Order opened.", "against the order": "It matches.", "press.mp4": "Too large for here.", "before it was kept": "Kept once.", "kept and not confirmed": "Confirmed once.", "answered and gone": "Answered once.", "stopping meanwhile": "Stopped once.", "plum price": "Plums are ten.", "kiwi price": "Kiwis are two.",
    }));
    writeFileSync(at("calls.json"), JSON.stringify({ "leaking oil": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    server = await startIdentityServer({
      ...telegram.env,
      DMZ_FISH_AUDIO_API: `http://127.0.0.1:${(transcriber.address() as AddressInfo).port}`, DMZ_FISH_AUDIO_API_KEY: "fish-synthetic",
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    }, { features: { singleLine: true } });
    boss = server.ownerCookie();
    lia = server.cookieFor(["bots.create", "bots.manage"]);
    server.cookieFor(["bots.create"]);
    bot = ((await server.answer("GET", "/api/bots", lia)).body.bots as Array<Bot & { defaultBot?: object }>).find((one) => one.defaultBot)!;
    await server.restart((dataDir) => server.database((db) => {
      const idOf = (email: string) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(email)!.id), by = idOf("owner@example.test");
      const messengers = createMessengers(db, createOrg(db).read), store = openMessengers(dataDir);
      messengers.judgeWith({ bot: () => null, ownBotOf: () => bot.id, gaps: () => ({}) });
      const { id } = messengers.add(by, { kind: "telegram", name: "Front", place: { at: "company" }, default: { own: true } });
      messengers.changeLink(by, id, messengers.channel(id)!.revision, messengers.linksOf(id)[0]!.id, { permissions: ["reply-direct", "media"] });
      messengers.change(by, id, messengers.channel(id)!.revision, { on: true });
      createVault(store).secretsOf(id).write("token", Buffer.from(TOKEN));
      // As if mailed: the route that invites is still to come.
      for (const [code, email] of [[INVITED, "person1@example.test"], [ANOTHER, "person2@example.test"]] as const) {
        db.prepare("INSERT INTO messenger_codes (id, kind, person_id, channel, code_ref, created_by, created_at, expires_at) VALUES (?, 'invite', ?, ?, ?, ?, ?, ?)")
          .run(randomUUID(), idOf(email), id, store.refOf(`code/${id}`, code), by, Date.now(), Date.now() + 3_600_000);
      }
      store.close();
    }));
  }, 240_000);
  afterAll(async () => { await server?.stop(); await telegram?.close(); transcriber?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("a personal assistant: she opens her invitation, says yes on the web, and is answered to a voice note", async () => {
    writes({ text: `/start ${INVITED}` });
    await comes(serverLine("en", "server.messengers.inviteOpened"));
    writes({ text: `/start ${INVITED}` }, OTHER);
    await comes(serverLine("en", "server.messengers.accountTaken"), OTHER.id);
    writes({ text: "hello?" });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(sent()).toHaveLength(1);
    const { codes } = (await server.answer("GET", "/api/me/messengers", lia)).body as { codes: Any[] };
    expect(codes).toEqual([expect.objectContaining({ how: "invite", from: expect.objectContaining({ name: expect.stringContaining("Lia") }) })]);
    expect((await server.answer("POST", `/api/me/messengers/codes/${codes[0]!.id}/confirm`, lia, {}, {})).status).toBe(200);

    telegram.fake.keep("voice-1", oggBytes(1));
    writes({ voice: { file_id: "voice-1", file_size: 400, mime_type: "audio/ogg", duration: 1 } });
    const answer = await comes("Two things: the budget and the date.");
    expect(answer.params.entities).toEqual([{ type: "bold", offset: 0, length: 3 }]);
    expect(await said("left of the meeting")).toBe(1);
    expect((await lines()).some((line) => line.role === "bot" && String(line.text).includes("the budget and the date"))).toBe(true);
  }, 150_000);

  it("an invitation used, by who has it and by another, links nobody else", async () => {
    const had = sent(OTHER.id).length;
    writes({ text: `/start ${INVITED}` }, OTHER);
    await vi.waitFor(() => { expect(sent(OTHER.id).length, text()).toBeGreaterThan(had); }, WAIT);
    writes({ text: `/start ${ANOTHER}` });
    await comes(serverLine("en", "server.messengers.accountTaken"));
    expect(server.database((db) => db.prepare("SELECT count(*) AS n FROM messenger_people").get()!.n)).toBe(1);
    // Refused to her, it is still good for its person.
    expect(server.database((db) => db.prepare("SELECT count(*) AS n FROM messenger_codes WHERE used_at IS NULL AND offered_at IS NULL").get()!.n)).toBe(1);
  }, 90_000);

  it("maintenance: an album is one turn, and its question is answered by a button", async () => {
    for (const n of [1, 2, 3]) {
      telegram.fake.keep(`photo-${n}`, PNG);
      writes({ media_group_id: "album-1", photo: [{ file_id: `photo-${n}`, file_size: PNG.length, width: 1, height: 1 }], ...(n === 1 ? { caption: "leaking oil" } : {}) });
    }
    rmSync(server.dumpPath, { force: true });
    let dump!: Dump;
    await vi.waitFor(() => { dump = JSON.parse(readFileSync(server.dumpPath, "utf8")) as Dump; expect(JSON.stringify(dump.prompt)).toContain("leaking oil"); }, WAIT);
    const asked = (await theirs()).filter((line) => line.includes("<attached-image"));
    expect(asked).toHaveLength(1);
    expect(asked[0]!.match(/<attached-image/g)).toHaveLength(3);
    const had = typed();
    await vi.waitFor(() => { expect(typed(), `she sees it at work: ${text()}`).toBeGreaterThan(had + 1); }, WAIT);

    const id = randomUUID(), socket = connect(dump.askSocket);
    const answer = new Promise<string>((resolve, reject) => { socket.on("data", (chunk) => resolve(String(chunk))); socket.on("error", reject); });
    answer.catch(() => {});
    socket.write(`${JSON.stringify({ t: "ask", id, tool: "AskUserQuestion", input: { questions: [{ question: "Open the order?", options: [{ label: "Sim" }, { label: "Não" }] }] } })}\n`);
    const question = await comes("Open the order?"), keyboard = question.params.reply_markup as Any;
    expect(keyboard.inline_keyboard.flat().map((one: Any) => one.text)).toEqual(["Sim", "Não"]);
    await stays("it waits for her");
    const waited = typed(), number = numberOf(question), message = { message_id: number, date: Math.floor(Date.now() / 1000), chat: { id: LIA.id, type: "private" }, from: { id: 123456789, is_bot: true }, text: "Open the order?", reply_markup: keyboard };
    telegram.fake.tell({ callback_query: { id: "tap-1", from: LIA, message, data: "0" } });
    expect(await answer).toContain("Sim");
    socket.destroy();
    await vi.waitFor(() => { expect(telegram.fake.calls.filter(({ method }) => method === "editMessageReplyMarkup").map(({ params }) => params)).toEqual([{ chat_id: LIA.id, message_id: number }]); }, WAIT);
    await vi.waitFor(() => { expect(typed(), text()).toBeGreaterThan(waited); }, WAIT);
    writeFileSync(at("release"), "");
    await comes("Order opened.");
    await stays("the turn ended");
    expect(text()).not.toContain("typing was not shown");
  }, 180_000);

  it("shows nothing of a turn that was asked for on the web", async () => {
    const had = typed(), before = (await lines()).filter(({ role }) => role === "bot").length;
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, lia, {}, { text: "asked at the desk", threadId: bot.threadId })).status).toBeLessThan(300);
    await vi.waitFor(async () => { expect((await lines()).filter(({ role }) => role === "bot").length, text()).toBeGreaterThan(before); }, WAIT);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(typed()).toBe(had);
  }, 90_000);

  it("receiving goods: a forwarded document counts as from outside, and a file too large is said to be", async () => {
    const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(3 * 1024 * 1024, 32)]);
    telegram.fake.keep("note-1", pdf);
    writes({ document: { file_id: "note-1", file_size: pdf.length, mime_type: "application/pdf", file_name: "note.pdf" }, caption: "check it against the order", forward_origin: { type: "hidden_user", sender_user_name: "Someone", date: 1 } });
    await comes("It matches.");
    const line = (await theirs()).find((one) => one.includes("against the order"))!, path = / path="([^"]+\.pdf)"/.exec(line)![1]!;
    expect(readFileSync(path).equals(pdf)).toBe(true);
    expect(line).toContain("\n> check it against the order");
    expect(readFileSync(join(dirname(server.dumpPath), "turn-taint.json"), "utf8")).toContain('"messenger"');
    telegram.fake.keep("video-1", Buffer.alloc(45 * 1024 * 1024));
    writes({ video: { file_id: "video-1", file_size: 45 * 1024 * 1024, mime_type: "video/mp4", file_name: "press.mp4" } });
    await comes("Too large for here.");
    expect((await theirs()).at(-1)).toBe(serverLine("en", "server.messengers.fileTooLarge", { name: "press.mp4" }));
    expect(telegram.fake.handedOver("video-1")).toBe(0);
  }, 120_000);

  /** Gone by its own hand: told to stop before that, it would close in good order. */
  const gone = async (death: Promise<void>) => { await death; await vi.waitFor(async () => { expect(await server.call("GET", "/api/health").catch(() => 0)).toBe(0); }, WAIT); };

  // An answer whose arrival nobody knows goes once more, by the core's rule: to who waits for it, silence is worse.
  it.each([
    ["what came and was not kept", "before it was kept", "Kept once.", 1, () => telegram.dies("after", "getUpdates", (_, got) => JSON.stringify(got).includes("before it was kept"))],
    ["what was kept and not confirmed", "kept and not confirmed", "Confirmed once.", 1, () => telegram.dies("before", "getUpdates", ({ offset }) => offset !== undefined)],
    ["an answer whose arrival it never knew", "answered and gone", "Answered once.", 2, () => telegram.dies("after", "sendMessage", ({ text: words }) => String(words).includes("Answered once."))],
  ])("dying with %s, the server loses nothing and takes no message for two", async (_, words, reply, copies, dies) => {
    const death = dies();
    writes({ text: words });
    await gone(death);
    await server.restart();
    await vi.waitFor(() => { expect(texts().filter((one) => one === reply), text()).toHaveLength(copies); expect(telegram.fake.waiting()).toBe(0); }, WAIT);
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    expect(texts().filter((one) => one === reply)).toHaveLength(copies);
    expect((await theirs()).filter((line) => line === words)).toHaveLength(1);
  }, 180_000);

  it("stopped in good order with an answer on its way, the server does not say it again", async () => {
    let asked = 0;
    telegram.fake.on("sendMessage", async () => { asked += 1; await new Promise((resolve) => setTimeout(resolve, 1_500)); return { result: { message_id: 900 + asked } }; });
    writes({ text: "stopping meanwhile" });
    await vi.waitFor(() => { expect(texts().at(-1)).toBe("Stopped once."); }, WAIT);
    await server.restart();
    telegram.fake.usual("sendMessage");
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    expect(texts().filter((one) => one === "Stopped once.")).toHaveLength(1);
  }, 120_000);

  it("someone from outside is answered by the company's bot where it takes strangers, each apart, and not before", async () => {
    writes({ text: "plum price? too soon" }, MAY);
    await comes(serverLine("en", "server.messengers.nobodyAnswers"), MAY.id);
    const made = await server.answer("POST", "/api/bots", boss, {}, { name: "Sales", visibility: "everyone" }), sales = (made.body.bot as Bot).id;
    await server.restart(() => server.database((db) => {
      const by = String(db.prepare("SELECT id FROM people WHERE email = 'owner@example.test'").get()!.id), messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: (id) => (id === sales ? { name: "Sales", owner: null, own: false } : null), ownBotOf: () => bot.id, gaps: () => ({}) });
      const { id } = messengers.channels()[0]!, revision = () => messengers.channel(id)!.revision, link = messengers.link(by, id, revision(), { bot: sales });
      messengers.changeLink(by, id, revision(), link.id, { strangers: true, mandate: { classes: [], native: "refused", outside: "refuse" } });
      messengers.change(by, id, revision(), { default: link.id });
    }));
    writes({ text: "plum price?" }, MAY);
    writes({ text: "kiwi price?" }, OTHER);
    await comes("Plums are ten.", MAY.id);
    await comes("Kiwis are two.", OTHER.id);
    expect((await theirs()).join("\n")).not.toMatch(/plum price|kiwi price/);
  }, 180_000);

  it("leaves neither its token nor who wrote in files, databases, logs, the audit or a backup", async () => {
    const backup = (await server.answer("POST", "/api/teams/export", boss, {}, { format: "backup" })), audit = await server.answer("GET", "/api/identity/audit?limit=100", boss);
    expect([backup.status, audit.status]).toEqual([200, 200]);
    const data = dirname(server.dumpPath), places = new Map<string, Buffer>([["the log", Buffer.from(server.output())], ["the backup", Buffer.from(JSON.stringify(backup.body))], ["the audit", Buffer.from(JSON.stringify(audit.body))]]);
    for (const [name, bytes] of liveFiles(data)) places.set(name, bytes);
    expect([...places.keys()].filter((name) => name.endsWith(".db")).length).toBeGreaterThan(1);
    const holding = (mark: string) => [...places].filter(([, bytes]) => bytes.includes(mark)).map(([name]) => name);
    expect(holding("leaking oil").length, "it looks where things are").toBeGreaterThan(0);
    for (const mark of [SECRET, String(LIA.id), String(OTHER.id), String(MAY.id), MAY.first_name, LIA.last_name, LIA.username, INVITED, "caixa_bot"]) {
      expect(holding(mark), mark).toEqual([]);
    }
    telegram.fake.check();
  }, 60_000);
});
