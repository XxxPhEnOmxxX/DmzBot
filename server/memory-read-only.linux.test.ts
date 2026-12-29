// The whole server with its bots in real boxes (Linux with an unprivileged bubblewrap): what a turn's shell can do to the
// memory it reads, by who asked for the turn (2026-12-22-01). Where it skips is for testing/real-box.ts to say.
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ROOM_TURN_SAVES } from "./room-memory.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { realBox } from "./testing/real-box.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const box = realBox(import.meta.url);

/** Run by the engine in every turn: tries to add a line to each memory its box shows, then says in the turn's own folder
 * when its engine started, what it could do and whether it read the bot's common notes. The folder is the bot's own in a room, and the conversation's in a private chat. */
const SHELL = `r=unseen; for d in ../*--room-* ../../../workspaces/*--member-* ../../../workspaces/*--subject-*; do [ -d "$d" ] || continue; r=read-only
  echo "- by shell" >> "$d/MEMORY.md" && r=written; mkdir -p "$d/memory" && echo note > "$d/memory/by-shell.md" || r="$r,no-topic"; done; grep -qs common-herring ./MEMORY.md ../../../workspaces/*/MEMORY.md && c=common || c=none; echo "$c" >> common.txt; cut -d" " -f22 /proc/$PPID/stat >> engines.txt; echo "$r" >> turns.txt`;
/** In the box a Claude runs on a token the server keeps (2026-12-14-27), never on a sign-in file. */
const holdToken = async (server: IdentityServer) => {
  const saved = await server.answer("PUT", "/api/instances/claude/credential", server.ownerCookie(), {}, { secret: "fixture-claude-token" });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
};
const NOTICE = "The files in this conversation's memory are read-only in this turn";

describe.skipIf(box.skip)(`a room's memory by file, in real boxes (${box.title})`, () => {
  let server: IdentityServer;
  beforeAll(async () => {
    server = await startIdentityServer({
      // The fixture's PATH is only the folder of this Node, which on a CI runner has no bubblewrap.
      PATH: [dirname(process.execPath), dirname(box.tools().bwrap)].join(delimiter),
      DMZ_BOT_BOX: "required", FAKE_CLAUDE_RUN_BASH: "1", FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: SHELL }, ok: true }]),
      // In the turn's folder, the one place both the box and this test reach.
      FAKE_CLAUDE_DUMP: "dump.json",
      // A room keeps its engine between turns only on a Claude Code that resumes strictly.
      FAKE_CLAUDE_VERSION: "2.1.270",
      // Not in the data folder, which a box hides: the engine reads its launch files there.
      TMPDIR: tmpdir(), TMP: tmpdir(), TEMP: tmpdir(),
    });
    expect(server.output(), "the server's own box started").toContain("bot box: on");
    await holdToken(server);
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  const send = async (cookie: string, method: string, path: string, body?: unknown) => {
    const result = await server.answer(method, path, cookie, {}, body);
    expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
    return result.body as Record<string, any>;
  };
  const read = (path: string) => { try { return readFileSync(path, "utf8"); } catch { return ""; } };

  it("is written only in turns of who manages bots, turn after turn, and the others are told", async () => {
    const owner = server.ownerCookie(), ana = server.cookieFor([]);
    const { bot } = await send(owner, "POST", "/api/bots", withOnly({ name: "Finance", visibility: "everyone" }, "files"));
    const { group } = await send(owner, "POST", "/api/groups", { name: "Office", memberIds: [bot.id] });
    const folder = join(dirname(server.dumpPath), "workspaces", bot.id);
    const turns = () => read(join(folder, "turns.txt")).split("\n").filter(Boolean);
    const seen: [string, boolean][] = [];
    for (const cookie of [ana, owner, ana, ana, owner]) {
      const before = turns().length;
      await send(cookie, "POST", `/api/groups/${group.id}/messages`, { text: "@Finance go on.", sendId: randomUUID() });
      await expect.poll(() => turns().length, { timeout: 60_000, message: server.output().slice(-2_000) }).toBe(before + 1);
      seen.push([turns().at(-1)!, read(join(folder, "dump.json")).includes(NOTICE)]);
      await new Promise((resolve) => setTimeout(resolve, 1_500)); // the turn ends before the next one
    }
    // The person changing starts the engine again, as before; the same person asking twice never does.
    const engines = read(join(folder, "engines.txt")).split("\n").filter(Boolean);
    expect(engines.map((at, turn) => at === engines[turn - 1])).toEqual([false, false, false, true, false]);
    expect(seen).toEqual([["read-only,no-topic", true], ["written", false], ["read-only,no-topic", true], ["read-only,no-topic", true], ["written", false]]);
    expect(read(join(`${folder}--room-${group.id}`, "MEMORY.md")).match(/by shell/g)).toHaveLength(2);
  }, 300_000);

  it("stays written in a person's own conversation", async () => {
    const ana = server.cookieFor([]), owner = server.ownerCookie();
    const { bot } = await send(owner, "POST", "/api/bots", withOnly({ name: "Helper", visibility: "everyone" }, "files"));
    const { task } = await send(ana, "POST", `/api/bots/${bot.id}/tasks`, {});
    await send(ana, "POST", `/api/bots/${bot.id}/messages`, { text: "Go on.", threadId: task.threadId, sendId: randomUUID() });
    const folder = join(dirname(server.dumpPath), "task-workspaces", bot.id, task.threadId);
    await expect.poll(() => read(join(folder, "turns.txt")), { timeout: 60_000 }).toBe("written\n");
    expect(read(join(folder, "dump.json"))).not.toContain(NOTICE);
  }, 120_000);

  it("is neither shown nor told once the bot's memory is off, from the next turn on and with one engine start", async () => {
    const ana = server.cookieFor([]), owner = server.ownerCookie();
    const { bot } = await send(owner, "POST", "/api/bots", withOnly({ name: "Notes", visibility: "everyone" }, "files"));
    const common = join(dirname(server.dumpPath), "workspaces", bot.id);
    mkdirSync(common, { recursive: true });
    writeFileSync(join(common, "MEMORY.md"), "- common-herring\n");
    const { task } = await send(ana, "POST", `/api/bots/${bot.id}/tasks`, {});
    const folder = join(dirname(server.dumpPath), "task-workspaces", bot.id, task.threadId);
    const lines = (name: string) => read(join(folder, name)).split("\n").filter(Boolean);
    const told: boolean[][] = [], own = join(dirname(server.dumpPath), "workspaces");
    for (const off of [false, false, true, false]) {
      if (off) await send(owner, "PATCH", `/api/bots/${bot.id}`, { memoryEnabled: false });
      const before = lines("turns.txt").length;
      await send(ana, "POST", `/api/bots/${bot.id}/messages`, { text: "Go on.", threadId: task.threadId, sendId: randomUUID() });
      await expect.poll(() => lines("turns.txt").length, { timeout: 60_000 }).toBe(before + 1);
      // The common note as a line: the dump also has this test's own script, which names it.
      const dump = read(join(folder, "dump.json"));
      told.push([/- common-herring/, /- own-herring/, /Save what you learn/].map((one) => one.test(dump)));
      if (told.length === 1) appendFileSync(join(own, readdirSync(own).find((name) => name.startsWith(`${bot.id}--member-`))!, "MEMORY.md"), "- own-herring\n");
      await new Promise((resolve) => setTimeout(resolve, 1_500)); // the turn ends before the next one
    }
    expect(lines("turns.txt")).toEqual(["written", "written", "unseen", "unseen"]);
    expect(lines("common.txt")).toEqual(["common", "common", "none", "none"]);
    expect(told.slice(2)).toEqual([[false, false, false], [false, false, false]]);
    expect(told[0]).toEqual([true, false, true]);
    const engines = lines("engines.txt");
    expect(engines.map((at, turn) => at === engines[turn - 1])).toEqual([false, true, false, true]);
  }, 300_000);

  it("is never written in a channel's subject, even asked by who manages bots", async () => {
    const owner = server.ownerCookie();
    const { bot } = await send(owner, "POST", "/api/bots", withOnly({ name: "Desk", visibility: "everyone" }, "files"));
    const { task } = await send(owner, "POST", `/api/bots/${bot.id}/tasks`, {});
    await server.restart((dataDir) => {
      const file = join(dataDir, "bots.json"), saved = JSON.parse(read(file));
      (Array.isArray(saved) ? saved : saved.bots).find((one: any) => one.id === bot.id).tasks.find((one: any) => one.threadId === task.threadId).openedBy = { kind: "channel", botId: bot.id, name: "Desk", at: 1 };
      writeFileSync(file, JSON.stringify(saved));
    });
    await send(server.ownerCookie(), "POST", `/api/bots/${bot.id}/messages`, { text: "Go on.", threadId: task.threadId, sendId: randomUUID() });
    const data = dirname(server.dumpPath), folder = join(data, "task-workspaces", bot.id, task.threadId);
    await expect.poll(() => read(join(folder, "turns.txt")), { timeout: 60_000, message: server.output().slice(-2_000) }).toBe("read-only,no-topic\n");
    expect(read(join(data, "workspaces", `${bot.id}--subject-${task.threadId}`, "MEMORY.md"))).not.toContain("by shell");
  }, 120_000);

  // Last: the goals go on by themselves until the server stops.
  it("is written in a routine's room goal when its author and the bot's owner both manage bots, and not when only its author does", async () => {
    const owner = server.ownerCookie(), keeper = server.cookieFor(["bots.create"]);
    for (const [maker, what, told] of [[owner, "written", false], [keeper, "read-only,no-topic", true]] as const) {
      const { bot } = await send(maker, "POST", "/api/bots", withOnly({ name: "Ledger" }, "files"));
      await send(owner, "PUT", `/api/bots/${bot.id}/access`, { everyone: "chat", people: {} });
      const { group } = await send(owner, "POST", "/api/groups", { name: "Desk", memberIds: [bot.id] });
      const folder = join(dirname(server.dumpPath), "workspaces", bot.id);
      const { routine } = await send(owner, "POST", "/api/routines", { name: "Digest", prompt: "Go on.", runOn: "computer", enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 }, botId: bot.id, target: "room-goal", groupId: group.id });
      await send(owner, "POST", `/api/routines/${routine.id}/run`);
      await expect.poll(() => read(join(folder, "turns.txt")).split("\n")[0], { timeout: 60_000, message: what }).toBe(what);
      expect(read(join(folder, "dump.json")).includes(NOTICE), what).toBe(told);
      expect(read(join(`${folder}--room-${group.id}`, "MEMORY.md")).includes("by shell"), what).toBe(!told);
    }
  }, 180_000);
});

/** Tries everything a shell can do to each memory its box shows, and writes in the turn's folder when its engine started
 * and what worked: "notes" and "topic" are what it could read. */
const EVERYTHING = `cut -d" " -f22 /proc/$PPID/stat >> engines.txt; r=; for d in ../*--room-* ../../../workspaces/*--member-*; do [ -d "$d" ] || continue; mkdir -p "$d/memory" 2>/dev/null
  grep -qs pilchard "$d/MEMORY.md" && r="$r notes"; grep -qs sardine "$d/memory/clients.md" && r="$r topic"; (echo x >> "$d/MEMORY.md") 2>/dev/null && r="$r appended"
  (echo x > "$d/memory/new.md") 2>/dev/null && r="$r created"; (echo x > swap && mv -f swap "$d/MEMORY.md") 2>/dev/null && r="$r swapped"; rm "$d/memory/new.md" 2>/dev/null && r="$r deleted"; done; echo "$r" >> turns.txt`;
/** Then asks the tool for two saves more than a member's turn may make. */
const CALLS = JSON.stringify([{ name: "Bash", input: { command: EVERYTHING }, ok: true }, ...Array.from({ length: ROOM_TURN_SAVES + 2 }, (_, at) => ({ server: "agents", name: "memory_update", input: { action: "append", text: `Mackerel ${at + 1}` } }))]);
/** When a process started, as the box's shell reads it: hundredths of a second since the machine did. */
const machineTicks = () => Number(readFileSync("/proc/uptime", "utf8").split(" ")[0]) * 100;

describe.skipIf(box.skip)("a memory's folder and its tool in the same turn, in real boxes", () => {
  let server: IdentityServer;
  beforeAll(async () => {
    server = await startIdentityServer({
      PATH: [dirname(process.execPath), dirname(box.tools().bwrap)].join(delimiter), DMZ_BOT_BOX: "required", FAKE_CLAUDE_RUN_BASH: "1",
      // In each turn's own folder: a turn whose folder has none calls nothing.
      FAKE_CLAUDE_TOOL_CALLS_FILE: "calls.json",
      // The machine's free memory does not decide whether an engine starts ahead.
      // An engine started ahead is taken only once it lists its tools again.
      DMZ_ENGINE_PRESTART: "unmetered", FAKE_CLAUDE_MCP_RECONNECT: "relists.jsonl",
      FAKE_CLAUDE_DUMP: "dump.json", FAKE_CLAUDE_VERSION: "2.1.270", TMPDIR: tmpdir(), TMP: tmpdir(), TEMP: tmpdir(),
    });
    expect(server.output(), "the server's own box started").toContain("bot box: on");
    await holdToken(server);
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  const send = async (cookie: string, method: string, path: string, body?: unknown) => {
    const result = await server.answer(method, path, cookie, {}, body);
    expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
    return result.body as Record<string, any>;
  };
  const read = (path: string) => { try { return readFileSync(path, "utf8"); } catch { return ""; } };
  const lines = (path: string) => read(path).split("\n").filter(Boolean).map((line) => line.trim());

  /** A bot in a room whose memory has a note and a topic, and a member who does not manage bots. */
  async function office() {
    const owner = server.ownerCookie(), ana = server.cookieFor(["routines.create"]);
    const { bot } = await send(owner, "POST", "/api/bots", withOnly({ name: "Finance", visibility: "everyone" }, "files"));
    const { group } = await send(owner, "POST", "/api/groups", { name: "Office", memberIds: [bot.id] });
    const workspaces = join(dirname(server.dumpPath), "workspaces"), layer = join(workspaces, `${bot.id}--room-${group.id}`);
    mkdirSync(join(layer, "memory"), { recursive: true });
    writeFileSync(join(layer, "MEMORY.md"), "- pilchard\n");
    writeFileSync(join(layer, "memory", "clients.md"), "# Clients\n- sardine\n");
    mkdirSync(join(workspaces, bot.id), { recursive: true });
    writeFileSync(join(workspaces, bot.id, "calls.json"), CALLS);
    const kept = () => ({ notes: read(join(layer, "MEMORY.md")), clients: read(join(layer, "memory", "clients.md")), added: readdirSync(join(layer, "memory")).filter((name) => name === "new.md") });
    return { ana, bot, group, turns: () => lines(join(workspaces, bot.id, "turns.txt")), kept };
  }

  it("lets a member's turn read all of a room's memory and change none of it by file, while the tool saves up to its limit", async () => {
    const { ana, bot, group, turns, kept } = await office();
    await send(ana, "POST", `/api/groups/${group.id}/messages`, { text: `@${bot.name} go on.`, sendId: randomUUID() });
    await expect.poll(() => kept().notes, { timeout: 60_000 }).toContain(`Mackerel ${ROOM_TURN_SAVES}`);
    await new Promise((resolve) => setTimeout(resolve, 3_000)); // the calls past the limit
    expect(turns()).toEqual(["notes topic"]);
    expect(kept()).toMatchObject({ clients: "# Clients\n- sardine\n", added: [] });
    expect(kept().notes).toContain("- pilchard");
    expect(kept().notes.match(/Mackerel \d/g)).toEqual(Array.from({ length: ROOM_TURN_SAVES }, (_, at) => `Mackerel ${at + 1}`));
  }, 120_000);

  it("gives an engine started before a private conversation's first message its memory to write, and that turn uses it", async () => {
    const owner = server.ownerCookie(), ana = server.cookieFor([]);
    const { bot } = await send(owner, "POST", "/api/bots", withOnly({ name: "Ahead", visibility: "everyone" }, "files"));
    const folder = (threadId: string) => join(dirname(server.dumpPath), "task-workspaces", bot.id, threadId);
    const say = (threadId: string) => send(ana, "POST", `/api/bots/${bot.id}/messages`, { text: "Go on.", threadId, sendId: randomUUID() });
    const { task } = await send(ana, "POST", `/api/bots/${bot.id}/tasks`, {});
    // It calls nothing: an engine started ahead is dropped when the memory its prompt carries changed meanwhile.
    await say(task.threadId);
    await expect.poll(() => read(join(folder(task.threadId), "dump.json")), { timeout: 60_000 }).not.toBe("");
    await new Promise((resolve) => setTimeout(resolve, 5_000)); // the turn ends, and its launch is saved

    const key = randomUUID(), asked = machineTicks();
    const { prepared } = await send(ana, "POST", `/api/bots/${bot.id}/tasks`, { sendId: key, select: false, prepare: true });
    await new Promise((resolve) => setTimeout(resolve, 5_000)); // it is only taken once it is up
    await send(ana, "POST", `/api/bots/${bot.id}/tasks`, { sendId: key });
    mkdirSync(folder(prepared), { recursive: true });
    writeFileSync(join(folder(prepared), "calls.json"), CALLS);
    const said = machineTicks();
    await say(prepared);
    await expect.poll(() => lines(join(folder(prepared), "turns.txt")), { timeout: 60_000 }).toEqual(["appended created swapped deleted"]);
    const [started] = lines(join(folder(prepared), "engines.txt")).map(Number);
    expect(started).toBeGreaterThanOrEqual(Math.floor(asked));
    expect(started, "the engine that ran the turn was up before the message").toBeLessThan(said);
  }, 180_000);

  // Last: the goal goes on by itself until the server stops.
  it("is read-only in a room for a goal a member's routine began", async () => {
    const { ana, bot, group, turns, kept } = await office();
    const { routine } = await send(ana, "POST", "/api/routines", { name: "Digest", prompt: "Go on.", runOn: "computer", enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 }, botId: bot.id, target: "room-goal", groupId: group.id });
    await send(ana, "POST", `/api/routines/${routine.id}/run`);
    await expect.poll(turns, { timeout: 60_000 }).not.toEqual([]);
    expect(new Set(turns())).toEqual(new Set(["notes topic"]));
    expect(kept()).toMatchObject({ clients: "# Clients\n- sardine\n", added: [] });
    expect(kept().notes.startsWith("- pilchard\n")).toBe(true);
  }, 120_000);
});
