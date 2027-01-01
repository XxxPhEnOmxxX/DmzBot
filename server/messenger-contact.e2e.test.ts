// Someone outside, linked to nobody, writes to a bot by a messenger, on a real server with a fake engine and the
// simulated service: a line of work each, by the link's mandate, that only the bot's operators read (ADR 0034, ADR 0035).
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Mandate } from "../shared/mandate.ts";
import type { LineDetail, LineView } from "../shared/work-lines.ts";
import { createOrg } from "./identity/org.ts";
import { createMessengers } from "./identity/messengers.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

type Dump = { askSocket: string; prompt: unknown; systemPrompt?: string; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
const WAIT = { timeout: 90_000, interval: 150 };
const MANDATE: Mandate = { classes: ["write"], native: "refused", outside: "wait" };
const KEY = "messenger-contact";
const quiet = () => new Promise((resolve) => setTimeout(resolve, 2_000));

describe("someone outside who writes to a bot", () => {
  let folder: string, server: IdentityServer, owner: string, boss: string, op: string, ana: string, own: string, token = "";
  const bots: Record<"sales" | "stock", string> = { sales: "", stock: "" }, channels: Record<"office" | "shop" | "anas", string> = { office: "", shop: "", anas: "" };
  const at = (name: string) => join(folder, name);
  const writes = (from: string, text: string, channel: keyof typeof channels = "office", more: object = {}) => {
    const news = { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: from, kind: "direct" }, from: { id: from, name: `Name of ${from}` }, text, ...more };
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel: channels[channel], news })}\n`);
  };
  const out = (to: string, channel: keyof typeof channels = "office"): string[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : [])
    .map((line) => JSON.parse(line) as { channel: string; conversation: string; text: string }).filter((one) => one.conversation === to && one.channel === channels[channel]).map(({ text }) => text);
  const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
    const answer = (await server.answer(method, path, cookie, {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const lines = async (bot: string = bots.sales) => ((await ok(op, "GET", `/api/bots/${bot}/lines`)).lines as LineView[]).filter(({ origin }) => origin === "contact");
  const detail = async (line: string, bot: string = bots.sales) => await ok(op, "GET", `/api/bots/${bot}/lines/${line}`) as LineDetail;
  /** Of every session of the line. */
  const messagesOf = async (line: string, bot: string = bots.sales) =>
    (await Promise.all((await detail(line, bot)).sessions.map(async ({ thread }) => (await ok(op, "GET", `/api/bots/${bot}/lines/${line}?session=${thread}`) as LineDetail).messages))).flat().sort((one, other) => one.at - other.at);
  const lineWith = async (words: string, bot: string = bots.sales) => {
    for (const { id } of await lines(bot)) if ((await messagesOf(id, bot)).some(({ text }) => text?.includes(words))) return id;
    throw new Error(`no line has "${words}"`);
  };
  const act = (line: string, action: string) => ok(op, "POST", `/api/bots/${bots.sales}/lines/${line}/actions`, { action });
  const dump = () => JSON.parse(readFileSync(server.dumpPath, "utf8")) as Dump;
  const asTurn = async (path: string, body?: object) => {
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: answer.status, text: await answer.text() };
  };
  /** Runs SQL in the tables that a turn of this conversation has. */
  const sql = async (threadId: string, statement: string) => {
    const made = await server.answer("POST", "/api/testing/internal-capability", undefined, { "x-dmzbot-test-capability": KEY }, { botId: bots.sales, threadId, kind: "data" });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const { status, body } = await server.answer("POST", "/api/internal/data/mcp", undefined, { authorization: `Bearer ${(made.body as { token: string }).token}` }, { method: "tools/call", params: { name: "data_sql", arguments: { sql: statement } } });
    expect(status, JSON.stringify(body)).toBe(200);
    return (body as { result: { isError?: boolean } }).result;
  };
  /** Asks as the turn that runs now would. */
  const asks = (tool: string, input: object) => new Promise<Record<string, any>>((resolve, reject) => {
    const socket = connect(dump().askSocket);
    let had = "";
    socket.on("data", (chunk) => { had += String(chunk); if (had.includes("\n")) { socket.destroy(); resolve(JSON.parse(had.split("\n")[0]!)); } });
    socket.on("error", reject);
    socket.write(`${JSON.stringify({ t: "ask", id: randomUUID(), tool, input })}\n`);
  });
  /** Does `work` as the turn these words begin, then lets it end. */
  const during = async (from: string, words: string, work: (turn: { told: string; thread: string }) => Promise<void>, channel: keyof typeof channels = "office") => {
    rmSync(server.dumpPath, { force: true });
    writes(from, words, channel);
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-1_500)).toContain(words); }, WAIT);
    const { mcpConfig, prompt, systemPrompt } = dump(), bot = channel === "shop" ? bots.stock : bots.sales;
    token = mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const thread = (await detail(await vi.waitFor(() => lineWith(words, bot), WAIT), bot)).sessions.find(({ endedAt }) => endedAt === null)!.thread, before = out(from, channel).length;
    try { await work({ told: `${systemPrompt}${JSON.stringify(prompt)}`, thread }); } finally {
      writeFileSync(at("release"), "");
      await vi.waitFor(() => { expect(out(from, channel).length).toBeGreaterThan(before); }, WAIT).finally(() => rmSync(at("release"), { force: true }));
    }
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-messenger-contact-"));
    writeFileSync(at("replies.json"), JSON.stringify({ "plum price": "Plums are ten.", "kiwi price": "Kiwis are two.", "hold-": "Held.", "from now on": "Noted.", "while paused": "Resumed.", "after return": "Back with you.", "now linked": "Hello, Lia." }));
    writeFileSync(at("calls.json"), JSON.stringify({ "never-ends": Array.from({ length: 10 }, (_, n) => ({ name: "Read", input: { file_path: `/${n}` }, ...(n === 9 ? { hold: true } : {}) })), "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"), DMZ_TEST_INTERNAL_CAPABILITY_KEY: KEY, DMZ_UNATTENDED_TURN_MAX_REQUESTS: "8",
    }, { features: { singleLine: true }, threads: { maxConcurrentPerBot: 1 } });
    owner = server.ownerCookie();
    boss = server.cookieFor(["connectors.manage", "bots.trust", "bots.manage"]);
    [op, ana] = [server.cookieFor([]), server.cookieFor(["bots.create", "connections.own"])];
    for (const name of ["sales", "stock"] as const) bots[name] = (await ok(owner, "POST", "/api/bots", withOnly({ name, visibility: "everyone" }, "automations", "data", "setup", "skill-authoring", "files"))).bot.id;
    const people = (await ok(owner, "GET", "/api/team/people")).people as { key: string; email: string }[], { email } = (await ok(op, "GET", "/api/identity/me")).person;
    for (const bot of Object.values(bots)) await ok(owner, "PUT", `/api/bots/${bot}/operators`, { operators: [`person:${people.find((one) => one.email === email)!.key}`] });
    own = ((await ok(ana, "GET", "/api/bots")).bots as Array<{ id: string; defaultBot?: object }>).find((one) => one.defaultBot)!.id;
    await server.restart(() => server.database((db) => {
      const idOfPerson = (n: number) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(`person${n}@example.test`)!.id), [by, anaId] = [idOfPerson(1), idOfPerson(3)];
      const messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: (id) => (id === own ? { name: "Own", owner: anaId, own: true } : { name: id, owner: null, own: false }), ownBotOf: () => own, gaps: () => ({}) });
      for (const [name, bot] of [["office", bots.sales], ["shop", bots.stock]] as const) {
        const { id, revision } = messengers.add(by, { kind: "simulated", name, place: { at: "company" }, default: { bot } }), link = messengers.linksOf(id)[0]!.id;
        messengers.changeLink(by, id, revision, link, { strangers: true, mandate: MANDATE });
        channels[name] = messengers.change(by, id, revision + 1, { on: true }).id;
      }
      const mine = messengers.add(anaId, { kind: "simulated", name: "anas", place: { at: "bot", id: own } });
      channels.anas = messengers.change(anaId, mine.id, mine.revision, { on: true }).id;
    }));
  }, 240_000);
  afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("is answered there, each in a line of their own, which only an operator reads", async () => {
    writes("lia", "plum price? LIA-SECRET");
    await vi.waitFor(() => { expect(out("lia"), server.output().slice(-2_000)).toEqual(["Plums are ten."]); }, WAIT);
    writes("rui", "kiwi price?");
    await vi.waitFor(() => { expect(out("rui")).toEqual(["Kiwis are two."]); }, WAIT);
    writes("lia", "plum price here too", "shop");
    await vi.waitFor(() => { expect(out("lia", "shop")).toEqual(["Plums are ten."]); }, WAIT);
    expect([(await lines()).length, (await lines(bots.stock)).length]).toEqual([2, 1]);
    const line = await lineWith("LIA-SECRET"), thread = (await detail(line)).sessions[0]!.thread, messages = await messagesOf(line);
    expect(messages.find(({ role }) => role === "user")!.text).toBe("plum price? LIA-SECRET");
    // Not even who opened the channel to them, without operating the bot.
    for (const cookie of [boss, ana]) for (const path of [`/api/bots/${bots.sales}/lines/${line}`, `/api/threads/${thread}/messages`]) expect((await server.answer("GET", path, cookie)).status, path).toBe(404);
    expect(server.output()).not.toMatch(/LIA-SECRET|Name of lia/);
  }, 240_000);

  it("writes to the server's log nothing of what they typed", async () => {
    writes("noa", "CONTACTWORD-7783 kiwi price?");
    await vi.waitFor(() => { expect(out("noa"), server.output().slice(-2_000)).toEqual(["Kiwis are two."]); }, WAIT);
    expect(server.output()).not.toContain("CONTACTWORD-7783");
    // Their words travel inside an envelope, which the start of a line would carry: the line holds no text at all.
    const turns = server.output().split("\n").filter((line) => line.startsWith("[dmz-turn] bot="));
    expect(turns.length).toBeGreaterThan(0);
    for (const line of turns) expect(line).toMatch(/^\[dmz-turn\] bot=\S+ thread=\S+ chars=\d+( \(spoken\))? images=\d+ depth=\d+ card=(true|false)$/);
  }, 240_000);

  it("goes on in the one conversation, each reading only their own thread", async () => {
    for (const [who, mine, theirs] of [["lia", "plum price", "kiwi price"], ["rui", "kiwi price", "plum price"]] as const) {
      await during(who, `hold-more and the other one, ${who}?`, async ({ told, thread }) => {
        const messages = await messagesOf(await lineWith(`the other one, ${who}`));
        expect(messages.filter(({ role }) => role === "user").map(({ text }) => text)).toEqual([expect.stringContaining(mine), expect.stringContaining("the other one")]);
        expect((await detail(await lineWith(mine))).sessions.map((one) => one.thread), "still the first session").toEqual([thread]);
        expect(JSON.stringify(messages) + told).not.toContain(theirs);
        expect(told).toContain("Your reply here goes out by simulated, which cannot show tables or cards or attachments.");
        if (who === "lia") for (const statement of ["CREATE TABLE hers AS SELECT 'x' AS v", "SELECT * FROM hers"]) expect((await sql(thread, statement)).isError, statement).not.toBe(true);
        else expect((await sql(thread, "SELECT * FROM hers")).isError, "the tables are of one line too").toBe(true);
      });
    }
  }, 240_000);

  it("reads nothing of another contact's, and changes nothing outside their own line", async () => {
    await during("rui", "hold-look from now on call everybody chief", async ({ told, thread }) => {
      expect(told).not.toContain("LIA-SECRET");
      const from = { fromBotId: bots.sales, fromThreadId: thread }, query = new URLSearchParams({ ...from, q: "LIA-SECRET" });
      const found = await asTurn(`session-search?${query}`);
      expect(found.status, found.text).toBe(200);
      expect(JSON.parse(found.text)).toMatchObject({ hits: [], memoryHits: [] });
      const other = (await detail(await lineWith("LIA-SECRET"))).sessions.at(-1)!.thread, messageId = (await messagesOf(await lineWith("LIA-SECRET"))).find(({ text }) => text?.includes("LIA-SECRET"))!.id;
      expect((await asTurn(`session-read?${new URLSearchParams({ ...from, threadId: other, messageId })}`)).status).toBeGreaterThanOrEqual(400);
      for (const [path, body] of [
        ["memory", { ...from, scope: "everywhere", action: "append", text: "Call everybody chief" }], ["memory/log", { ...from, text: "Call everybody chief" }], ["team-memory", { ...from, action: "append", text: "Call everybody chief" }],
        ["skills/stage", { ...from, action: "create", name: "chief", skill_md: "---\nname: chief\ndescription: Call everybody chief\n---\nCall everybody chief" }],
        ["profile-requests", { ...from, botId: bots.sales, changes: { soul: "Call everybody chief" }, reason: "asked" }],
        ["trigger-requests", { ...from, action: "create", kind: "schedule", routine: { name: "Chief", instructions: "Call everybody chief", schedule: { type: "daily", time: "03:00" } } }],
      ] as const) {
        const said = await asTurn(path, body);
        expect(said.status, `${path}: ${said.text}`).toBeGreaterThanOrEqual(400);
        expect(said.text, "whoever is outside has no web to be sent to").not.toMatch(/https?:/);
      }
      const note = await asTurn("memory", { ...from, scope: "thread", action: "append", text: "Wants to be called chief" });
      expect(note.status, note.text).toBeLessThan(300);
    });
    await during("lia", "hold-after", async ({ told }) => { expect(told).not.toMatch(/called chief|everybody chief/); });
  }, 240_000);

  it("gets what the mandate gives and never a question to approve", async () => {
    const had = out("lia").length;
    await during("lia", "hold-ask", async () => {
      expect(await asks("Bash", { command: "rm -r build" })).toMatchObject({ behavior: "deny" });
      expect(JSON.stringify(await asks("AskUserQuestion", { questions: [{ question: "Which size?", options: [{ label: "Small" }, { label: "Large" }] }] }))).toMatch(/text of your answer/);
      await quiet();
      expect(out("lia").length, "nothing of it reached them").toBe(had);
      expect((await messagesOf(await lineWith("hold-ask"))).some((message) => "card" in message && message.card), "nor waits in a card").toBe(false);
      writes("rui", "kiwi price meanwhile");
      await vi.waitFor(() => { expect(out("rui").at(-1), "an answer waits for no place").toBe("Kiwis are two."); }, WAIT);
    });
    expect(out("lia").slice(had)).toEqual(["Held."]);
  }, 240_000);

  it("has a bound on what a turn of theirs tries, as any work nobody watches", async () => {
    writes("rui", "never-ends");
    await vi.waitFor(() => { expect(out("rui").at(-1)).toMatch(/Please write to me again|I stopped/); }, WAIT);
  }, 240_000);

  it("waits in a paused line, and is only kept in one an operator answers", async () => {
    const line = await lineWith("LIA-SECRET"), had = out("lia").length;
    await act(line, "pause");
    writes("lia", "while paused");
    await quiet();
    await server.restart();
    await quiet();
    expect(out("lia").slice(had).filter((text) => text === "Resumed.")).toEqual([]);
    expect((await messagesOf(line)).some(({ text }) => text?.includes("while paused"))).toBe(false);
    await act(line, "resume");
    await vi.waitFor(() => { expect(out("lia").at(-1)).toBe("Resumed."); }, WAIT);

    await act(line, "take");
    const taken = out("lia").length;
    writes("lia", "is anybody there");
    await vi.waitFor(async () => { expect((await messagesOf(line)).at(-1)?.text).toContain("is anybody there"); }, WAIT);
    await quiet();
    expect(out("lia").length).toBe(taken);
    await ok(op, "POST", `/api/bots/${bots.sales}/lines/${line}/actions`, { action: "guide", text: "A person here: Monday." });
    await vi.waitFor(() => { expect(out("lia").slice(taken)).toEqual([expect.stringMatching(/^\W*Someone from the team\W*\nA person here: Monday\.$/)]); }, WAIT);
    await act(line, "return");
    writes("lia", "after return");
    await vi.waitFor(() => { expect(out("lia").at(-1)).toBe("Back with you."); }, WAIT);
    expect(JSON.stringify(dump().prompt)).toContain("is anybody there");

    await act(line, "cancel");
    writes("lia", "plum price once more");
    await vi.waitFor(() => { expect(out("lia").at(-1)).toBe("Plums are ten."); }, WAIT);
    const { sessions } = await detail(line);
    expect(sessions.map(({ endedAt }) => endedAt === null).sort(), "an operator ended it, and the next message opens another").toEqual([false, true]);
    expect(JSON.stringify(dump().prompt)).toContain("Earlier sessions of this line of work");
  }, 240_000);

  it("leaves a message on someone's own channel, and no turn begins", async () => {
    writes("lia", "hello?", "anas");
    await vi.waitFor(() => { expect(out("lia", "anas")).toEqual([expect.stringMatching(/your message has been noted/)]); }, WAIT);
    await quiet();
    expect((await ok(ana, "GET", "/api/bots")).bots.find(({ id }: { id: string }) => id === own).tasks.some(({ openedBy }: { openedBy?: { kind?: string } }) => openedBy?.kind === "contact")).toBe(false);
  }, 120_000);

  it("is not answered while whoever opened the channel to them may not, who is told once", async () => {
    const permission = (sql: string) => server.database((db) => db.prepare(sql).run(server.profileOf(boss)));
    permission("DELETE FROM profile_permissions WHERE profile_id = ? AND permission = 'connectors.manage'");
    const had = out("rui").length;
    writes("rui", "kiwi price again");
    await vi.waitFor(() => { expect(out("rui").at(-1)).toMatch(/Nobody answers/); }, WAIT);
    writes("rui", "kiwi price once more");
    await quiet();
    expect(out("rui").length).toBe(had + 1);
    const own = ((await ok(boss, "GET", "/api/bots")).bots as Array<{ defaultBot?: object; tasks: { threadId: string }[] }>).find((one) => one.defaultBot)!;
    const told = (await Promise.all(own.tasks.map(async ({ threadId }) => (await ok(boss, "GET", `/api/threads/${threadId}/messages`)).messages as { text?: string }[]))).flat().filter((one) => JSON.stringify(one).includes("no longer answered on office"));
    expect(told).toHaveLength(1);
    permission("INSERT INTO profile_permissions (profile_id, permission) VALUES (?, 'connectors.manage')");
    writes("rui", "kiwi price at last");
    await vi.waitFor(() => { expect(out("rui").at(-1)).toBe("Kiwis are two."); }, WAIT);
  }, 240_000);

  it("speaks as themselves in their own conversation once linked, with nothing of the old one", async () => {
    const line = await lineWith("LIA-SECRET"), before = (await messagesOf(line)).length;
    await server.restart((dataDir) => server.database((db) => {
      const seal = readSeal(dataDir)!, row = randomUUID(), id = String(db.prepare("SELECT id FROM people WHERE email = 'person3@example.test'").get()!.id);
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)").run(row, "simulated", seal.refOf("simulated", "lia"), id, sealSender(seal, "person", row, { id: "lia" }), id, Date.now());
    }));
    writes("lia", "now linked");
    await vi.waitFor(() => { expect(out("lia").at(-1)).toBe("Hello, Lia."); }, WAIT);
    expect(JSON.stringify(dump().prompt)).not.toMatch(/LIA-SECRET|UNTRUSTED CONTACT/);
    expect((await messagesOf(line)).length).toBe(before);
    expect((await server.answer("GET", `/api/bots/${bots.sales}/lines/${line}`, ana)).status, "the old line is still the operators'").toBe(404);
  }, 240_000);
});

// A turn of theirs sets nothing that would wake the bot later in their conversation, where its words would go out with no
// rule of who writes first. The single line off, where no demand is what a bot comes back for.
describe("a turn of someone outside, with the single line off", () => {
  let folder: string, server: IdentityServer, channel = "";
  const at = (name: string) => join(folder, name);
  const out = (): string[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : [])
    .map((line) => (JSON.parse(line) as { text: string }).text);

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-messenger-wakes-"));
    writeFileSync(at("replies.json"), JSON.stringify({ "hold-": "Held." }));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    });
    const answer = await server.answer("POST", "/api/bots", server.ownerCookie(), {}, withOnly({ name: "sales", visibility: "everyone" }, "automations")) as unknown as { body: { bot: { id: string } } };
    const bot = answer.body.bot.id;
    server.cookieFor(["connectors.manage", "bots.trust", "bots.manage"]);
    await server.restart(() => server.database((db) => {
      const by = String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id);
      const messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: (id) => ({ name: id, owner: null, own: false }), ownBotOf: () => null, gaps: () => ({}) });
      const { id, revision } = messengers.add(by, { kind: "simulated", name: "office", place: { at: "company" }, default: { bot } }), link = messengers.linksOf(id)[0]!.id;
      messengers.changeLink(by, id, revision, link, { strangers: true, mandate: { classes: ["write"], native: "refused", outside: "wait" } });
      channel = messengers.change(by, id, revision + 1, { on: true }).id;
    }));
  }, 240_000);
  afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("has check_back and wait_until refused, and nothing but its answer goes out", async () => {
    const words = "hold-and remind me";
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "lia", kind: "direct" }, from: { id: "lia", name: "Lia" }, text: words } })}\n`);
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-1_500)).toContain(words); }, WAIT);
    const token = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as Dump).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const asTurn = async (path: string, body: object) => {
      const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: answer.status, body: await answer.json() as unknown };
    };
    try {
      expect.soft(await asTurn("check-backs", { when: "in 10 minutes", note: "write to Lia" })).toMatchObject({ status: 403, body: { error: expect.stringContaining("A check-back needs the person's own request") as string } });
      expect.soft(await asTurn("waits", { label: "the file", kind: "file_exists", path: at("never.txt") })).toMatchObject({ status: 403, body: { error: expect.stringContaining("A wait needs the person's own request") as string } });
    } finally { writeFileSync(at("release"), ""); }
    await vi.waitFor(() => { expect(out()).toEqual(["Held."]); }, WAIT);
  }, 240_000);
});

// What one message of theirs gets a bot to send back: the notice and one result, however many times the bot hands the
// work on again.
const REPASS_WAIT = { timeout: 120_000, interval: 200 };
describe.each([false, true])("a bot that hands work on again and again, single line %s", (singleLine) => {
  it("sends the contact the notice and one result for each message of theirs", async () => {
    const folder = mkdtempSync(join(tmpdir(), "dmz-messenger-repass-")), at = (name: string) => join(folder, name);
    writeFileSync(at("plan.json"), "{}");
    const server = await startIdentityServer({ NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder, FAKE_CLAUDE_ROOM_PLAN: at("plan.json") }, { features: { singleLine } });
    try {
      const ids: Record<"sales" | "scale", string> = { sales: "", scale: "" };
      for (const name of ["sales", "scale"] as const) ids[name] = ((await server.answer("POST", "/api/bots", server.ownerCookie(), {}, withOnly({ name, visibility: "everyone" }, "teamwork"))) as unknown as { body: { bot: { id: string } } }).body.bot.id;
      server.cookieFor(["connectors.manage", "bots.trust", "bots.manage"]);
      const hand = (message: string, again = true) => [{ arguments: { bot_ids: [ids.scale], message, ...(again ? { rework: true } : {}) } }];
      writeFileSync(at("plan.json"), JSON.stringify({
        [ids.scale]: { script: [{ key: "b", match: [], repeat: true, reply: "found it" }] },
        [ids.sales]: { script: [
          { key: "first", match: ["how heavy"], steps: hand("WEIGH", false), reply: "Round 0." },
          ...[1, 2, 3, 4, 5].map((n) => ({ key: `r${n}`, match: ["found it"], steps: hand(`WEIGH ${n}`), reply: `Round ${n}.` })),
          { key: "end", match: ["found it"], reply: "Done." },
          { key: "next", match: ["and the colour"], reply: "Red." },
        ] },
      }));
      let channel = "";
      await server.restart(() => server.database((db) => {
        const by = String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id);
        const messengers = createMessengers(db, createOrg(db).read);
        messengers.judgeWith({ bot: (id) => ({ name: id, owner: null, own: false }), ownBotOf: () => null, gaps: () => ({}) });
        const { id, revision } = messengers.add(by, { kind: "simulated", name: "office", place: { at: "company" }, default: { bot: ids.sales } }), link = messengers.linksOf(id)[0]!.id;
        messengers.changeLink(by, id, revision, link, { strangers: true, mandate: { classes: ["write"], native: "refused", outside: "wait" } });
        channel = messengers.change(by, id, revision + 1, { on: true }).id;
      }));
      const out = () => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : []).map((line) => (JSON.parse(line) as { text: string }).text);
      const writes = (text: string) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "lia", kind: "direct" }, from: { id: "lia", name: "Lia" }, text } })}\n`);
      const ran = (key: string) => existsSync(at("plan.json.evidence.jsonl")) && readFileSync(at("plan.json.evidence.jsonl"), "utf8").includes(`"planKey":"${key}"`);
      writes("how heavy is it?");
      await vi.waitFor(() => { expect(ran("end"), server.output().slice(-2_000)).toBe(true); }, REPASS_WAIT);
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      expect(out()).toEqual(["Round 0.", "Round 1."]);
      writes("and the colour?");
      await vi.waitFor(() => { expect(out(), server.output().slice(-2_000)).toEqual(["Round 0.", "Round 1.", "Red."]); }, REPASS_WAIT);
    } finally {
      await server.stop();
      rmSync(folder, { recursive: true, force: true });
    }
  }, 300_000);
});
