// What the group's examples of the triggers of the channels share (2026-12-27-99): the services a group lives in, each a
// fake, and a server of its own for each example, with the group modes that read everything on in the server under test
// alone (group-whole-reads-hooks.mjs).
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ROUTINE_RETRY_MS } from "../routine-recovery.ts";
import { readSeal } from "../messengers/seal.ts";
import { sealSender } from "../messengers/sender.ts";
import type { FakePerson } from "../messengers/testing/fake-whatsapp.ts";
import { startTelegram, type TelegramServer } from "../messengers/testing/telegram-server.ts";
import { startWhatsApp } from "../messengers/testing/whatsapp-qr-server.ts";
import { oggBytes } from "./audio-fixtures.ts";
import { holding } from "./data-holding.ts";
import { startIdentityServer, type IdentityServer } from "./identity-server.ts";

type Any = Record<string, any>;
export const WAIT = { timeout: ROUTINE_RETRY_MS + 60_000, interval: 150 };
const QUIET = 1_500;
export const quiet = () => new Promise((resolve) => setTimeout(resolve, QUIET));

const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`;
/** The people of the examples, by their account in the service. */
export const RESIDENT = 7_001_234_501, STUDENTS = [7_001_234_511, 7_001_234_512, 7_001_234_513, 7_001_234_514];
export const NAMES = ["Zzana", "Zzbruno", "Zzcaio", "Zzduda"];
export const LATE = 7_001_234_515, LATE_NAME = "Zzelisa", AGAIN_WELCOME = "zzoutravez7702";
/** What the server answers the tool that speaks in the group. */
export const SENT = { status: 200, body: { text: expect.stringContaining("Sent to the group") } };
export const FELL = "zzcaiu9127", LEAK = "zzvazamento302", SAID = "zzapartamento7741", WELCOME = "zzboasvindas1204", HELD = "hold-example";

/** The service a group lives in: how its news come to the server, and what the bot said there. */
export interface Service {
  env: Record<string, string>;
  /** What the channel is added and connected with. */
  kind: "simulated" | "telegram" | "whatsapp-qr";
  /** Where this service's accounts are the same person, and how it names one of ours. */
  space(channel: string): string;
  account(from: number): string;
  fields: Record<string, string>;
  /** What the person connecting accepts, and what they do once the server is connecting. */
  accept?: true;
  pairs?(answered: (method: string, path: string) => Promise<any>, channel: string): Promise<void>;
  /** Whether the news of someone coming in says their name. */
  named: boolean;
  /** Before it connects: whose account it is, which a trigger must know to fire. */
  connects(channel: string): void;
  added(channel: string): void;
  says(channel: string, from: number, text: string): void;
  enters(channel: string, user: number, name: string): void;
  said(): string[];
  close(): Promise<void>;
  /** Of a service with voice notes: one said in the group, which the voice service would write down as `words`; how many
   * it was asked to write down; and whether the server has taken the note. */
  voice?: { says(from: number, words: string, where?: "direct"): Promise<string>; asked(): number; taken(id: string): boolean };
  /** Of a service that can be taken down: out for long, or signed out by the service, and back. */
  falls?(how: "out" | "signed-out"): void;
  back?(): void;
}

export async function simulatedService(dir: string): Promise<Service> {
  const say = (channel: string, news: object) => { appendFileSync(join(dir, "in.jsonl"), `${JSON.stringify({ channel, news: { id: randomUUID(), at: Date.now(), conversation: { id: "g1", kind: "group", name: "Crew" }, ...news } })}\n`); };
  return {
    env: { NODE_OPTIONS: `--import=${new URL("./simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: dir },
    kind: "simulated", space: () => "simulated", account: String, fields: {}, named: true,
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

export async function telegramService(): Promise<Service> {
  const telegram: TelegramServer = await startTelegram(TOKEN, { groups: true, readsAll: true });
  const chat = { id: -7_005_550_123, type: "group", title: "Crew" }, bot = { id: 123456789, is_bot: true, first_name: "Bot", username: "caixa_bot" };
  let number = 10;
  const now = () => Math.floor(Date.now() / 1000);
  const message = (from: object, more: object) => telegram.fake.tell({ message: { message_id: number += 1, date: now(), chat, from, ...more } });
  const person = (id: number, first_name: string) => ({ id, is_bot: false, first_name });
  return {
    env: telegram.env, kind: "telegram", space: () => "telegram", account: String, fields: { token: TOKEN }, named: true,
    connects: () => {},
    added: () => telegram.fake.tell({ my_chat_member: { chat, from: person(RESIDENT, "Resident"), date: now(), old_chat_member: { user: bot, status: "left" }, new_chat_member: { user: bot, status: "administrator" } } }),
    says: (_channel, from, text) => message(person(from, "Resident"), { text }),
    enters: (_channel, user, name) => message(person(user, name), { new_chat_members: [person(user, name)] }),
    said: () => telegram.fake.calls.filter(({ method }) => method === "sendMessage").map((call) => String((call.params as Any).text ?? "")),
    close: () => telegram.close(),
  };
}

const GROUP = "120363000000000001@g.us", ADMIN = "90000000000077@lid";
const lidOf = (user: number) => `9${user}`.padEnd(14, "0"), phoneOf = (user: number) => `55119${String(user).slice(-8)}`;

/** WhatsApp by QR code, over a fake WhatsApp: the connection is in no server's registry yet (messengers/registry.ts). */
export async function whatsappService(): Promise<Service> {
  const { fake, env, close } = await startWhatsApp({ groups: true });
  const people = new Map<number, FakePerson>();
  const person = (user: number, name: string) => people.get(user) ?? people.set(user, fake.person(phoneOf(user), lidOf(user), name)).get(user)!;
  const heard: string[] = [];
  let asked = 0;
  const transcriber = createServer((req, res) => { req.resume(); req.on("end", () => { asked += 1; res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ text: heard.shift() ?? "" })); }); });
  await new Promise<void>((resolve) => { transcriber.listen(0, "127.0.0.1", resolve); });
  const soon = new URL("./outage-soon-hooks.mjs", import.meta.url).href;
  return {
    voice: {
      says: async (from, words, where) => {
        heard.push(words);
        const who = person(from, "Resident"), note = { audioMessage: { ...fake.files.keep(oggBytes(1), "audio", { mimetype: "audio/ogg; codecs=opus" }), ptt: true, seconds: 1 } }, how = { attrs: { type: "media" } };
        return where ? await who.write(note, undefined, how) : await who.writeIn(GROUP, note, undefined, how);
      },
      asked: () => asked,
      taken: (id) => fake.confirmations.some((one) => one.id === id),
    },
    falls: (how) => { fake.refuseLogins(how === "out" ? 500 : 401); fake.drop(); },
    back: () => fake.refuseLogins(null),
    env: { ...env, NODE_OPTIONS: `${env.NODE_OPTIONS} --import=${soon}`, DMZ_FISH_AUDIO_API: `http://127.0.0.1:${(transcriber.address() as AddressInfo).port}`, DMZ_FISH_AUDIO_API_KEY: "fish-synthetic" },
    kind: "whatsapp-qr", space: (channel) => `whatsapp-qr/${channel}`, account: (from) => lidOf(from), fields: {}, accept: true, named: false,
    connects: () => {},
    pairs: async (answered, channel) => {
      let qr = "";
      await vi.waitFor(async () => { const { step } = await answered("GET", `/api/messengers/${channel}/pairing`); expect(step?.show).toBe("qr"); qr = String(step.value); }, WAIT);
      expect(fake.scan(qr, { phone: "5511900000001", lid: "90000000000001" })).toBe(true);
    },
    added: () => {
      const resident = person(RESIDENT, "Resident");
      fake.group(GROUP, [resident.lid], "Crew");
      fake.addAccount(GROUP, ADMIN);
    },
    says: (_channel, from, text) => { void person(from, "Resident").writeIn(GROUP, text); },
    enters: (_channel, user, name) => { fake.addMember(GROUP, person(user, name).lid, ADMIN, { phone_number: `${phoneOf(user)}@s.whatsapp.net` }); },
    said: () => fake.sent.filter(({ to }) => to === GROUP).map((one) => one.text),
    close: async () => { transcriber.close(); await close(); },
  };
}

/** Inside a describe: a server and a service for each of its examples, and what they are driven with. */
export function groupStage(start: (dir: string) => Promise<Service>) {
  let dir: string, service: Service, server: IdentityServer, bot: string, dataDir = "";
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
    writeFileSync(file("calls.json"), JSON.stringify({ [HELD]: [{ name: "Bash", input: { command: "sleep" }, hold: true }], [FELL]: [{ server: "condo", name: "open_occurrence", input: { where: FELL } }] }));
    const hooks = new URL("./group-whole-reads-hooks.mjs", import.meta.url).href;
    server = await startIdentityServer({
      ...service.env, NODE_OPTIONS: `${service.env.NODE_OPTIONS} --import=${hooks}`, FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MARKERS_LATEST: "1",
      FAKE_CLAUDE_TOOL_CALLS_FILE: file("calls.json"), FAKE_CLAUDE_RELEASE: file("release"),
    }, {
      features: { singleLine: true },
      mcpServers: { condo: { command: process.execPath, args: [fileURLToPath(new URL("./fake-mcp-server.ts", import.meta.url))], env: { FAKE_MCP_TOOLS_FILE: file("tools.json"), FAKE_MCP_CALL_FILE: file("called.json") } } },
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

  async function group(mode: "follows" | "acts", mark: "act" | "read-act", more: string[] = []) {
    const channels = async () => (await answered("GET", "/api/messengers")).channels as Any[];
    await apply({ op: "add_channel", kind: service.kind, name: "Front", place: { at: "company" }, bot: { bot } });
    const made = (await channels()).find((one) => one.name === "Front")!, id = made.id as string;
    const read = async () => (await answered("GET", `/api/messengers/${id}`)) as Any;
    await apply({ op: "change_link", channel: id, revision: made.revision, link: made.links[0].id, permissions: ["reply-direct", "groups", ...more] });
    service.connects(id);
    await quiet();
    await answered("POST", `/api/messengers/${id}/connect`, { revision: (await read()).revision, fields: service.fields, ...(service.accept ? { accept: true } : {}) });
    await service.pairs?.(answered, id);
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
  const hold = () => { rmSync(file("release"), { force: true }); rmSync(server.dumpPath, { force: true }); };
  const works = () => { const db = new DatabaseSync(join(dataDir, "work-lines.db"), { readOnly: true }); try { return Number(db.prepare("SELECT count(*) AS n FROM sessions WHERE line IN (SELECT id FROM lines WHERE source LIKE 'messenger-trigger:%')").get()!.n); } finally { db.close(); } };

  /** A word wakes a bot only of somebody the server knows: the resident is linked by hand, to the only person there is.
   * Ends with the channel on again, in a second later than the one its trigger was turned on in. */
  async function known(of: { id: string; read(): Promise<Any> }) {
    await server.restart((folder) => server.database((db) => {
      dataDir = folder;
      const person = String(db.prepare("SELECT id FROM people LIMIT 1").get()!.id), seal = readSeal(folder)!, row = randomUUID(), account = service.account(RESIDENT);
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
        .run(row, service.space(of.id), seal.refOf(service.space(of.id), account), person, sealSender(seal, "person", row, { id: account }), person, Date.now());
    }));
    await vi.waitFor(async () => { expect(await of.read()).toMatchObject({ state: "on" }); }, WAIT);
    const since = Math.floor(Date.now() / 1000);
    await vi.waitFor(() => { expect(Math.floor(Date.now() / 1000)).toBeGreaterThan(since); }, WAIT);
  }

  return {
    get server() { return server; }, get service() { return service; }, get bot() { return bot; }, get dataDir() { return dataDir; }, set dataDir(folder: string) { dataDir = folder; },
    file, tail, answered, apply, calls, group, known, working, over, hold, works, leavesNothing,
  };
}

/** The building's word and the course's new people, on whatever service the stage is of. */
export function wordAndNewcomers(stage: ReturnType<typeof groupStage>) {
  it("registers the leak a linked resident wrote of, by what was allowed, and writes nothing in the group", async () => {
    const { service, group, hold, working, calls, over, works, leavesNothing } = stage;
    const building = await group("follows", "act");
    await building.on({ kind: "word", name: "Leaks", groups: [building.group], words: [LEAK], instructions: `${HELD}: register the occurrence.` }, ["write", "send-pay"]);
    await stage.known(building);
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
    const { server, service, group, hold, working, calls, over, works, tail, leavesNothing } = stage;
    const course = await group("acts", "read-act");
    await course.on({ kind: "newcomer", name: "Arrivals", groups: [course.group], instructions: `${HELD}: put them on the sheet and welcome them.` }, ["write", "send-pay"]);
    await server.restart((folder) => { stage.dataDir = folder; });
    await vi.waitFor(async () => { expect(await course.read()).toMatchObject({ state: "on" }); }, WAIT);
    hold();
    STUDENTS.forEach((user, at) => service.enters(course.id, user, NAMES[at]!));
    // Who comes in is joined for two minutes before the work.
    const joined = { ...WAIT, timeout: WAIT.timeout + 2 * 60_000 };
    // A service that tells of someone coming in without a name: the bot is told so of each.
    const told = (names: readonly string[]) => (service.named ? names : names.map((_, at) => `member ${at + 1} joined, with no name`));
    const work = await working(told(NAMES), joined);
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
    const next = await working(service.named ? [LATE_NAME] : ["member 5 joined, with no name"], joined);
    await sheet(next, LATE_NAME);
    expect(await next.internal("messenger", { action: "speak", text: AGAIN_WELCOME })).toMatchObject(SENT);
    await over();
    await vi.waitFor(() => { expect(service.said().filter((text) => text.includes(AGAIN_WELCOME)), tail()).toHaveLength(1); }, joined);
    expect(works()).toBe(2);
    await leavesNothing(course, service.named ? [...NAMES, LATE_NAME] : []);
  }, 900_000);
}
