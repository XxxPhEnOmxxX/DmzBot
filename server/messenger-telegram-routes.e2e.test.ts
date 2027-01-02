// Telegram looked after by the web alone, on a real server with a fake engine and a fake Telegram that only the server
// under test reaches (messengers/testing/telegram-server.ts): connecting, inviting, blocking, forgetting, passing a
// conversation to another bot, and the rule of people's own channels. What a conversation is like there is in
// messenger-telegram.e2e.test.ts.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startTelegram, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import { serverLine } from "./server-lines.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { startMailbox, type Mailbox } from "./testing/mailbox.ts";

type Any = Record<string, any>;
const WAIT = { timeout: 60_000, interval: 150 };
const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`, WRONG = `123456789:${["AAE", "q4".repeat(16)].join("")}`;
const LIA = { id: 7_001_234_567, is_bot: false, first_name: "Lia" };
const OTTO = { id: 7_007_654_321, is_bot: false, first_name: "Otto" };
const MAY = { id: 7_009_876_543, is_bot: false, first_name: "Mayrabelle" };
const quiet = () => new Promise((resolve) => setTimeout(resolve, 2_000));

describe("Telegram by the server's routes", () => {
  let folder: string, telegram: TelegramServer, mailbox: Mailbox, server: IdentityServer, boss: string, lia: string, otto: string, channel = "", numbers = 1_000;
  const writes = (from: typeof LIA, text: string) => { telegram.fake.tell({ message: { message_id: numbers += 1, date: Math.floor(Date.now() / 1000), chat: { id: from.id, type: "private" }, from, text } }); };
  const texts = (to: typeof LIA) => telegram.fake.calls.filter(({ method, params }) => method === "sendMessage" && Number(params.chat_id) === to.id).map(({ params }) => String(params.text));
  /** The next thing they are told after `had` others. */
  const told = async (to: typeof LIA, had: number, words: string) => { await vi.waitFor(() => { expect(texts(to).slice(had).join("\n"), server.output().slice(-2_000)).toContain(words); }, WAIT); };
  const ask = async (method: string, path: string, body?: unknown, cookie = boss) => (await server.answer(method, path, cookie, {}, body)) as { status: number; body: any };
  const ok = async (method: string, path: string, body?: unknown, cookie = boss) => {
    const answer = await ask(method, path, body, cookie);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  /** Says yes to what the preview asks. */
  const studio = async (operation: object, cookie = boss) => {
    const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }, cookie);
    return await ok("POST", "/api/studio/apply", { operations: [operation], mark }, cookie);
  };
  const view = async (id = channel, cookie = boss): Promise<Any> => await ok("GET", `/api/messengers/${id}`, undefined, cookie);
  const connect = async (fields: Record<string, string>, id = channel, cookie = boss) => await ask("POST", `/api/messengers/${id}/connect`, { revision: (await view(id, cookie)).revision, fields }, cookie);
  const becomes = async (state: object, id = channel, cookie = boss) => { await vi.waitFor(async () => { expect(await view(id, cookie), server.output().slice(-2_000)).toMatchObject(state); }, WAIT); };
  const prompt = () => { const { systemPrompt, prompt: asked } = JSON.parse(readFileSync(server.dumpPath, "utf8")); return `${systemPrompt}${JSON.stringify(asked)}`; };
  /** In the turn that `text` begins, its bot asks to pass the conversation to Stock, and the turn ends. */
  const passes = async (from: typeof LIA, text: string) => {
    for (const name of [server.dumpPath, join(folder, "release")]) rmSync(name, { force: true });
    writes(from, text);
    await vi.waitFor(() => { expect(prompt(), server.output().slice(-2_000)).toContain(text); }, WAIT);
    const token = JSON.parse(readFileSync(server.dumpPath, "utf8")).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN as string;
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/messenger`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "transfer", to: "Stock" }) });
    expect(answer.status, await answer.text()).toBe(200);
    writeFileSync(join(folder, "release"), "");
  };
  const personId = async (email: string) => ((await ok("GET", "/api/identity/people")).people as { id: string; email: string }[]).find((one) => one.email === email)!.id;
  const contact = async (who: typeof LIA) => ((await ok("GET", `/api/messengers/${channel}/contacts`)).contacts as Any[]).find(({ name }) => name === who.first_name);
  const invite = async (email: string) => {
    const had = mailbox.sent.length, answer = await ok("POST", `/api/messengers/${channel}/invites`, { person: await personId(email) });
    expect(Object.keys(answer), "the link goes by e-mail alone").toEqual(["until"]);
    const mail = mailbox.sent.slice(had).find(({ to }) => to === email)!.data.replace(/=\r?\n/g, "").replaceAll("=3D", "=");
    return /https:\/\/t\.me\/caixa_bot\?start=([\w-]+)/.exec(mail)![1]!;
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-telegram-routes-"));
    [telegram, mailbox] = await Promise.all([startTelegram(TOKEN), startMailbox()]);
    writeFileSync(join(folder, "replies.json"), JSON.stringify({ "what is left": "Two things.", "plum price": "Plums are ten.", "my own bot": "Yours alone.", "introduce yourself in a few words": "Stock here, hello.", "THE-PLAN": "Noted." }));
    writeFileSync(join(folder, "calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    server = await startIdentityServer({ ...telegram.env, DMZ_SIGNIN_SMTP_URL: mailbox.url, FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: join(folder, "replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: join(folder, "calls.json"), FAKE_CLAUDE_RELEASE: join(folder, "release") }, { features: { singleLine: true } });
    boss = server.ownerCookie();
    lia = server.cookieFor(["bots.create", "bots.manage", "connections.own"]);
    otto = server.cookieFor(["bots.create"]);
    // Someone's own bot is made when they first open the web, and until then nothing answers them.
    for (const person of [lia, otto]) await ok("GET", "/api/bots", undefined, person);
  }, 240_000);
  afterAll(async () => { await server?.stop(); await telegram?.close(); await mailbox?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("connects with the token typed, says when Telegram refuses it, and never gives it back", async () => {
    const kind = ((await ok("GET", "/api/messengers/kinds")).kinds as Any[]).find((one) => one.kind === "telegram")!;
    expect(kind).toMatchObject({ fields: [{ name: "token", secret: true }], simulated: false });
    await studio({ op: "add_channel", kind: "telegram", name: "Front", place: { at: "company" }, bot: { own: true } });
    channel = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!.id;
    expect(await view()).toMatchObject({ kind: "telegram", state: "off", on: false });

    expect(await connect({})).toMatchObject({ status: 400, body: { code: "field-missing", field: "token" } });
    expect(await view(), "a refused opening keeps nothing").toMatchObject({ state: "off", on: false });
    expect((await connect({ token: WRONG })).status).toBe(200);
    await becomes({ state: "refused", why: "credentials" });
    expect(await ask("POST", `/api/messengers/${channel}/connect`, { revision: 1, fields: { token: TOKEN } })).toMatchObject({ status: 409, body: { code: "stale" } });
    expect((await connect({ token: TOKEN }, channel)).status).toBe(200);
    await becomes({ state: "on", on: true });

    await ok("POST", `/api/messengers/${channel}/disconnect`, { revision: (await view()).revision });
    await becomes({ state: "off", on: false });
    expect((await connect({})).status, "the token kept serves again").toBe(200);
    await becomes({ state: "on" });
    const shown = JSON.stringify([await ok("GET", "/api/messengers"), await view(), await ok("GET", "/api/studio"), await ok("GET", "/api/identity/audit?limit=100")]) + server.output();
    for (const token of [TOKEN, WRONG]) expect(shown).not.toContain(token.split(":")[1]);
    expect((await ask("GET", `/api/messengers/${channel}`, undefined, otto)).status).toBe(404);
  }, 180_000);

  it("invites by an e-mail with a link of Telegram's, and the person who says yes is answered by their own bot", async () => {
    const code = await invite("person1@example.test");
    writes(LIA, `/start ${code}`);
    await told(LIA, 0, serverLine("en", "server.messengers.inviteOpened"));
    const { codes } = await ok("GET", "/api/me/messengers", undefined, lia) as { codes: Any[] };
    expect(codes).toEqual([expect.objectContaining({ how: "invite", kind: "telegram", name: "Front" })]);
    await ok("POST", `/api/me/messengers/codes/${codes[0]!.id}/confirm`, {}, lia);
    const had = texts(LIA).length;
    writes(LIA, "what is left?");
    await told(LIA, had, "Two things.");
    // Start tapped again by someone linked reaches the engine in the server's words.
    rmSync(server.dumpPath, { force: true });
    writes(LIA, "/start");
    await vi.waitFor(() => { expect(prompt(), server.output().slice(-2_000)).toContain(serverLine("en", "server.messengers.startTapped")); }, WAIT);
    expect(JSON.stringify(JSON.parse(readFileSync(server.dumpPath, "utf8")).prompt)).not.toContain("/start");
  }, 180_000);

  it("an invitation past its time links nobody, and a new one does", async () => {
    const late = await invite("person2@example.test");
    server.database((db) => db.prepare("UPDATE messenger_codes SET expires_at = ? WHERE kind = 'invite' AND used_at IS NULL").run(Date.now() - 1));
    writes(OTTO, `/start ${late}`);
    await told(OTTO, 0, serverLine("en", "server.messengers.nobodyAnswers"));
    expect((await ok("GET", "/api/me/messengers", undefined, otto)).codes).toEqual([]);
    const had = texts(OTTO).length;
    writes(OTTO, `/start ${await invite("person2@example.test")}`);
    await told(OTTO, had, serverLine("en", "server.messengers.inviteOpened"));
    const { codes } = await ok("GET", "/api/me/messengers", undefined, otto) as { codes: Any[] };
    await ok("DELETE", `/api/me/messengers/codes/${codes[0]!.id}`, undefined, otto);
    expect(await ok("GET", "/api/me/messengers", undefined, otto)).toMatchObject({ linked: [], codes: [] });
  }, 180_000);

  it("someone from outside is cut by a block, over a restart too, answered once let again, and forgotten when deleted", async () => {
    const sales = (await ok("POST", "/api/bots", { name: "Sales", visibility: "everyone" })).bot.id as string;
    await studio({ op: "link_bot", channel, revision: (await view()).revision, to: { bot: sales }, permissions: ["reply-direct"], strangers: true, mandate: { classes: [], native: "refused", outside: "refuse" }, default: true });
    writes(MAY, "plum price?");
    await told(MAY, 0, "Plums are ten.");
    const { id } = (await contact(MAY))!;
    await ok("POST", `/api/messengers/${channel}/contacts/${id}/block`, {});
    const had = texts(MAY).length;
    writes(MAY, "plum price while blocked?");
    await vi.waitFor(() => { expect(telegram.fake.waiting()).toBe(0); }, WAIT);
    await quiet();
    await server.restart();
    await becomes({ state: "on" });
    writes(MAY, "plum price while blocked still?");
    await vi.waitFor(() => { expect(telegram.fake.waiting()).toBe(0); }, WAIT);
    await quiet();
    expect(texts(MAY)).toHaveLength(had);
    expect((await contact(MAY))!.blocked).toEqual(["admin"]);
    await ok("POST", `/api/messengers/${channel}/contacts/${id}/unblock`, {});
    writes(MAY, "plum price at last?");
    await told(MAY, had, "Plums are ten.");

    await ok("DELETE", `/api/messengers/${channel}/contacts/${id}`);
    expect(await contact(MAY)).toBeUndefined();
    const before = texts(MAY).length;
    writes(MAY, "plum price, as someone new?");
    await told(MAY, before, "Plums are ten.");
    expect((await contact(MAY))!.id).not.toBe(id);
  }, 240_000);

  it("passes a conversation to another bot, whose name leads in bold, and a person's own only once they tap an answer", async () => {
    const stock = (await ok("POST", "/api/bots", { name: "Stock", visibility: "everyone" })).bot.id as string;
    await studio({ op: "link_bot", channel, revision: (await view()).revision, to: { bot: stock }, permissions: ["reply-direct"], strangers: true, mandate: { classes: [], native: "refused", outside: "refuse" } });
    const last = (to: typeof LIA) => telegram.fake.calls.findLast(({ method, params }) => method === "sendMessage" && Number(params.chat_id) === to.id)!.params as Any;
    const byStock = async (to: typeof LIA) => {
      await vi.waitFor(() => { expect(last(to).text, server.output().slice(-2_000)).toBe("Stock\nStock here, hello."); }, WAIT);
      expect(last(to).entities).toEqual([{ type: "bold", offset: 0, length: "Stock".length }]);
    };
    await passes(MAY, "hold-pass is it in stock?");
    await byStock(MAY);
    expect(prompt(), "it answers the very message that asked").toContain("is it in stock?");
    writes(MAY, "plum price from Stock?");
    await vi.waitFor(() => { expect(last(MAY).text).toBe("Stock\nPlums are ten."); }, WAIT);

    const had = texts(LIA).length;
    writes(LIA, "THE-PLAN is secret");
    await told(LIA, had, "Noted.");
    await passes(LIA, "hold-own let me talk to the other one");
    await vi.waitFor(() => { expect(last(LIA).reply_markup, server.output().slice(-2_000)).toBeDefined(); }, WAIT);
    const question = last(LIA), sends = telegram.fake.calls.filter(({ method }) => /^send(?!ChatAction)/.test(method));
    expect(question.reply_markup.inline_keyboard.flat().map((one: Any) => one.text)).toEqual([serverLine("en", "server.messengers.passWith"), serverLine("en", "server.messengers.passWithout")]);
    expect(texts(LIA).join("\n"), "nothing passes before they answer").not.toContain("Stock here");
    const message = { message_id: sends.findIndex(({ params }) => params === question) + 1, date: Math.floor(Date.now() / 1000), chat: { id: LIA.id, type: "private" }, from: { id: 123456789, is_bot: true, first_name: "Front" }, text: question.text, reply_markup: question.reply_markup };
    telegram.fake.tell({ callback_query: { id: "tap-pass", from: LIA, message, data: "1" } });
    await byStock(LIA);
    expect(prompt()).toContain("let me talk to the other one");
    expect(prompt(), "they chose to send their message alone").not.toContain("THE-PLAN");
  }, 240_000);

  it("a channel of one's own follows the company's rule: none, or only Telegram", async () => {
    const own = ((await ok("GET", "/api/bots", undefined, lia)).bots as Any[]).find((one) => one.defaultBot)!.id as string;
    const adding = (kind: string) => ({ op: "add_channel", kind, name: `Mine by ${kind}`, place: { at: "bot", id: own } });
    const refused = async (kind: string) => { expect(await ask("POST", "/api/studio/preview", { operations: [adding(kind)] }, lia)).toMatchObject({ status: 403, body: { code: "policy" } }); };
    await studio({ op: "set_channel_policy", policy: "forbid", was: "allow" });
    await refused("telegram");
    await studio({ op: "set_channel_policy", policy: { only: ["telegram"] }, was: "forbid" });
    await refused("simulated");
    await studio(adding("telegram"), lia);
    const mine = ((await ok("GET", "/api/messengers", undefined, lia)).channels as Any[]).find((one) => one.own)!.id as string;
    expect((await ask("GET", `/api/messengers/${mine}`)).status, "not even the owner of the company sees it").toBe(404);

    // Telegram gives each message to one reader alone.
    await connect({ token: TOKEN }, mine, lia);
    await becomes({ state: "refused", why: "in-use" }, mine, lia);
    await ok("POST", `/api/messengers/${channel}/disconnect`, { revision: (await view()).revision });
    await connect({ token: TOKEN }, mine, lia);
    await becomes({ state: "on" }, mine, lia);
    const had = texts(LIA).length;
    writes(LIA, "is this my own bot?");
    await told(LIA, had, "Yours alone.");

    await studio({ op: "set_channel_policy", policy: "forbid", was: { only: ["telegram"] } });
    await becomes({ state: "off", on: false }, mine, lia);
    expect(await connect({}, mine, lia)).toMatchObject({ status: 403, body: { code: "policy" } });
    await studio({ op: "set_channel_policy", policy: "allow", was: "forbid" });
    expect(await view(mine, lia), "it does not come back by itself").toMatchObject({ on: false });
    telegram.fake.check();
  }, 240_000);
});
