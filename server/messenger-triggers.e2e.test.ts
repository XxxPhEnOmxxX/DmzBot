// The examples of the triggers of the channels, from end to end (2026-12-27-99), on a real server with a fake engine. The
// shop's: the channel is out, who looks after it hears as always, and the bot on call opens a task by what it was told and
// was allowed; with the server killed at each write on the way there, it is still one work. The building's and the course's:
// a word and new people in a group, on the simulated service and on a fake Telegram, with the group modes that the product
// keeps off turned on in the server under test alone (group-whole-reads-hooks.mjs).
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { LineDetail } from "../shared/work-lines.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { startTelegram, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import { ROUTINE_RETRY_MS } from "./routine-recovery.ts";
import { holding } from "./testing/data-holding.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const WAIT = { timeout: ROUTINE_RETRY_MS + 60_000, interval: 150 }, QUIET = 1_500;
const folder = mkdtempSync(join(tmpdir(), "dmz-triggers-")), at = (name: string) => join(folder, name);
const TOLD = "zzplantao5521", OPENED = "zzchamado8830";
let server: IdentityServer, bot: string;

const api = async (method: string, path: string, body?: unknown) => (await server.answer(method, path, server.ownerCookie(), {}, body)) as { status: number; body: any };
const ok = async (method: string, path: string, body?: unknown) => { const answer = await api(method, path, body); expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}\n${server.output().slice(-2_000)}`).toBeLessThan(300); return answer.body; };
const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };
const quiet = () => new Promise((resolve) => setTimeout(resolve, QUIET));

/** A channel of its own with a trigger for when it is out, on. */
async function shop(name: string) {
  await studio({ op: "add_channel", kind: "simulated", name, place: { at: "company" }, bot: { bot } });
  const read = async () => ((await ok("GET", "/api/messengers")).channels as Any[]).find((one) => one.name === name)!;
  const made = await read(), id = made.id as string;
  await ok("POST", `/api/messengers/${id}/connect`, { revision: made.revision, fields: {} });
  const called = `${name} fell`, instructions = `${TOLD} ${name}: open a task.`;
  await studio({ op: "add_trigger", link: made.links[0].id, trigger: { kind: "down", name: called, instructions } });
  const trigger = async () => (await read()).links[0].triggers[0] as Any;
  const { id: one, revision } = await trigger();
  await studio({ op: "turn_trigger", trigger: one, revision, on: true, mandate: { classes: ["write"], native: "refused", outside: "refuse" } });
  await vi.waitFor(async () => { expect((await trigger()).state).toBe("on"); }, WAIT);
  const say = (more: object) => { appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel: id, ...more })}\n`); };
  // The service has it once somebody wrote.
  say({ news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "x", kind: "direct" }, from: { id: "x" }, text: "hi" } });
  await quiet();
  return { instructions, trigger, falls: () => { say({ refuse: "signed-out" }); }, lines: async () => ((await ok("GET", `/api/bots/${bot}/lines`)).lines as Any[]).filter((line) => line.label === called) };
}

/** What who looks after the channel was told of it being out. */
const notices = async (name: string) => ((await ok("GET", "/api/inbox")).rows as { text: string }[]).filter(({ text }) => text.includes(`the channel ${name} was ended by the service`)).length;

/** The one work of this channel's trigger, once it is over: one line, one conversation, told once. */
async function worked(one: Awaited<ReturnType<typeof shop>>, step = "") {
  await vi.waitFor(async () => {
    const [line, ...others] = await one.lines();
    expect(line, `${step}\n${server.output().slice(-2_000)}`).toBeDefined();
    expect(others).toEqual([]);
    expect(((await ok("GET", `/api/bots/${bot}/lines/${line!.id}`)) as LineDetail).sessions[0]?.outcome, step).toBe("done");
  }, WAIT);
  await quiet();
  const lines = await one.lines();
  const { sessions, messages } = (await ok("GET", `/api/bots/${bot}/lines/${lines[0]!.id}`)) as LineDetail;
  expect([lines.length, sessions.length], step).toEqual([1, 1]);
  expect(messages.filter(({ role, text }) => role === "user" && text?.includes(one.instructions)), step).toHaveLength(1);
}

describe("the shop's number that is out", () => {
  beforeAll(async () => {
    writeFileSync(at("tools.json"), JSON.stringify([{ name: "open_task", inputSchema: { type: "object" } }]));
    writeFileSync(at("calls.json"), JSON.stringify({ [TOLD]: [{ server: "crm", name: "open_task", input: { title: OPENED } }] }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href} --import=${new URL("./testing/day-clock-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder, DMZ_TEST_DAYS: folder, FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"),
    }, {
      features: { singleLine: true },
      mcpServers: { crm: { command: process.execPath, args: [fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url))], env: { FAKE_MCP_TOOLS_FILE: at("tools.json"), FAKE_MCP_CALL_FILE: at("called.json") } } },
    });
    server.ownerCookie();
    bot = (await ok("POST", "/api/bots", { name: "Desk", visibility: "everyone" })).bot.id;
    await ok("PUT", "/api/resource-grants/mcp/crm", { scope: "bots", bots: [bot] });
    await ok("PATCH", `/api/bots/${bot}`, { mcpServers: ["crm"] });
    await ok("PUT", `/api/bots/${bot}/operators`, { operators: [`person:${(await ok("GET", "/api/team/people")).people[0].key}`] });
  }, 180_000);
  afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("tells who looks after it as always, and the bot on call opens the task, by what was allowed", async () => {
    const one = await shop("Counter");
    one.falls();
    await worked(one);
    expect(JSON.parse(readFileSync(at("called.json"), "utf8"))).toMatchObject({ name: "open_task", arguments: { title: OPENED } });
    expect(await notices("Counter")).toBe(1);
    // What it was told to do is in its conversation, and in no log or audit.
    expect(server.output()).not.toContain(TOLD);
    expect(JSON.stringify((await ok("GET", "/api/identity/audit?limit=100")))).not.toContain(TOLD);
  }, 200_000);

  it.each([
    { name: "Kept", step: "before the outage is written down", write: "INSERT INTO trigger_outages", when: "before" },
    { name: "Waits", step: "with what wakes it half written", write: "INSERT INTO trigger_events", when: "after" },
    { name: "Queued", step: "with its run in the queue and not noted", write: "UPDATE trigger_events SET run", when: "before" },
    { name: "Noted", step: "with its run noted", write: "UPDATE trigger_events SET run", when: "after" },
    { name: "Read", step: "as its work reads what it is about", write: "SET sealed = NULL WHERE batch", when: "before" },
    { name: "Ending", step: "with its work over and not noted", write: "SET sealed = NULL, batch = NULL, run = NULL WHERE batch IN", when: "before" },
    { name: "Ended", step: "with its work just noted as over", write: "SET sealed = NULL, batch = NULL, run = NULL WHERE batch IN", when: "after" },
  ])("works once, with the server killed $step", async ({ name, step, write, when }) => {
    const one = await shop(name);
    writeFileSync(at("die.json"), JSON.stringify({ write, when }));
    one.falls();
    await vi.waitFor(async () => { await expect(server.call("GET", "/api/health")).rejects.toThrow(); }, WAIT);
    rmSync(at("die.json"));
    await server.restart();
    expect(existsSync(at("die.json"))).toBe(false);
    await worked(one, step);
    expect(await notices(name), step).toBe(1);
    // Nor does another start say it again, or wake the bot for the same outage.
    await server.restart();
    await quiet();
    await worked(one, step);
    expect(await notices(name), step).toBe(1);
  }, 300_000);

  // The inbox does not repeat a notice for as long as it keeps it, which is thirty days. After that only what is written
  // down of the outage keeps a start of the server from saying the same one again. The clock of the server is moved, so this
  // is the last of the shop's.
  it("does not say it again after its notice has left the inbox, more than thirty days on", async () => {
    const long = await shop("Longstanding"), other = await shop("Newcomer");
    long.falls();
    await worked(long);
    let data = "";
    await server.restart((folder) => { data = folder; });
    const told = () => (JSON.parse(readFileSync(join(data, "person-inbox.json"), "utf8")).items as { text: string }[]).filter(({ text }) => text.includes("the channel Longstanding was ended by the service")).length;
    expect(told()).toBe(1);
    writeFileSync(at("days"), "31");
    await server.restart();
    // Another notice is what makes the inbox drop the old one.
    other.falls();
    await vi.waitFor(() => { expect(told(), server.output().slice(-2_000)).toBe(0); }, WAIT);
    await server.restart();
    // A start says it some seconds after the server answers.
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    expect(told()).toBe(0);
  }, 300_000);
});

const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`;
/** The people of the examples, by their account in the service. */
const RESIDENT = 7_001_234_501, STUDENTS = [7_001_234_511, 7_001_234_512, 7_001_234_513, 7_001_234_514];
const NAMES = ["Zzana", "Zzbruno", "Zzcaio", "Zzduda"];
const LATE = 7_001_234_515, LATE_NAME = "Zzelisa", AGAIN_WELCOME = "zzoutravez7702";
/** What the server answers the tool that speaks in the group. */
const SENT = { status: 200, body: { text: expect.stringContaining("Sent to the group") } };
const LEAK = "zzvazamento302", SAID = "zzapartamento7741", WELCOME = "zzboasvindas1204", HELD = "hold-example";

/** The service a group lives in: how its news come to the server, and what the bot said there. */
interface Service {
  env: Record<string, string>;
  /** What the channel is added and connected with. */
  kind: "simulated" | "telegram";
  space: string;
  fields: Record<string, string>;
  /** Before it connects: whose account it is, which a trigger must know to fire. */
  connects(channel: string): void;
  added(channel: string): void;
  says(channel: string, from: number, text: string): void;
  enters(channel: string, user: number, name: string): void;
  said(): string[];
  close(): Promise<void>;
}

async function simulatedService(dir: string): Promise<Service> {
  const say = (channel: string, news: object) => { appendFileSync(join(dir, "in.jsonl"), `${JSON.stringify({ channel, news: { id: randomUUID(), at: Date.now(), conversation: { id: "g1", kind: "group", name: "Crew" }, ...news } })}\n`); };
  return {
    env: { NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: dir },
    kind: "simulated", space: "simulated", fields: {},
    connects: (channel) => { appendFileSync(join(dir, "in.jsonl"), `${JSON.stringify({ channel, be: "the-account" })}\n`); },
    // The bot is put in the group, and the service says what it may do there.
    added: (channel) => {
      say(channel, { is: "joined", bot: true, from: { id: "admin" } });
      say(channel, { is: "group", reads: "all", writes: true, from: { id: "admin" } });
    },
    says: (channel, from, text) => say(channel, { is: "message", from: { id: String(from), name: "Resident" }, text }),
    enters: (channel, user, name) => say(channel, { is: "joined", bot: false, from: { id: String(user), name } }),
    said: () => existsSync(join(dir, "out.jsonl")) ? readFileSync(join(dir, "out.jsonl"), "utf8").split("\n").filter(Boolean).map((line) => (JSON.parse(line) as Any).text as string) : [],
    close: async () => {},
  };
}

async function telegramService(): Promise<Service> {
  const telegram: TelegramServer = await startTelegram(TOKEN, { groups: true, readsAll: true });
  const chat = { id: -7_005_550_123, type: "group", title: "Crew" }, bot = { id: 123456789, is_bot: true, first_name: "Bot", username: "caixa_bot" };
  let number = 10;
  const now = () => Math.floor(Date.now() / 1000);
  const message = (from: object, more: object) => telegram.fake.tell({ message: { message_id: number += 1, date: now(), chat, from, ...more } });
  const person = (id: number, first_name: string) => ({ id, is_bot: false, first_name });
  return {
    env: telegram.env, kind: "telegram", space: "telegram", fields: { token: TOKEN },
    connects: () => {},
    added: () => telegram.fake.tell({ my_chat_member: { chat, from: person(RESIDENT, "Resident"), date: now(), old_chat_member: { user: bot, status: "left" }, new_chat_member: { user: bot, status: "administrator" } } }),
    says: (_channel, from, text) => message(person(from, "Resident"), { text }),
    enters: (_channel, user, name) => message(person(user, name), { new_chat_members: [person(user, name)] }),
    said: () => telegram.fake.calls.filter(({ method }) => method === "sendMessage").map((call) => String((call.params as Any).text ?? "")),
    close: () => telegram.close(),
  };
}

describe.each([
  { service: "the simulated service", start: simulatedService },
  { service: "a fake Telegram", start: telegramService },
])("the examples of a group, on $service", ({ start }) => {
  let dir: string, service: Service, server: IdentityServer, bot: string;
  const file = (name: string) => join(dir, name), tail = () => server.output().slice(-2_500);
  const answered = async (method: string, path: string, body?: unknown) => {
    const answer = (await server.answer(method, path, server.ownerCookie(), {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}\n${tail()}`).toBeLessThan(300);
    return answer.body;
  };
  const apply = async (operation: object) => { const { mark } = await answered("POST", "/api/studio/preview", { operations: [operation] }); await answered("POST", "/api/studio/apply", { operations: [operation], mark }); };
  const calls = () => existsSync(file("called.json")) ? JSON.parse(readFileSync(file("called.json"), "utf8")) as Any : null;

  // Each example has its own server and service: a group of a service is of one channel.
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "dmz-triggers-group-"));
    service = await start(dir);
    writeFileSync(file("tools.json"), JSON.stringify([
      { name: "open_occurrence", inputSchema: { type: "object" } },
      { name: "add_attendance", inputSchema: { type: "object" } },
    ]));
    writeFileSync(file("calls.json"), JSON.stringify({ [HELD]: [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    const hooks = new URL("./testing/group-whole-reads-hooks.mjs", import.meta.url).href;
    server = await startIdentityServer({
      ...service.env, NODE_OPTIONS: `${service.env.NODE_OPTIONS} --import=${hooks}`, FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MARKERS_LATEST: "1",
      FAKE_CLAUDE_TOOL_CALLS_FILE: file("calls.json"), FAKE_CLAUDE_RELEASE: file("release"),
    }, {
      features: { singleLine: true },
      mcpServers: { condo: { command: process.execPath, args: [fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url))], env: { FAKE_MCP_TOOLS_FILE: file("tools.json"), FAKE_MCP_CALL_FILE: file("called.json") } } },
    });
    bot = (await answered("POST", "/api/bots", { name: "Keeper", visibility: "everyone" })).bot.id;
    await answered("PUT", "/api/resource-grants/mcp/condo", { scope: "bots", bots: [bot] });
    await answered("PATCH", `/api/bots/${bot}`, { mcpServers: ["condo"] });
  }, 300_000);
  afterEach(async () => {
    if (dir) writeFileSync(file("release"), "");
    await server?.stop(); await service?.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /** A channel of this service with the bot in one group of it, active in that mode, with what the group marks. */
  /** What people wrote and are called is in no log or audit, and leaves every byte when the group is deleted. */
  async function leavesNothing(of: Awaited<ReturnType<typeof group>>, words: readonly string[]) {
    const audit = JSON.stringify((await answered("GET", "/api/identity/audit?limit=100")));
    for (const word of words) {
      expect(server.output(), word).not.toContain(word);
      expect(audit, word).not.toContain(word);
      // It was there to find: the scan sees what it looks for.
      expect(holding(dataDir, word), word).not.toEqual([]);
    }
    const { revision } = (await of.read()).groups[0] as Any;
    await apply({ op: "forget_messenger_group", group: of.group, revision });
    await vi.waitFor(() => { for (const word of words) expect(holding(dataDir, word), `${word}\n${tail()}`).toEqual([]); }, WAIT);
  }

  async function group(mode: "follows" | "acts", mark: "act" | "read-act") {
    const channels = async () => (await answered("GET", "/api/messengers")).channels as Any[];
    await apply({ op: "add_channel", kind: service.kind, name: "Front", place: { at: "company" }, bot: { bot } });
    const made = (await channels()).find((one) => one.name === "Front")!, id = made.id as string;
    const read = async () => (await answered("GET", `/api/messengers/${id}`)) as Any;
    await apply({ op: "change_link", channel: id, revision: made.revision, link: made.links[0].id, permissions: ["reply-direct", "groups"] });
    service.connects(id);
    await quiet();
    await answered("POST", `/api/messengers/${id}/connect`, { revision: (await read()).revision, fields: service.fields });
    await vi.waitFor(async () => { expect(await read(), tail()).toMatchObject({ state: "on" }); }, WAIT);
    service.added(id);
    await vi.waitFor(async () => { expect((await read()).groups[0], tail()).toMatchObject({ state: "pending" }); }, WAIT);
    await quiet();
    const { id: group, revision } = (await read()).groups[0] as Any;
    await apply({ op: "activate_messenger_group", group, revision, mode, bots: [bot], tools: [{ bot, connection: "condo", mark }] });
    // A mode that reads everything reads only once the group was told.
    await vi.waitFor(() => { expect(service.said(), tail()).not.toEqual([]); }, WAIT);
    await quiet();
    const on = async (trigger: object, classes: string[]) => {
      await apply({ op: "add_trigger", link: made.links[0].id, trigger });
      const { id: one, revision: at } = ((await read()).links[0].triggers as Any[])[0]!;
      await apply({ op: "turn_trigger", trigger: one, revision: at, on: true, mandate: { classes, native: "refused", outside: "refuse" } });
      await vi.waitFor(async () => { expect((await read()).links[0].triggers[0], tail()).toMatchObject({ state: "on" }); }, WAIT);
    };
    return { id, group: group as string, read, on };
  }

  /** The turn of the work, held by the engine once it was told all of `words`: what it was told, and its tools. */
  async function working(words: readonly string[], wait = WAIT) {
    await vi.waitFor(() => { const told = existsSync(server.dumpPath) ? readFileSync(server.dumpPath, "utf8") : ""; for (const word of [HELD, ...words]) expect(told, tail()).toContain(word); }, wait);
    const told = readFileSync(server.dumpPath, "utf8");
    const token = (JSON.parse((JSON.parse(told) as Any).mcpConfig.mcpServers.agents.env.DMZ_GATE_UPSTREAM).env as Record<string, string>).DMZ_COMMS_TOKEN!;
    const internal = async (path: string, body: object) => {
      const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: answer.status, body: await answer.json() as Any };
    };
    return { told, internal };
  }
  /** Lets the turn end, and waits for the work to be over. */
  async function over() {
    writeFileSync(file("release"), "");
    await vi.waitFor(() => {
      const db = new DatabaseSync(join(dataDir, "messengers.db"), { readOnly: true });
      try { expect(Number(db.prepare("SELECT count(*) AS n FROM trigger_events WHERE batch IS NOT NULL").get()!.n), tail()).toBe(0); } finally { db.close(); }
    }, WAIT);
  }
  let dataDir = "";
  const hold = () => { rmSync(file("release"), { force: true }); rmSync(server.dumpPath, { force: true }); };
  const works = () => { const db = new DatabaseSync(join(dataDir, "work-lines.db"), { readOnly: true }); try { return Number(db.prepare("SELECT count(*) AS n FROM sessions WHERE line IN (SELECT id FROM lines WHERE source LIKE 'messenger-trigger:%')").get()!.n); } finally { db.close(); } };

  it("registers the leak a linked resident wrote of, by what was allowed, and writes nothing in the group", async () => {
    const building = await group("follows", "act");
    await building.on({ kind: "word", name: "Leaks", groups: [building.group], words: [LEAK], instructions: `${HELD}: register the occurrence.` }, ["write", "send-pay"]);
    // A word wakes a bot only of somebody the server knows: the resident is linked by hand, to the only person there is.
    await server.restart((folder) => server.database((db) => {
      dataDir = folder;
      const person = String(db.prepare("SELECT id FROM people LIMIT 1").get()!.id), seal = readSeal(folder)!, row = randomUUID(), account = String(RESIDENT);
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
        .run(row, service.space, seal.refOf(service.space, account), person, sealSender(seal, "person", row, { id: account }), person, Date.now());
    }));
    await vi.waitFor(async () => { expect(await building.read()).toMatchObject({ state: "on" }); }, WAIT);
    const since = Math.floor(Date.now() / 1000);
    await vi.waitFor(() => { expect(Math.floor(Date.now() / 1000)).toBeGreaterThan(since); }, WAIT);
    hold();
    const introduced = service.said().length;
    service.says(building.id, RESIDENT, `${LEAK} in flat 302, ${SAID}`);
    const work = await working([SAID]);
    expect((await work.internal("group-connections", { action: "call", connection: "condo", tool: "open_occurrence", arguments: { where: "302" } })).status).toBe(200);
    expect(calls()).toMatchObject({ name: "open_occurrence", arguments: { where: "302" } });
    expect(await work.internal("messenger", { action: "speak", text: "On it." }), "the group is only followed, whatever the mandate lets it send").toMatchObject({ status: 409, body: { error: expect.stringContaining("may not speak first") } });
    await over();
    expect(service.said().slice(introduced), "nothing of it is said there").toEqual([]);
    expect(works()).toBe(1);
    // The word itself stays: it is the trigger of who answers for it.
    await leavesNothing(building, [SAID]);
  }, 280_000);

  it("puts the four who came in within a minute on the sheet by one work, and welcomes them once", async () => {
    const course = await group("acts", "read-act");
    await course.on({ kind: "newcomer", name: "Arrivals", groups: [course.group], instructions: `${HELD}: put them on the sheet and welcome them.` }, ["write", "send-pay"]);
    await server.restart((folder) => { dataDir = folder; });
    await vi.waitFor(async () => { expect(await course.read()).toMatchObject({ state: "on" }); }, WAIT);
    hold();
    STUDENTS.forEach((user, at) => service.enters(course.id, user, NAMES[at]!));
    // Who comes in is joined for two minutes before the work.
    const joined = { ...WAIT, timeout: WAIT.timeout + 2 * 60_000 };
    const work = await working(NAMES, joined);
    const sheet = async (tools: Awaited<ReturnType<typeof working>>, name: string) => expect((await tools.internal("group-connections", { action: "call", connection: "condo", tool: "add_attendance", arguments: { name } })).status).toBe(200);
    for (const name of NAMES) await sheet(work, name);
    expect(calls()).toMatchObject({ name: "add_attendance" });
    // Writing where the group's marks let it takes nothing from what it may say there.
    expect(await work.internal("messenger", { action: "speak", text: WELCOME })).toMatchObject(SENT);
    await over();
    await vi.waitFor(() => { expect(service.said().filter((text) => text.includes(WELCOME)), tail()).toHaveLength(1); }, joined);
    expect(works()).toBe(1);
    // Nor from the next work of the same line.
    hold();
    service.enters(course.id, LATE, LATE_NAME);
    const next = await working([LATE_NAME], joined);
    await sheet(next, LATE_NAME);
    expect(await next.internal("messenger", { action: "speak", text: AGAIN_WELCOME })).toMatchObject(SENT);
    await over();
    await vi.waitFor(() => { expect(service.said().filter((text) => text.includes(AGAIN_WELCOME)), tail()).toHaveLength(1); }, joined);
    expect(works()).toBe(2);
    await leavesNothing(course, [...NAMES, LATE_NAME]);
  }, 900_000);

  // The simulated service alone kills the server at a write (die.json).
  if (start === simulatedService) it("works once for each thing said, with the server killed at each write on the way of a group's work", async () => {
    const building = await group("follows", "act");
    await building.on({ kind: "word", name: "Leaks", groups: [building.group], words: [LEAK], perPerson: 20, instructions: "zzqueda: register the occurrence." }, ["write"]);
    await server.restart((folder) => server.database((db) => {
      dataDir = folder;
      const person = String(db.prepare("SELECT id FROM people LIMIT 1").get()!.id), seal = readSeal(folder)!, row = randomUUID(), account = String(RESIDENT);
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
        .run(row, service.space, seal.refOf(service.space, account), person, sealSender(seal, "person", row, { id: account }), person, Date.now());
    }));
    await vi.waitFor(async () => { expect(await building.read()).toMatchObject({ state: "on" }); }, WAIT);
    const since = Math.floor(Date.now() / 1000);
    await vi.waitFor(() => { expect(Math.floor(Date.now() / 1000)).toBeGreaterThan(since); }, WAIT);

    const read = <T,>(name: string, work: (db: DatabaseSync) => T): T => { const db = new DatabaseSync(join(dataDir, name), { readOnly: true }); try { return work(db); } finally { db.close(); } };
    const told = (word: string) => read("messages.db", (db) => Number(db.prepare("SELECT count(*) AS n FROM messages WHERE role = 'user' AND instr(text, ?)").get(word)!.n));
    const ends = () => read("work-lines.db", (db) => db.prepare("SELECT outcome FROM sessions WHERE line IN (SELECT id FROM lines WHERE source LIKE 'messenger-trigger:%')").all().map((row) => row.outcome));
    const waiting = () => read("messengers.db", (db) => Number(db.prepare("SELECT count(*) AS n FROM trigger_events WHERE batch IS NOT NULL OR sealed IS NOT NULL").get()!.n));
    // What is said is joined for a minute before the work.
    const long = { ...WAIT, timeout: WAIT.timeout + 60_000 };
    const points = [
      { step: "with what wakes it half written", write: "INSERT INTO trigger_events", when: "after" },
      { step: "with its run in the queue and not noted", write: "UPDATE trigger_events SET run", when: "before" },
      { step: "with its run noted", write: "UPDATE trigger_events SET run", when: "after" },
      { step: "as its work reads what it is about", write: "SET sealed = NULL WHERE batch", when: "before" },
      { step: "with its work over and not noted", write: "SET sealed = NULL, batch = NULL, run = NULL WHERE batch IN", when: "before" },
      { step: "with its work just noted as over", write: "SET sealed = NULL, batch = NULL, run = NULL WHERE batch IN", when: "after" },
    ];
    for (const [at, { step, write, when }] of points.entries()) {
      const word = `zzponto${at}x${write.length}`, done = Array.from({ length: at + 1 }, () => "done");
      writeFileSync(file("die.json"), JSON.stringify({ write, when }));
      service.says(building.id, RESIDENT, `${LEAK} ${word}`);
      await vi.waitFor(async () => { await expect(server.call("GET", "/api/health"), step).rejects.toThrow(); }, long);
      rmSync(file("die.json"));
      await server.restart();
      const once = () => { expect([told(word), ends(), waiting()], `${step}\n${tail()}`).toEqual([1, done, 0]); };
      await vi.waitFor(once, long);
      // Nor does another start, with the service saying it all again, make another work of it.
      await server.restart();
      await quiet();
      await vi.waitFor(once, WAIT);
    }
  }, 1_800_000);
});
