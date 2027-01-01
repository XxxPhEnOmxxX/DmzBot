// A conversation of a messenger goes on with another bot of the channel (spec 2026-12-27-84, section 7), on a real server
// with a fake engine and the simulated service: the contact's line passes from one bot to the other, a person's own bot
// asks before it tells anything, and an operator passes on by the route.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { LineDetail, LineView } from "../shared/work-lines.ts";
import { createOrg } from "./identity/org.ts";
import { createMessengers } from "./identity/messengers.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { WORK_LINES_DB_FILE } from "./work-lines/db.ts";
import { STATE_MARKER } from "./work-lines/session-state.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

type Dump = { prompt: unknown; systemPrompt?: string; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } };
const WAIT = { timeout: 90_000, interval: 150 };
/** Each answer says whose it is, on a channel of several bots. */
const HELLO = "**stock**\nStock here, hello.", plums = (bot: string) => `**${bot}**\nPlums are ten.`;

describe("a conversation passed to another bot", () => {
  let folder: string, server: IdentityServer, owner: string, op: string, ana: string, own: { id: string; threadId: string }, token = "";
  const bots: Record<"sales" | "stock" | "scale", string> = { sales: "", stock: "", scale: "" }, channels: Record<"office" | "house", string> = { office: "", house: "" };
  const at = (name: string) => join(folder, name);
  const writes = (from: string, text: string, channel: keyof typeof channels = "office") => {
    const news = { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: from, kind: "direct" }, from: { id: from, name: `Name of ${from}` }, text };
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel: channels[channel], news })}\n`);
  };
  const out = (to: string): string[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : [])
    .map((line) => JSON.parse(line) as { conversation: string; text: string }).filter((one) => one.conversation === to).map(({ text }) => text);
  const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
    const answer = (await server.answer(method, path, cookie, {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const lines = async (bot: string) => ((await ok(op, "GET", `/api/bots/${bot}/lines`)).lines as LineView[]).filter(({ origin }) => origin === "contact");
  const detail = async (line: string, bot: string) => await ok(op, "GET", `/api/bots/${bot}/lines/${line}`) as LineDetail;
  const dump = () => JSON.parse(readFileSync(server.dumpPath, "utf8")) as Dump;
  const told = () => { const { systemPrompt, prompt } = dump(); return `${systemPrompt}${JSON.stringify(prompt)}`; };
  const tool = async (body: object) => {
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/messenger`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: answer.status, body: await answer.json() as { text?: string; error?: string } };
  };
  /** The turn that these words begin, which is held until `letGo`. */
  const turnOf = async (words: string) => {
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-1_500)).toContain(words); }, WAIT);
    token = dump().mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN!;
  };
  const letGo = () => writeFileSync(at("release"), "");
  const hold = () => { rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true }); };
  const audits = (event: string) => server.database((db) => db.prepare("SELECT * FROM audit WHERE event = ?").all(event)) as Record<string, unknown>[];

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-messenger-transfer-"));
    writeFileSync(at("replies.json"), JSON.stringify({ "introduce yourself in a few words": "Stock here, hello.", "plum price": "Plums are ten.", "secret plan": "Noted the plan.", "handed on failed": "It could not be weighed.", "UNTRUSTED BOT RESULT": "The other bot found out.", "It weighs 40 kg.": "Forty kilos, says the scale.", "WEIGH-IT": "It weighs 40 kg." }));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"), FAKE_CLAUDE_TEXT_ROUTES: at("texts.json"),
    }, { features: { singleLine: true, skillAuthoring: true } });
    owner = server.ownerCookie();
    server.cookieFor(["connectors.manage", "bots.trust", "bots.manage"]);
    [op, ana] = [server.cookieFor([]), server.cookieFor(["bots.create", "connections.own"])];
    for (const name of ["sales", "stock", "scale"] as const) bots[name] = (await ok(owner, "POST", "/api/bots", withOnly({ name, visibility: "everyone" }, "teamwork", "skill-authoring", "files"))).bot.id;
    const people = (await ok(owner, "GET", "/api/team/people")).people as { key: string; email: string }[], { email } = (await ok(op, "GET", "/api/identity/me")).person;
    for (const bot of Object.values(bots)) await ok(owner, "PUT", `/api/bots/${bot}/operators`, { operators: [`person:${people.find((one) => one.email === email)!.key}`] });
    own = ((await ok(ana, "GET", "/api/bots")).bots as Array<{ id: string; threadId: string; defaultBot?: object }>).find((one) => one.defaultBot)!;
    await server.restart((dataDir) => server.database((db) => {
      const idOf = (n: number) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(`person${n}@example.test`)!.id), [by, anaId] = [idOf(1), idOf(3)], seal = readSeal(dataDir)!, row = randomUUID();
      const messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: (id) => (id === own.id ? { name: "Own", owner: anaId, own: true } : { name: id, owner: null, own: false }), ownBotOf: () => own.id, gaps: () => ({}) });
      const add = (name: keyof typeof channels, to: { bot: string } | { own: true }) => {
        const { id } = messengers.add(by, { kind: "simulated", name, place: { at: "company" }, default: to }), now = () => messengers.channel(id)!.revision;
        messengers.link(by, id, now(), { bot: bots.stock });
        if ("bot" in to) for (const link of messengers.linksOf(id)) messengers.changeLink(by, id, now(), link.id, { strangers: true, mandate: link.to && "bot" in link.to && link.to.bot === bots.stock ? { classes: [], native: "refused", outside: "refuse" } : { classes: ["write"], native: "refused", outside: "wait" } });
        channels[name] = messengers.change(by, id, now(), { on: true }).id;
      };
      add("office", { bot: bots.sales });
      add("house", { own: true });
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)").run(row, "simulated", seal.refOf("simulated", "ana-phone"), anaId, sealSender(seal, "person", row, { id: "ana-phone" }), anaId, Date.now());
    }));
  }, 240_000);
  afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("is answered by the other from the very message that asked, and the first says no more", async () => {
    writes("lia", "plum price? LIA-SECRET");
    await vi.waitFor(() => { expect(out("lia"), server.output().slice(-2_000)).toEqual([plums("sales")]); }, WAIT);
    hold();
    writes("lia", "hold-pass is it in stock?");
    await turnOf("is it in stock?");
    expect(dump().mcpConfig.mcpServers.agents.env.DMZ_MESSENGER).toBe("1");
    expect(await tool({ action: "transfer", to: "Nobody" })).toMatchObject({ status: 409, body: { error: expect.stringContaining("stock") } });
    expect(await tool({ action: "transfer", to: "stock" })).toMatchObject({ status: 200 });
    expect((await tool({ action: "transfer", to: "stock" })).status, "it has it no more").toBe(409);
    letGo();
    await vi.waitFor(() => { expect(out("lia")).toEqual([plums("sales"), HELLO]); }, WAIT);
    expect(told()).toContain("is it in stock?");
    expect(told(), "a contact's conversation is not told to the other").not.toContain("LIA-SECRET");
    const [old] = await lines(bots.sales), [next] = await lines(bots.stock);
    expect((await detail(old!.id, bots.sales)).sessions).toMatchObject([{ endedAt: expect.any(Number) }]);
    expect((await detail(next!.id, bots.stock)).sessions).toMatchObject([{ endedAt: null }]);
    writes("lia", "plum price once more");
    await vi.waitFor(() => { expect(out("lia").at(-1)).toBe(plums("stock")); }, WAIT);
    expect([(await lines(bots.sales)).length, (await lines(bots.stock)).length]).toEqual([1, 1]);
  }, 240_000);

  it("is passed back by an operator alone, on record and with no name or word of theirs", async () => {
    const [line] = await lines(bots.stock), path = `/api/bots/${bots.stock}/lines/${line!.id}/transfer`;
    expect((await server.answer("POST", path, ana, {}, { to: bots.sales })).status).toBe(404);
    expect(await ok(op, "POST", path, { to: bots.sales })).toEqual({ to: "sales" });
    expect((await server.answer("POST", path, op, {}, { to: bots.sales })).status, "it is gone from there").toBe(409);
    const had = out("lia").length;
    writes("lia", "plum price with sales");
    await vi.waitFor(() => { expect(out("lia").slice(had)).toEqual([plums("sales")]); }, WAIT);
    const [first] = await lines(bots.sales);
    expect((await detail(first!.id, bots.sales)).sessions.map(({ endedAt }) => endedAt === null).sort()).toEqual([false, true]);
    const rows = audits("agents.messenger-transferred");
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toMatch(/lia|SECRET|plum/i);
    expect(server.output()).not.toMatch(/LIA-SECRET|Name of lia/);
  }, 240_000);

  it("hears from the bot that has it now what the first had handed on, and nothing from the first", async () => {
    hold();
    writes("zoe", "hold-heavy how heavy is it?");
    await turnOf("how heavy is it?");
    const asked = await fetch(`http://127.0.0.1:${server.port()}/api/internal/coordinate-bots`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ botIds: [bots.scale], message: "WEIGH-IT please", reply: "resume" }) });
    expect(asked.status, await asked.text()).toBeLessThan(300);
    expect((await tool({ action: "transfer", to: "stock" })).status).toBe(200);
    letGo();
    await vi.waitFor(() => { expect(out("zoe"), server.output().slice(-2_500)).toEqual([HELLO, "**stock**\nThe other bot found out."]); }, WAIT);
    expect(told()).toContain("Forty kilos, says the scale.");
    // Whoever operates reads what came of it as a bot's work, without the note the bot got with it.
    const read = (await Promise.all((await lines(bots.stock)).map(({ id }) => detail(id, bots.stock)))).flatMap(({ messages }) => messages);
    expect(read.filter(({ work }) => work).map(({ text }) => text)).toEqual(["Forty kilos, says the scale."]);
    expect(read.filter(({ text }) => text?.includes("had this conversation before you"))).toEqual([]);
  }, 240_000);

  it.each([["the colleague is stopped", "scale"], ["the first is stopped, and nobody reads what came of it", "sales"]] as const)("hears that what the first had handed on failed, when %s", async (_how, stopped) => {
    const who = `fay-${stopped}`;
    hold();
    writes(who, `hold-${who} how heavy is that one?`);
    await turnOf(`hold-${who}`);
    const asked = await fetch(`http://127.0.0.1:${server.port()}/api/internal/coordinate-bots`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ botIds: [bots.scale], message: `hold-weigh for ${who}`, reply: "resume" }) });
    expect(asked.status, await asked.text()).toBeLessThan(300);
    const first = token;
    await turnOf(`hold-weigh for ${who}`);
    token = first;
    expect((await tool({ action: "transfer", to: "stock" })).status).toBe(200);
    await ok(owner, "POST", "/api/turns/stop", { botIds: [bots[stopped]] });
    letGo();
    await vi.waitFor(() => { expect(out(who).at(-1), server.output().slice(-2_500)).toBe("**stock**\nIt could not be weighed."); }, WAIT);
    expect(told()).toContain("some or all of it did not get done");
    expect(out(who).filter((text) => text.includes("could not be weighed"))).toHaveLength(1);
  }, 240_000);

  it("hears once that it failed, when the server dies after it was told and before the work was marked as over", async () => {
    // The two are kept in different databases: what the second did not get to keep is told again as the server starts.
    const who = "fay-sales", failures = () => out(who).filter((text) => text.includes("could not be weighed"));
    expect(failures()).toHaveLength(1);
    let undone = 0;
    await server.restart((dataDir) => {
      const db = new DatabaseSync(join(dataDir, "runtime.db"));
      try { undone = Number(db.prepare("UPDATE assignments SET json = json_remove(json, '$.reportedAt') WHERE parent_id IS NULL AND status = 'cancelled' AND assignee_bot_id = ?").run(bots.sales).changes); }
      finally { db.close(); }
    }, "SIGKILL");
    expect(undone).toBe(1);
    const had = out("eve").length;
    writes("eve", "plum price?");
    await vi.waitFor(() => { expect(out("eve").length, server.output().slice(-2_000)).toBe(had + 1); }, WAIT);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect(failures()).toHaveLength(1);
  }, 240_000);

  it("is no longer written to once the bot was asked for no more, but for how to come back", async () => {
    hold();
    writes("rui", "hold-stop leave me alone");
    await turnOf("leave me alone");
    expect((await tool({ action: "stop_messages" })).status).toBe(200);
    expect(audits("agents.messenger-stop-asked"), "what the bot's tool did is in the audit").toHaveLength(1);
    letGo();
    await vi.waitFor(async () => { expect((await detail((await lines(bots.sales)).at(-1)!.id, bots.sales)).sessions.length).toBeGreaterThan(0); expect(out("rui")).toHaveLength(1); }, WAIT);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(out("rui")).toEqual([expect.not.stringMatching(/fake claude/)]);
  }, 240_000);

  it("is passed on by a bot with leave for nothing else, which cannot stop the messages of the whole company there", async () => {
    hold();
    writes("kim", "hold-kim plum price?");
    await turnOf("hold-kim");
    expect((await tool({ action: "transfer", to: "stock" })).status).toBe(200);
    await turnOf("introduce yourself in a few words");
    expect(await tool({ action: "stop_messages" })).toMatchObject({ status: 409, body: { error: expect.stringContaining("not authorised") } });
    expect(await tool({ action: "transfer", to: "sales" })).toMatchObject({ status: 200 });
    letGo();
    await vi.waitFor(() => { expect(out("kim").at(-1), server.output().slice(-2_000)).toBe("**sales**\nStock here, hello."); }, WAIT);
  }, 240_000);

  it("of a person's own bot asks them first, ends nothing there, and tells the summary only with their yes", async () => {
    writes("ana-phone", "secret plan ANA-PLAN", "house");
    await vi.waitFor(() => { expect(out("ana-phone")).toEqual(["**DmzBot**\nNoted the plan."]); }, WAIT);
    hold();
    writes("ana-phone", "hold-own ask the stock bot", "house");
    await turnOf("ask the stock bot");
    expect(await tool({ action: "transfer", to: "stock" })).toMatchObject({ status: 200, body: { text: expect.stringContaining("asked") } });
    letGo();
    await vi.waitFor(() => { expect(out("ana-phone").some((text) => text.includes("summary")), `${readFileSync(at("out.jsonl"), "utf8").slice(-1_500)}\n${server.output().slice(-1_500)}`).toBe(true); }, WAIT);
    expect(out("ana-phone")).not.toContain(HELLO);
    writes("ana-phone", "2", "house");
    await vi.waitFor(() => { expect(out("ana-phone").at(-1), server.output().slice(-2_000)).toBe(HELLO); }, WAIT);
    expect(told()).toContain("ask the stock bot");
    expect(told(), "she said no to the summary").not.toContain("ANA-PLAN");
    const mine = ((await ok(ana, "GET", "/api/bots")).bots as Array<{ id: string; tasks: { threadId: string; closedBy?: object }[] }>).find(({ id }) => id === own.id)!;
    expect(mine.tasks.find(({ threadId }) => threadId === own.threadId)?.closedBy).toBeUndefined();
  }, 240_000);

  it("keeps out of the other's skills what the first had read in another line", async () => {
    const people = (await ok(owner, "GET", "/api/team/people")).people as { key: string; email: string }[], keyOf = async (cookie: string) => { const { email } = (await ok(cookie, "GET", "/api/identity/me")).person; return `person:${people.find((one) => one.email === email)!.key}`; };
    await ok(owner, "PUT", `/api/bots/${bots.stock}/operators`, { operators: [await keyOf(op), await keyOf(ana)] });
    const internal = async (path: string, body?: object) => {
      const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: answer.status, body: await answer.json() as { text?: string; errorKey?: string } };
    };
    const stage = () => internal("skills/stage", { action: "create", source: "conversation", skill_md: "no skill" });
    // Only their own bot learns from them by a messenger, so it is the one that goes on. Before that, nothing of a line refuses it.
    hold();
    const threadId = ((await ok(ana, "POST", `/api/bots/${own.id}/tasks`, {})).task as { threadId: string }).threadId;
    await ok(ana, "POST", `/api/bots/${own.id}/messages`, { text: "hold-plain here", threadId });
    await turnOf("hold-plain here");
    const plain = await stage();
    expect([plain.status, plain.body.errorKey], JSON.stringify(plain.body)).toEqual([422, undefined]);
    letGo();
    // The stock bot has their conversation in the house since the test before.
    hold();
    writes("ana-phone", "hold-read what did they ask?", "house");
    await turnOf("hold-read what did they ask?");
    const [line] = await lines(bots.stock), read = await internal(`lines?action=read&line=${line!.id}`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(await tool({ action: "transfer", to: "DmzBot" })).toMatchObject({ status: 200 });
    await turnOf("introduce yourself in a few words");
    const { status, body } = await stage();
    expect([status, body.errorKey], "the mark went with the conversation").toEqual([403, "serverError.line.readAcross"]);
    letGo();
  }, 240_000);

  it("is nothing a turn of the web may do", async () => {
    hold();
    const threadId = ((await ok(ana, "POST", `/api/bots/${own.id}/tasks`, {})).task as { threadId: string }).threadId;
    await ok(ana, "POST", `/api/bots/${own.id}/messages`, { text: "hold-web here", threadId });
    await turnOf("hold-web here");
    expect(dump().mcpConfig.mcpServers.agents.env.DMZ_MESSENGER).toBeUndefined();
    expect((await tool({ action: "transfer", to: "stock" })).status).toBe(409);
    expect((await tool({ action: "stop_messages" })).status).toBe(409);
    letGo();
  }, 120_000);

  it("tells the other how the session handed over ended, once, when it had one open with them already", async () => {
    // Passing it on ends the session of who passes it. The stock bot's stays open when it is closed to outsiders for a while,
    // and the conversation goes to the one of the channel meanwhile.
    const takesOutsiders = async (strangers: boolean) => {
      const { revision, links } = await ok(owner, "GET", `/api/messengers/${channels.office}`) as { revision: number; links: { id: string; to: { bot?: string } }[] };
      const operations = [{ op: "change_link", channel: channels.office, revision, link: links.find(({ to }) => to.bot === bots.stock)!.id, strangers }];
      const { mark } = await ok(owner, "POST", "/api/studio/preview", { operations });
      await ok(owner, "POST", "/api/studio/apply", { operations, mark });
    };
    writes("ivo", "plum price? IVO-FIRST");
    await vi.waitFor(() => { expect(out("ivo"), server.output().slice(-2_000)).toEqual([plums("sales")]); }, WAIT);
    hold();
    writes("ivo", "hold-ivo is it in stock?");
    await turnOf("hold-ivo");
    expect((await tool({ action: "transfer", to: "stock" })).status).toBe(200);
    letGo();
    await vi.waitFor(() => { expect(out("ivo").at(-1), server.output().slice(-2_000)).toBe(HELLO); }, WAIT);
    const board = () => new DatabaseSync(join(dirname(server.dumpPath), WORK_LINES_DB_FILE), { readOnly: true });
    const lineOf = (thread: string) => { const db = board(); try { return String(db.prepare("SELECT line FROM sessions WHERE thread = ?").get(thread)!.line); } finally { db.close(); } };
    const newest = (bot: string) => { const db = board(); try { return String(db.prepare("SELECT s.thread FROM sessions s JOIN lines l ON l.id = s.line WHERE l.bot = ? AND l.origin = 'contact' ORDER BY s.opened_at DESC, s.rowid DESC LIMIT 1").get(bot)!.thread); } finally { db.close(); } };
    const open = newest(bots.stock);
    await takesOutsiders(false);
    writeFileSync(at("texts.json"), JSON.stringify({ [STATE_MARKER]: JSON.stringify({ goal: "Sell the papaya crate", done: [], pending: ["ring the depot"] }) }));
    try {
      writes("ivo", "plum price with sales IVO-SECOND");
      await vi.waitFor(() => { expect(out("ivo").at(-1), server.output().slice(-2_000)).toBe(plums("sales")); }, WAIT);
      const left = newest(bots.sales);
      await takesOutsiders(true);
      // It is written by a call of its own after the turn, and only then is there an end to tell.
      await vi.waitFor(() => { const db = board(); try { expect(db.prepare("SELECT stale FROM states WHERE thread = ?").get(left)).toMatchObject({ stale: 0 }); } finally { db.close(); } }, WAIT);
      await ok(op, "POST", `/api/bots/${bots.sales}/lines/${lineOf(left)}/transfer`, { to: bots.stock });
      writes("ivo", "plum price back with stock");
      await vi.waitFor(() => { expect(told(), server.output().slice(-2_000)).toContain("plum price back with stock"); expect(out("ivo").at(-1)).toBe(plums("stock")); }, WAIT);
      expect(newest(bots.stock), "in the session it had open").toBe(open);
      const first = told();
      expect(first).toContain("Another bot handed this over to you. Its session:");
      expect(first).toContain("ring the depot");
      expect(first).not.toContain("IVO-SECOND");
      const had = out("ivo").length;
      writes("ivo", "plum price one last time");
      await vi.waitFor(() => { expect(out("ivo").length).toBe(had + 1); }, WAIT);
      expect(JSON.stringify(dump().prompt)).toContain("one last time");
      expect(JSON.stringify(dump().prompt), "once").not.toContain("handed this over to you");
    } finally { rmSync(at("texts.json"), { force: true }); }
  }, 300_000);
});
