// A trigger of a group, on a real server with a fake engine and a fake Telegram (spec 2026-12-27-99, section 5; U3): its
// work runs confined, and what was said leaves every byte of the server's data at the term, or when the group is deleted.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { startTelegram, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import { holding as scan } from "./testing/data-holding.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const WAIT = { timeout: 150_000, interval: 150 };
const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`, DAY = 24 * 60 * 60_000;
const GROUP = { id: -7_005_550_123, type: "group", title: "Harbour crew" };
const EVE = { id: 7_001_234_567, is_bot: false, first_name: "Eve" }, BOT = { id: 123456789, is_bot: true, first_name: "Bot", username: "caixa_bot" };
const OUTSIDE = "zzfora7731", AGAIN = "zzdenovo4418", LATER = "zzdepois2205", ANSWER = "zzresposta9914", ASKED = "hold-trigger", FAILED = "zzfalha3317";

// A word trigger needs a group that is read whole, which the product keeps off: it is turned on in the server under test
// alone (group-whole-reads-hooks.mjs).
describe("a trigger of a group", () => {
  let folder: string, telegram: TelegramServer, server: IdentityServer, bot: string, channel: string, group: string, link: string, data = "", number = 10;
  const at = (name: string) => join(folder, name), tail = () => server.output().slice(-2_500);
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = (await server.answer(method, path, server.ownerCookie(), {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}\n${tail()}`).toBeLessThan(300);
    return answer.body;
  };
  const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };
  const now = () => Math.floor(Date.now() / 1000);
  const says = (text: string) => telegram.fake.tell({ message: { message_id: number += 1, date: now(), chat: GROUP, from: EVE, text } });
  const inGroup = () => telegram.fake.calls.filter(({ method }) => method === "sendMessage");
  const channelNow = async () => (await ok("GET", `/api/messengers/${channel}`)) as Any;
  const triggerNow = async () => (await channelNow()).links[0].triggers[0] as Any;
  const holding = (word: string) => scan(data, word);
  /** The marks of lines that may no longer speak. */
  const marks = () => { const db = new DatabaseSync(join(data, "messengers.db"), { readOnly: true }); try { return Number(db.prepare("SELECT count(*) AS n FROM trigger_lines").get()!.n); } finally { db.close(); } };
  const triggerLines = () => { const db = new DatabaseSync(join(data, "work-lines.db"), { readOnly: true }); try { return Number(db.prepare("SELECT count(*) AS n FROM lines WHERE source LIKE 'messenger-trigger:%'").get()!.n); } finally { db.close(); } };
  const dump = () => JSON.parse(readFileSync(server.dumpPath, "utf8")) as Any;
  type Internal = (path: string, body?: object) => Promise<{ status: number; body: Any }>;
  const speaking = (): Internal => {
    const token = (JSON.parse(dump().mcpConfig.mcpServers.agents.env.DMZ_GATE_UPSTREAM).env as Record<string, string>).DMZ_COMMS_TOKEN!;
    return async (path, body) => {
      const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: answer.status, body: await answer.json() as Any };
    };
  };
  /** Waits for the turn of the work, which the engine holds, and gives what its tools speak to the server with. */
  const working = async (word: string): Promise<Internal> => {
    await vi.waitFor(() => { const told = readFileSync(server.dumpPath, "utf8"); expect(told, tail()).toContain(word); expect(told).toContain(ASKED); }, WAIT);
    return speaking();
  };
  /** The same of the turn that goes on after an answer, which is told in other words. */
  const resumed = async (): Promise<Internal> => {
    await vi.waitFor(() => { expect(dump().mcpConfig.mcpServers.agents.env.DMZ_GATE_UPSTREAM, tail()).toBeTruthy(); }, WAIT);
    return speaking();
  };
  const hold = () => { rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true }); }, letGo = () => writeFileSync(at("release"), "");
  const finished = () => vi.waitFor(() => {
    const db = new DatabaseSync(join(data, "messengers.db"), { readOnly: true });
    try { expect(Number(db.prepare("SELECT count(*) AS n FROM trigger_events WHERE batch IS NOT NULL").get()!.n), tail()).toBe(0); } finally { db.close(); }
  }, WAIT);

  /** Waits until the turn told this word has answered. Only then has the engine seen that it was let go: a pending is
   * there before that, and holding again takes the release file back. */
  const replied = (word: string) => vi.waitFor(() => {
    const db = new DatabaseSync(join(data, "messages.db"), { readOnly: true });
    try { expect(Number(db.prepare("SELECT count(*) AS n FROM messages WHERE role = 'bot' AND kind = 'text' AND instr(text, ?) AND thread_id IN (SELECT thread_id FROM messages WHERE instr(json, ?))").get(ANSWER, word)!.n), tail()).toBeGreaterThan(0); } finally { db.close(); }
  }, WAIT);

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-group-trigger-"));
    writeFileSync(at("tools.json"), JSON.stringify([{ name: "save_order", inputSchema: { type: "object" } }]));
    writeFileSync(at("replies.json"), JSON.stringify({ [ASKED]: ANSWER }));
    const held = [{ name: "Bash", input: { command: "sleep" }, hold: true }];
    // The second is how the server tells the turn that goes on after an answer (mandate-wait.ts).
    writeFileSync(at("calls.json"), JSON.stringify({ [ASKED]: held, "The person responsible allowed": held }));
    telegram = await startTelegram(TOKEN, { groups: true, readsAll: true });
    server = await startIdentityServer({
      ...telegram.env, NODE_OPTIONS: `${telegram.env.NODE_OPTIONS} --import=${new URL("./testing/group-whole-reads-hooks.mjs", import.meta.url).href}`, FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    }, {
      features: { singleLine: true },
      mcpServers: { crm: { command: process.execPath, args: [fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url))], env: { FAKE_MCP_TOOLS_FILE: at("tools.json"), FAKE_MCP_CALL_FILE: at("called.json") } } },
    });
    bot = (await ok("POST", "/api/bots", { name: "sales", visibility: "everyone" })).bot.id;
    await ok("PUT", "/api/resource-grants/mcp/crm", { scope: "bots", bots: [bot] });
    await ok("PATCH", `/api/bots/${bot}`, { mcpServers: ["crm"] });
    await studio({ op: "add_channel", kind: "telegram", name: "Front", place: { at: "company" }, bot: { bot } });
    const made = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!;
    channel = made.id;
    link = made.links[0].id;
    await studio({ op: "change_link", channel, revision: made.revision, link, permissions: ["reply-direct", "groups"] });
    await ok("POST", `/api/messengers/${channel}/connect`, { revision: (await channelNow()).revision, fields: { token: TOKEN } });
    await vi.waitFor(async () => { expect(await channelNow()).toMatchObject({ state: "on" }); }, WAIT);
    telegram.fake.tell({ my_chat_member: { chat: GROUP, from: EVE, date: now(), old_chat_member: { user: BOT, status: "left" }, new_chat_member: { user: BOT, status: "administrator" } } });
    await vi.waitFor(async () => { expect((await channelNow()).groups[0], tail()).toMatchObject({ state: "pending" }); }, WAIT);
    const { id, revision } = (await channelNow()).groups[0] as Any;
    group = id;
    await studio({ op: "activate_messenger_group", group, revision, mode: "follows", bots: [bot], tools: [{ bot, connection: "crm", mark: "act" }] });
    await studio({ op: "add_trigger", link, trigger: { kind: "word", name: "Leaks", groups: [group], words: ["leak"], instructions: `${ASKED}: open an order.` } });
    const trigger = await triggerNow();
    await studio({ op: "turn_trigger", trigger: trigger.id, revision: trigger.revision, on: true, mandate: { classes: ["write"], native: "refused", outside: "refuse" } });
    await vi.waitFor(async () => { expect(await triggerNow(), tail()).toMatchObject({ state: "on" }); }, WAIT);
    // A word wakes a bot only of somebody the server knows: Eve is linked by hand, to the only person there is.
    await server.restart((dataDir) => server.database((db) => {
      data = dataDir;
      const person = String(db.prepare("SELECT id FROM people LIMIT 1").get()!.id), seal = readSeal(dataDir)!, row = randomUUID(), account = String(EVE.id);
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, 'telegram', ?, ?, ?, 'hand', ?, ?)")
        .run(row, seal.refOf("telegram", account), person, sealSender(seal, "person", row, { id: account }), person, Date.now());
    }));
    await vi.waitFor(async () => { expect(await channelNow()).toMatchObject({ state: "on" }); }, WAIT);
    const since = now();
    await vi.waitFor(() => { expect(now()).toBeGreaterThan(since); }, WAIT);
  }, 300_000);
  afterAll(async () => { letGo(); await server?.stop(); await telegram?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("works confined as a turn of the group does, doing without a card what its mandate covers", async () => {
    hold();
    const already = inGroup().length;
    says(`${OUTSIDE} there is a leak`);
    const internal = await working(OUTSIDE);
    expect(Object.keys(dump().mcpConfig.mcpServers), "no connection of its own").toEqual(["agents"]);
    expect(JSON.parse(dump().mcpConfig.mcpServers.agents.env.DMZ_GATE_UPSTREAM).env, "the tools of a trigger's work").toMatchObject({ DMZ_MESSENGER_GROUP: "trigger" });
    expect((await internal("messenger", { action: "speak", text: "On it." })).body, "it may ask to speak").not.toMatchObject({ code: "not_in_group" });
    expect(await internal("messenger", { action: "transfer" }), "and nothing else of the messenger").toMatchObject({ status: 403, body: { code: "not_in_group" } });
    for (const path of ["threads", "lines"]) expect(await internal(path), path).toMatchObject({ status: 403, body: { code: "not_in_group" } });
    expect(await internal("coordinate-bots", { botIds: [bot], message: "x" }), "nothing is handed on").toMatchObject({ status: 403, body: { code: "not_in_group" } });
    expect((await internal("group-connections", { action: "call", connection: "crm", tool: "save_order", arguments: { client: "Rui" } })).status).toBe(200);
    expect(JSON.parse(readFileSync(at("called.json"), "utf8"))).toMatchObject({ name: "save_order", arguments: { client: "Rui" } });
    letGo();
    await finished();
    expect(inGroup().slice(already), "nothing of it is said there").toEqual([]);
    expect(triggerLines()).toBe(1);
  }, 280_000);

  it("waits for who answers for it on what its mandate does not cover, and goes on confined once allowed", async () => {
    await studio({ op: "add_trigger", link, trigger: { kind: "word", name: "Floods", groups: [group], words: ["flood"], instructions: `${ASKED}: open an order.` } });
    const trigger = ((await channelNow()).links[0].triggers as Any[]).find((one) => one.name === "Floods")!;
    await studio({ op: "turn_trigger", trigger: trigger.id, revision: trigger.revision, on: true, mandate: { classes: [], native: "refused", outside: "wait" } });
    rmSync(at("called.json"), { force: true });
    hold();
    says(`${LATER} a flood`);
    const internal = await working(LATER), save = { action: "call", connection: "crm", tool: "save_order", arguments: { client: "Bia" } };
    expect(await internal("group-connections", save)).toMatchObject({ status: 200, body: { text: expect.stringContaining("who answers for this work") } });
    expect(existsSync(at("called.json")), "nothing is done before the answer").toBe(false);
    letGo();
    const pendings = async () => (await ok("GET", `/api/automations/${trigger.id}/activity`)).pendings as Any[];
    await vi.waitFor(async () => { expect(await pendings(), tail()).toHaveLength(1); }, WAIT);
    const [pending] = await pendings();
    await replied(LATER);
    hold();
    await ok("POST", `/api/automations/${trigger.id}/pendings/${pending!.id}`, { allow: true });
    const again = await resumed();
    expect(await again("coordinate-bots", { botIds: [bot], message: "x" }), "still confined").toMatchObject({ status: 403, body: { code: "not_in_group" } });
    expect((await again("group-connections", save)).status).toBe(200);
    expect(JSON.parse(readFileSync(at("called.json"), "utf8"))).toMatchObject({ name: "save_order", arguments: { client: "Bia" } });
    letGo();
    await finished();
  }, 280_000);

  it("leaves in no byte what was said, past the term, and has it all there a day before", async () => {
    for (const word of [OUTSIDE, ANSWER]) expect(holding(word), word).not.toEqual([]);
    await server.restart(() => { quote(FAILED); mark(); age(29 * DAY); });
    expect(marks()).toBeGreaterThan(0);
    for (const word of [OUTSIDE, ANSWER, FAILED]) expect(holding(word), word).not.toEqual([]);
    await server.restart(() => age(2 * DAY));
    await vi.waitFor(() => {
      for (const word of [OUTSIDE, ANSWER, FAILED]) expect(holding(word), `${word}\n${tail()}`).toEqual([]);
    }, WAIT);
    expect(triggerLines()).toBe(0);
    await vi.waitFor(() => { expect(marks(), tail()).toBe(0); }, WAIT);
  }, 280_000);

  it("goes with the group that is deleted while its channel is down, and stays on the books waiting", async () => {
    await vi.waitFor(async () => { expect(await channelNow()).toMatchObject({ state: "on" }); }, WAIT);
    hold();
    says(`${AGAIN} another leak`);
    await working(AGAIN);
    letGo();
    await finished();
    await server.restart(() => { quote(FAILED); mark(); });
    expect(marks()).toBeGreaterThan(0);
    await vi.waitFor(async () => { expect(await channelNow()).toMatchObject({ state: "on" }); }, WAIT);
    for (const word of [AGAIN, FAILED]) expect(holding(word), word).not.toEqual([]);
    // Disconnected, the leaving waits for the channel to come back; what is kept goes at once.
    await ok("POST", `/api/messengers/${channel}/disconnect`, { revision: (await channelNow()).revision });
    const { id, revision } = (await channelNow()).groups[0] as Any;
    await studio({ op: "forget_messenger_group", group: id, revision });
    await vi.waitFor(() => { expect([...holding(AGAIN), ...holding(FAILED)], tail()).toEqual([]); }, WAIT);
    expect(triggerLines()).toBe(0);
    await vi.waitFor(() => { expect(marks(), tail()).toBe(0); }, WAIT);
    expect(await triggerNow()).toMatchObject({ state: "waiting", groups: [] });
    expect(existsSync(at("called.json"))).toBe(true);
  }, 280_000);

  /** With the server off: as if the work of each line had seen more than its group may, which confined work rarely does. */
  function mark(): void {
    const lines = new DatabaseSync(join(data, "work-lines.db"), { readOnly: true }), db = new DatabaseSync(join(data, "messengers.db"));
    try { for (const row of lines.prepare("SELECT id FROM lines WHERE source LIKE 'messenger-trigger:%'").all()) db.prepare("INSERT INTO trigger_lines (line, saw, at) VALUES (?, 'engine', 0) ON CONFLICT DO NOTHING").run(String(row.id)); }
    finally { lines.close(); db.close(); }
  }

  /** With the server off: as if the engine had quoted the group in why each run of a trigger failed. */
  function quote(words: string): void {
    const file = join(data, "routines.json"), saved = JSON.parse(readFileSync(file, "utf8")) as { runs: Any[] };
    // Of the conversations still there: what went with one is not written again.
    const lines = new DatabaseSync(join(data, "work-lines.db"), { readOnly: true });
    const there = new Set(lines.prepare("SELECT thread FROM sessions").all().map((row) => row.thread));
    lines.close();
    const theirs = saved.runs.filter((run) => String(run.batchRef).startsWith("mt_") && there.has(run.threadId));
    expect(theirs).not.toEqual([]);
    for (const run of theirs) run.error = words;
    writeFileSync(file, JSON.stringify(saved));
  }
  /** With the server off: everything it keeps of the group gets this much older. */
  function age(by: number): void {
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
