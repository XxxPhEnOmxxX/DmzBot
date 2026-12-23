// Against the real server (2026-12-17-31): a room's MEMORY.md changed with a file tool or from outside, and what its history says.
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { ROOM_TURN_CHARS, ROOM_TURN_SAVES } from "./room-memory.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-memory-outside-"));
const calls = join(folder, "calls.json");
let server: IdentityServer;
beforeAll(async () => {
  writeFileSync(calls, "[]");
  server = await startIdentityServer({ FAKE_CLAUDE_RUN_BASH: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: calls });
}, 120_000);
afterAll(async () => { try { await server?.stop(); } finally { await removeTempDir(folder); } });

const send = async (cookie: string, method: string, path: string, body?: unknown) => {
  const result = await server.answer(method, path, cookie, {}, body);
  expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
  return result.body as Record<string, any>;
};
type Row = { id: string; path: string; diff: string; by?: string; actor: string; via: string; kind: string; added: number; canRevert: boolean };

/** A bot in a room with a member who doesn't manage bots, and turns there whose engine runs a shell command. */
async function office() {
  const owner = server.ownerCookie(), ana = server.cookieFor([]);
  const { bot } = await send(owner, "POST", "/api/bots", { name: "Finance", visibility: "everyone" });
  const { group } = await send(owner, "POST", "/api/groups", { name: "Office", memberIds: [bot.id] });
  const layer = join(dirname(server.dumpPath), "workspaces", `${bot.id}--room-${group.id}`), file = join(layer, "MEMORY.md");
  mkdirSync(layer, { recursive: true });
  const rows = async () => (await send(ana, "GET", `/api/groups/${group.id}/memory/${bot.id}/journal`)).entries as Row[];
  const notes = async () => (await rows()).filter((row) => row.path === "MEMORY.md");
  /** Ends once the turn's own line is in the daily log, which comes after what the turn changed. */
  const turn = async (command?: string) => {
    const logged = async () => (await rows()).filter((row) => row.path.startsWith("memory/log/")).length;
    const before = await logged();
    writeFileSync(calls, JSON.stringify(command ? [{ name: "Bash", input: { command } }] : []));
    await send(ana, "POST", `/api/groups/${group.id}/messages`, { text: "@Finance go", sendId: randomUUID() });
    await expect.poll(logged, { timeout: 60_000 }).toBe(before + 1);
  };
  const outside = (line: string) => writeFileSync(file, `${readFileSync(file, "utf8")}${line}\n`);
  return { owner, ana, bot, file, rows, notes, turn, outside };
}

it("says who asked for a turn's change, and enters an outside edit made between turns or while the server was stopped", async () => {
  const room = await office();
  const name = (await send(room.ana, "GET", "/api/me")).name as string;
  expect(name).toBeTruthy();
  await room.turn(`printf 'Harbor term\\n' >> '${room.file}'`);
  expect((await room.notes()).map(({ actor, via, by }) => ({ actor, via, by }))).toEqual([{ actor: "bot", via: "turn", by: name }]);

  room.outside("Between turns");
  await room.turn();
  const [between] = await room.notes();
  expect(between).toMatchObject({ via: "disk", added: 1, canRevert: true, diff: expect.stringContaining("+Between turns") });
  expect(between!.by).toBeUndefined();

  await server.restart(() => room.outside("While stopped"));
  await room.turn();
  const [stopped, ...older] = await room.notes();
  expect(stopped).toMatchObject({ via: "disk", kind: "edited", diff: "", added: 0, canRevert: false });
  expect(stopped!.by).toBeUndefined();
  expect(older).toHaveLength(2);

  // Names only: no history hands out a person's key.
  const own = (await send(room.owner, "GET", `/api/bots/${room.bot.id}/memory/journal`)).entries;
  expect(JSON.stringify([await room.rows(), own])).not.toMatch(/"by":"p_/);
}, 300_000);

// Known limit, not what is wanted: this server runs without the bot box, the only thing that keeps a shell from a room's
// memory files (2026-12-22-01). With the box, memory-read-only.linux.test.ts shows the same turn write none of them.
it("without the bot box, a member's turn passes the five saves and 2 000 characters of memory_update with a file tool", async () => {
  const room = await office();
  await room.turn(`i=0; while [ $i -lt 40 ]; do echo "Line $i ${"x".repeat(200)}" >> '${room.file}'; i=$((i+1)); done`);
  const [row] = await room.notes();
  expect(row).toMatchObject({ actor: "bot", via: "turn", added: 40 });
  expect(row!.added).toBeGreaterThan(ROOM_TURN_SAVES);
  const written = readFileSync(room.file, "utf8").split("\n").filter((line) => line.startsWith("Line ")).join("\n");
  expect(written.length).toBeGreaterThan(8_000);
  expect(written.length).toBeGreaterThan(ROOM_TURN_CHARS);
}, 300_000);
