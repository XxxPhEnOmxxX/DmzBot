// The three examples of a bot that writes first (spec 2026-12-27-97), side by side on a real server with a fake engine and
// the simulated service: an order (workshop), an automation (laboratory) and the bot's own (condominium). Then "stop" across
// them, the server killed on the way out, and what all of it left on the disk.
//
// "Stop" by who asks and how it started. Here: a contact × automation and × the bot's own (what it owed them stays stopped
// on the board, `asked-to-stop`), and another channel of the same
// service. Proven elsewhere: a contact × order (messenger-order.e2e, "closes what was open with whom asks for no more");
// what waited in the queue and the operator's day (messengers/stop.test); a linked person, the phrases and someone's own
// channel apart (messengers/blocks.test); the contact deleted and the backup put back (blocks.test, restored.test); a block
// in Telegram (drivers/telegram.test).
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { MESSENGERS_DB_FILE } from "./messengers/db.ts";
import { serverLine } from "./server-lines.ts";
import { demandFiles } from "./testing/demand-files.ts";
import { type FakeConnectedApps, startFakeConnectedApps } from "./testing/fake-connected-apps.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
type Bot = { id: string; threadId: string };
type Sent = { channel: string; conversation: string; text: string };
type Who = { id: string; name: string; phone: string };
const WAIT = { timeout: 90_000, interval: 150 };
const RUI: Who = { id: "rui", name: "Ruivaldo Quintela", phone: "+5527999990101" }, BIA: Who = { id: "bia", name: "Bianca Sarmento", phone: "+5527999990102" };
const VERA: Who = { id: "vera", name: "Veridiana Lobato", phone: "+5527999990103" }, CAU: Who = { id: "cau", name: "Cauby Peixoto", phone: "+5527999990104" };
const SECRET = "CAIO-SECRET", PART = "Did the gearbox part arrive?", REPORT = "Your lab report is ready.", UMBRELLA = "IT-TURNED-UP";

describe("a bot that writes first, by the three ways at once", () => {
  let apps: FakeConnectedApps, folder: string, server: IdentityServer, boss: string, caio: string;
  let lab: Bot, porter: Bot, mine: Bot, routine = "", token = "";
  const channels = { Office: "", Front: "", Mine: "" };
  const at = (name: string) => join(folder, name), log = () => server.output().slice(-2_000);
  const out = (to?: Who): Sent[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : []).map((line) => JSON.parse(line) as Sent).filter(({ conversation }) => !to || conversation === to.id);
  const ok = async (method: string, path: string, body?: unknown, cookie = boss): Promise<Any> => {
    const answer = (await server.answer(method, path, cookie, {}, body)) as { status: number; body: Any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const studio = async (operation: object, cookie = boss) => {
    const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }, cookie);
    return await ok("POST", "/api/studio/apply", { operations: [operation], mark }, cookie);
  };
  const change = async (channel: string, more: object, cookie = boss) => {
    const { revision, links } = await ok("GET", `/api/messengers/${channel}`, undefined, cookie) as { revision: number; links: { id: string }[] };
    await studio({ op: "change_link", channel, revision, link: links[0]!.id, ...more }, cookie);
  };
  const writes = (channel: string, from: Who, text: string) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: from.id, kind: "direct" }, from, text } })}\n`);
  const reachable = (channel: string, who: Who) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, knows: { phone: who.phone, id: who.id, conversation: who.id } })}\n`);
  const env = () => (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } }).mcpConfig.mcpServers.agents.env;
  const lines = async (bot: Bot, cookie = boss) => (await ok("GET", `/api/threads/${bot.threadId}/messages?limit=100`, undefined, cookie)).messages as Any[];
  const started = async (begin: () => Promise<unknown>, mark: string) => {
    rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true });
    await begin();
    await vi.waitFor(() => { expect(existsSync(server.dumpPath) ? readFileSync(server.dumpPath, "utf8") : "", log()).toContain(mark); }, WAIT);
    token = env().DMZ_COMMS_TOKEN!;
  };
  const end = async (bot: Bot, cookie = boss) => { writeFileSync(at("release"), ""); await vi.waitFor(async () => { expect((await ok("GET", "/api/bots", undefined, cookie)).bots.find(({ id }: Bot) => id === bot.id).busy).toBeFalsy(); }, WAIT); };
  const internal = async (path: string, body: object, bearer = token) => {
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: answer.status, body: await answer.json() as Any };
  };
  const tool = (who: Who, text: string, matter: string, more: object = {}) => internal("write-first", { to: who.phone, text, matter, ...more });
  /** A person's order, up to their yes; `yes` returns once the server took it, or died on it. */
  const order = async (bot: Bot, cookie: string, who: Who, text: string, matter: string) => {
    await started(() => ok("POST", `/api/bots/${bot.id}/messages`, { text: `hold- ask ${who.phone}, ${SECRET}`, threadId: bot.threadId, sendId: randomUUID() }, cookie), who.phone);
    let answer = await tool(who, text, matter);
    // Their own bot asks once how to introduce itself.
    if (String(answer.body.error).includes("profile.introduction")) answer = await tool(who, text, matter);
    await end(bot, cookie);
    const card = (await lines(bot, cookie)).filter(({ card: one }) => one?.startRequest && !one.answered).at(-1);
    return { answer, yes: () => server.answer("POST", `/api/threads/${bot.threadId}/respond`, cookie, {}, { requestId: card!.card.requestId, behavior: "answer", message: serverLine("en", "server.messengers.orderDealt") }).catch(() => undefined) };
  };
  /** A run of the laboratory's routine: it reads its app, then writes. */
  const round = async (mark: string, work: () => Promise<void>) => {
    await started(() => ok("POST", `/api/routines/${routine}/run`), "tell who has a report");
    const bridge = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: { composio: { env: Record<string, string> } } } }).mcpConfig.mcpServers.composio.env.DMZ_CONNECTOR_TOKEN!;
    await internal("connectors/mcp", { jsonrpc: "2.0", id: mark, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: "GOOGLESHEETS_BATCH_GET", arguments: {} }] } } }, bridge);
    try { await work(); } finally { await end(lab); }
  };
  const kept = (query: string) => { const db = new DatabaseSync(join(dirname(server.dumpPath), MESSENGERS_DB_FILE), { readOnly: true }); try { return db.prepare(query).all() as Any[]; } finally { db.close(); } };
  const audited = (event: string) => server.database((db) => db.prepare("SELECT * FROM audit WHERE event = ?").all(event)) as Any[];

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-messenger-starts-"));
    writeFileSync(at("calls.json"), JSON.stringify(Object.fromEntries(["hold-", "could not go on"].map((mark) => [mark, [{ name: "Bash", input: { command: "sleep" }, hold: true }]]))));
    writeFileSync(at("replies.json"), JSON.stringify({ "lost my umbrella": "If it turns up I will tell you.", "Umbrella found": UMBRELLA }));
    // Noon where the server is: nobody outside is written to at night by an automation or by the bot itself.
    const ahead = 12 - new Date().getUTCHours();
    apps = await startFakeConnectedApps();
    server = await startIdentityServer({
      ...apps.env, TZ: `Etc/GMT${ahead > 0 ? "-" : "+"}${Math.abs(ahead)}`, FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"),
      FAKE_CLAUDE_VERSION: "2.1.284", NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    }, { features: { singleLine: true } });
    boss = server.ownerCookie();
    caio = server.cookieFor(["bots.create", "bots.manage", "connections.own"]);
    lab = (await ok("POST", "/api/bots", { name: "lab", visibility: "everyone" })).bot;
    porter = (await ok("POST", "/api/bots", { name: "porter", visibility: "everyone" })).bot;
    mine = (await ok("GET", "/api/bots", undefined, caio)).bots.find((one: Any) => one.defaultBot);
    const open = async (name: keyof typeof channels, place: object, bot: Bot, cookie = boss) => {
      await studio({ op: "add_channel", kind: "simulated", name, place, bot: { bot: bot.id } }, cookie);
      const made = (await ok("GET", "/api/messengers", undefined, cookie)).channels.find((one: Any) => one.name === name) as { id: string };
      channels[name] = made.id;
      await ok("POST", `/api/messengers/${made.id}/connect`, { revision: (await ok("GET", `/api/messengers/${made.id}`, undefined, cookie)).revision, fields: {} }, cookie);
      await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${made.id}`, undefined, cookie)).state).toBe("on"); }, WAIT);
    };
    await open("Office", { at: "company" }, lab);
    await open("Front", { at: "company" }, porter);
    await open("Mine", { at: "bot", id: mine.id }, mine, caio);
    await change(channels.Office, { permissions: ["reply-direct", "write-contact"], start: { ways: ["order", "automation"], orders: "users", perDay: 20 } });
    await change(channels.Front, { permissions: ["reply-direct", "write-contact"], start: { ways: ["order", "own"], orders: "users", perDay: 20 } });
    await change(channels.Mine, { permissions: ["reply-direct", "write-contact"] }, caio);
    // The condominium's channel takes visitors nobody knows.
    await server.restart(() => server.database((db) => {
      const by = String(db.prepare("SELECT id FROM people WHERE email = 'owner@example.test'").get()!.id), messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: (id) => ({ name: id, owner: null, own: false }), ownBotOf: () => null, gaps: () => ({}) });
      messengers.changeLink(by, channels.Front, messengers.channel(channels.Front)!.revision, messengers.linksOf(channels.Front)[0]!.id, { strangers: true, mandate: { classes: ["write"], native: "refused", outside: "wait" } });
    }));
    reachable(channels.Mine, RUI); reachable(channels.Office, BIA); reachable(channels.Office, CAU); reachable(channels.Front, BIA);

    routine = (await ok("POST", "/api/routines", { name: "Reports", botId: lab.id, prompt: "hold- tell who has a report", schedule: { type: "once", at: Date.now() + 86_400_000 }, enabled: true })).routine.id;
    apps.connected.googlesheets = true;
    apps.catalog.googlesheets = [{ slug: "GOOGLESHEETS_BATCH_GET", tags: ["readOnlyHint"] }];
    await ok("PUT", "/api/resource-grants/app/googlesheets", { scope: "bots", bots: [lab.id] });
    await ok("PUT", `/api/automations/${routine}/mandate`, { classes: ["send-pay", "write"], native: "refused", outside: "refuse", overrides: [{ tool: "GOOGLESHEETS_BATCH_GET", server: "composio", cls: "read" }], writeOutside: { to: "patients", reason: "they left their number", source: { kind: "tool", server: "composio", tool: "GOOGLESHEETS_BATCH_GET" }, perDay: 15, defaultCountry: "55" } });
    apps.answers.GOOGLESHEETS_BATCH_GET = { values: [[BIA.name, BIA.phone], [CAU.name, CAU.phone]] };
  }, 300_000);
  afterAll(async () => { await server?.stop(); await apps?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("workshop: a person has their own bot ask someone, and the answer comes back to them alone", async () => {
    const asked = await order(mine, caio, RUI, PART, "The part");
    expect(asked.answer.status, JSON.stringify(asked.answer.body)).toBe(200);
    expect(out()).toEqual([]);
    await asked.yes();
    await vi.waitFor(() => { expect(out(RUI), log()).toHaveLength(1); }, WAIT);
    expect(out(RUI)[0]).toMatchObject({ channel: channels.Mine, text: expect.stringContaining(PART) });
    expect(out(RUI)[0]!.text).not.toContain(SECRET);
  }, 240_000);

  it("laboratory: a routine tells each patient of the sheet, with no card, while the other matter stays open", async () => {
    await round("first", async () => {
      expect(await tool(BIA, REPORT, "Report")).toMatchObject({ status: 200 });
      expect(await tool(CAU, `${REPORT} Come by the desk.`, "Report")).toMatchObject({ status: 200 });
      await vi.waitFor(() => { expect([out(BIA).length, out(CAU).length], log()).toEqual([1, 1]); }, WAIT);
    });
    expect([...new Set([...out(BIA), ...out(CAU)].map(({ channel }) => channel))]).toEqual([channels.Office]);
    expect((await lines(lab)).filter(({ card }) => card?.startRequest)).toEqual([]);
  }, 240_000);

  it("condominium: the bot promises a visitor, and writes to them once when what it waited for came", async () => {
    writes(channels.Front, VERA, "I lost my umbrella at the door");
    await vi.waitFor(() => { expect(out(VERA).map(({ text }) => text), log()).toEqual([expect.stringContaining("If it turns up I will tell you.")]); }, WAIT);
    const files = demandFiles(server);
    await vi.waitFor(() => { expect(files.demands().every(({ status }) => status === "done")).toBe(true); }, WAIT);
    const like = files.demands().findLast(({ requester }) => requester.kind !== "person")!;
    await server.restart(() => { files.owe(like, 0, { title: "Umbrella found", quote: "", need: "", owes: "bot", status: "waiting", reason: "depends", askedAt: null }); });
    await vi.waitFor(() => { expect(out(VERA), log()).toHaveLength(2); }, WAIT);
    expect(out(VERA)[1]).toMatchObject({ channel: channels.Front, text: expect.stringContaining(UMBRELLA) });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(out(VERA)).toHaveLength(2);
    expect(kept("SELECT way FROM starts ORDER BY rowid").map(({ way }) => way)).toEqual(["order", "automation", "automation", "own"]);

    // With the three of them open, what the first one answers is still of its own matter, and of nobody else's.
    writes(channels.Mine, RUI, "hold- it arrived");
    await started(async () => {}, "it arrived");
    token = (JSON.parse(env().DMZ_GATE_UPSTREAM!) as { env: Record<string, string> }).env.DMZ_COMMS_TOKEN!;
    const told = readFileSync(server.dumpPath, "utf8");
    for (const other of [REPORT, UMBRELLA, BIA.phone, VERA.phone]) expect(told).not.toContain(other);
    expect(await internal("messenger", { action: "report", text: "The gearbox part arrived.", quote: "it arrived" })).toMatchObject({ status: 200 });
    writeFileSync(at("release"), "");
    await vi.waitFor(async () => { expect(JSON.stringify(await lines(mine, caio)), log()).toContain("The gearbox part arrived."); }, WAIT);
    expect(JSON.stringify([await lines(lab), await lines(porter)])).not.toContain("gearbox");
  }, 300_000);

  it("a patient says stop: the routine writes to them no more, nor anyone by another number, also after a restart, until they return", async () => {
    const had = () => out(BIA).filter(({ text }) => text.includes("Your report")).length;
    writes(channels.Office, BIA, "parar");
    await vi.waitFor(() => { expect(audited("agents.messenger-stop-asked"), log()).toHaveLength(1); }, WAIT);
    await vi.waitFor(() => { expect(kept("SELECT why FROM matters WHERE why = 'stopped'")).toHaveLength(1); }, WAIT);
    // Who answers for the routine reads it where its run wrote.
    const runs = (await ok("GET", "/api/routines")).runs as { threadId: string }[];
    const notices = (await Promise.all(runs.map(({ threadId }) => lines({ id: lab.id, threadId })))).flat().flatMap(({ tool: one }) => (one?.name.startsWith("notice: ") ? [one.name] : []));
    expect(notices).toContain(`notice: ${serverLine("en", "server.messengers.orderStopped", { title: "Report" })}`);
    await server.restart();
    const before = had();
    await round("stopped", async () => {
      expect((await tool(BIA, "Your report changed again.", "Report")).status).toBeGreaterThanOrEqual(400);
    });
    // The same company on the same service, by its other number and another bot.
    const other = await order(porter, boss, BIA, "Are you coming again?", "Door");
    await other.yes();
    await vi.waitFor(async () => { expect((await lines(porter)).map(({ tool: one }) => one?.name), log()).toContain(`notice: ${serverLine("en", "server.messengers.orderAsked")}`); }, WAIT);
    expect(had()).toBe(before);

    writes(channels.Office, BIA, "voltar");
    await vi.waitFor(() => { expect(audited("agents.messenger-stop-returned"), log()).toHaveLength(1); }, WAIT);
    await round("returned", async () => {
      expect(await tool(BIA, "Your report is here again.", "Report again")).toMatchObject({ status: 200 });
      await vi.waitFor(() => { expect(had(), log()).toBe(before + 1); }, WAIT);
    });
  }, 300_000);

  it("a visitor says stop: what the bot still owes them does not leave, also once it is due", async () => {
    const files = demandFiles(server), like = files.demands().findLast(({ title }) => title === "Umbrella found")!;
    let owed = "";
    await server.restart(() => { owed = files.owe(like, 0, { title: "Umbrella found", quote: "", need: "", owes: "bot", status: "waiting", reason: "depends", askedAt: null, nextCheckAt: Date.now() + 86_400_000 }); });
    const had = out(VERA).filter(({ text }) => text.includes(UMBRELLA)).length, starts = kept("SELECT id FROM starts").length;
    // The condominium's group has a bot that reaches a person: what the porter cannot go on with goes up to it.
    const desk = (await ok("POST", "/api/bots", { name: "desk", visibility: "everyone" })).bot as Bot;
    const unit = (await ok("POST", "/api/org/units", { name: "Gate" })).unit.id as string, bossId = server.database((db) => String(db.prepare("SELECT id FROM people WHERE email = 'owner@example.test'").get()!.id));
    await ok("PUT", `/api/org/units/${unit}/people/${bossId}`, { role: "responsible" });
    for (const { id } of [porter, desk]) await ok("PUT", `/api/bots/${id}/unit`, { unitId: unit });
    server.database((db) => { db.prepare("INSERT INTO org_unit_work (unit_id, resource_bot_id, resource_person_id, pick, types) VALUES (?, ?, ?, 'load', '[]')").run(unit, desk.id, bossId); });
    writes(channels.Front, VERA, "parar");
    await vi.waitFor(() => { expect(audited("agents.messenger-stop-asked"), log()).toHaveLength(2); }, WAIT);
    await server.restart(() => { files.due(owed); });
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    expect([out(VERA).filter(({ text }) => text.includes(UMBRELLA)).length, kept("SELECT id FROM starts").length]).toEqual([had, starts]);
    // What the bot owed them did not die quietly: it is stopped, for who answers for it to settle another way.
    const stopped = () => files.demands().filter(({ title }) => title === "Umbrella found");
    expect(stopped().map(({ status, reason }) => [status, reason])).toEqual([["stalled", "asked-to-stop"], ["stalled", "asked-to-stop"]]);
    // It went up once for each, saying so; the bot woken for it reaches the person by no way of its own.
    const up = () => files.demands().filter(({ raised }) => raised?.bot === porter.id);
    expect(up().map(({ owner: bot, raised }) => [bot, raised!.cause])).toEqual([[desk.id, "asked-to-stop"], [desk.id, "asked-to-stop"]]);
    const sent = out(VERA).length;
    await started(() => server.restart(() => { for (const { id } of up()) files.due(id); }), "nobody is to write to them");
    expect((await tool(VERA, "We are still looking.", "Umbrella")).status).toBeGreaterThanOrEqual(400);
    writeFileSync(at("release"), "");
    // Nor by what its person orders from there.
    reachable(channels.Office, VERA);
    const again = await order(lab, boss, VERA, "Your umbrella is here.", "Umbrella again");
    await again.yes();
    await vi.waitFor(async () => { expect((await lines(lab)).map(({ tool: one }) => one?.name).filter((name) => name === `notice: ${serverLine("en", "server.messengers.orderAsked")}`), log()).toHaveLength(1); }, WAIT);
    await server.restart(() => { for (const { id } of up()) files.due(id); });
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    expect([out(VERA).length, up().length]).toEqual([sent, 2]);
    expect(stopped().map(({ status, reason }) => [status, reason])).toEqual([["stalled", "asked-to-stop"], ["stalled", "asked-to-stop"]]);
    // Its board says who asked only to who operates the bot, and reads that conversation.
    const card = async () => (await ok("GET", `/api/demands/${owed}`)).demand as Any;
    const who = (await card()).who;
    const { email } = (await ok("GET", "/api/identity/me")).person as { email: string };
    const key = ((await ok("GET", "/api/team/people")).people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
    await ok("PUT", `/api/bots/${porter.id}/operators`, { operators: [`person:${key}`] });
    expect([who, (await card()).who]).toEqual([undefined, VERA.name]);
    // Deleting the contact takes it too.
    await ok("DELETE", `/api/messengers/${channels.Front}/contacts/${kept("SELECT contact FROM starts WHERE way = 'own'")[0]!.contact}`);
    expect(stopped()).toEqual([]);
  }, 240_000);

  it.each([
    { step: "recorded, and not in the queue", write: "INSERT INTO outbox", when: "before", sent: 0, words: "Is the blue crate at the dock?" },
    { step: "in the queue, and not kept whole", write: "INSERT INTO outbox", when: "after", sent: 0, words: "Did the painter finish the gate?" },
    { step: "about to leave", write: "SET state = 'sending'", when: "before", sent: 1, words: "Will the truck come on Friday?" },
    { step: "leaving", write: "SET state = 'sending'", when: "after", sent: 0, words: "Has the invoice been signed yet?" },
    { step: "gone, and not known to be", write: "UPDATE outbox SET state = ?, why = ?", when: "before", sent: 1, words: "Can you open the warehouse early?" },
  ])("the server killed with a start $step: never twice, never without its line in the audit", async ({ step, write, when, sent, words }) => {
    const who = { id: `fallen-${randomUUID()}`, name: "Fallen", phone: `+55279888${String(Math.floor(Math.random() * 1e5)).padStart(5, "0")}` };
    reachable(channels.Office, who);
    const asked = await order(lab, boss, who, words, step);
    expect(asked.answer.status, JSON.stringify(asked.answer.body)).toBe(200);
    const recorded = audited("agents.messenger-started").length;
    writeFileSync(at("die.json"), JSON.stringify({ write, when }));
    await asked.yes();
    await vi.waitFor(async () => { await expect(server.call("GET", "/api/health")).rejects.toThrow(); }, WAIT);
    rmSync(at("die.json"));
    await server.restart();
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    // The service is the process's own: what it was given before the fall is gone with it, so what is counted is after.
    await vi.waitFor(() => { expect(out(who).length, `${step}\n${log()}`).toBe(sent); }, WAIT);
    expect(audited("agents.messenger-started").length, step).toBe(recorded + 1);
    expect(kept("SELECT id FROM starts WHERE contact IS NOT NULL AND out IS NOT NULL AND out NOT IN (SELECT id FROM outbox)"), step).toEqual([]);
  }, 300_000);

  it("leaves no number, name or word of any of them in the databases, the log, the audit or the backup", async () => {
    // Left out: the line the log writes of every turn starts with what was typed, here a number a person gave their own
    // bot. It is not of this change; 2026-12-31-04 takes the words out of that line.
    const asked = /^\[dmz-turn\] bot=\S+ text="hold- ask /;
    const backup = await ok("POST", "/api/teams/export", { format: "backup" }), audit = await ok("GET", "/api/identity/audit?limit=100"), data = dirname(server.dumpPath);
    const places = new Map<string, Buffer>([["the log", Buffer.from(server.output().split("\n").filter((line) => !asked.test(line)).join("\n"))], ["the backup", Buffer.from(JSON.stringify(backup))], ["the audit", Buffer.from(JSON.stringify(audit))]]);
    for (const entry of readdirSync(data, { recursive: true, withFileTypes: true })) if (entry.isFile()) places.set(join(entry.parentPath, entry.name).slice(data.length + 1), readFileSync(join(entry.parentPath, entry.name)));
    const holding = (mark: string) => [...places].filter(([, bytes]) => bytes.includes(mark)).map(([name]) => name);
    expect(places.has(MESSENGERS_DB_FILE)).toBe(true);
    expect(holding(PART).length, "it looks where things are").toBeGreaterThan(0);
    const closed = [...places.keys()].filter((name) => /^(the log|the audit|messengers\.db|identity\.db)/.test(name));
    for (const mark of [...[RUI, BIA, VERA, CAU].flatMap(({ phone, name }) => [phone.slice(1), name]), PART, REPORT, UMBRELLA, SECRET]) expect(holding(mark).filter((name) => closed.includes(name)), mark).toEqual([]);
  }, 120_000);
});
