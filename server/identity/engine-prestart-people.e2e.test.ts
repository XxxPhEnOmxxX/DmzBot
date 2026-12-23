// Starting an engine ahead on a server (2026-12-16-20): opening one's own conversation starts it, and what was prepared
// from Ana's turns (her folder, her memory, her bearers, her connections) never starts for Bia.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { engineFate, engineReady, engineUp } from "../testing/prestarted-engine.ts";

const dir = mkdtempSync(join(tmpdir(), "dmz-prestart-people-"));
const launchesFile = join(dir, "launches.jsonl"), probeLog = join(dir, "probes.log");
type Launch = { pid: number; argv: string[] };
const launches = (): Launch[] => (existsSync(launchesFile) ? readFileSync(launchesFile, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Launch) : [])
  .filter((launch) => launch.argv.includes("--input-format"));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** Every engine so far has gone idle and closed. */
const closed = async () => { for (const end = Date.now() + 40_000; launches().some((launch) => alive(launch.pid)); ) { if (Date.now() > end) throw new Error("an engine stayed up"); await new Promise((resolve) => setTimeout(resolve, 250)); } };
const pause = () => new Promise((resolve) => setTimeout(resolve, 3_000));

let server: IdentityServer;
let admin: string, ana: string, bia: string, botId: string, anas: string, bias: string;

const newThread = async (cookie: string) => ((await server.answer("POST", `/api/bots/${botId}/tasks`, cookie, {}, {})).body.task as { threadId: string }).threadId;
const open = async (cookie: string, threadId: string) => expect((await server.answer("POST", `/api/bots/${botId}/tasks/${threadId}?messages=0`, cookie)).status).toBe(200);
const say = async (cookie: string, threadId: string, text: string) => {
  expect((await server.answer("POST", `/api/bots/${botId}/messages`, cookie, {}, { text, threadId })).status).toBeLessThan(300);
  for (const end = Date.now() + 30_000; ; await new Promise((resolve) => setTimeout(resolve, 200))) {
    const messages = (await server.answer("GET", `/api/threads/${threadId}/messages?limit=50`, cookie)).body.messages as { role: string; text?: string; turnSucceeded?: boolean }[];
    const at = messages.findIndex((message) => message.role === "user" && message.text === text);
    if (at >= 0 && messages.slice(at).some((message) => message.role === "bot" && message.turnSucceeded === true)) return;
    if (Date.now() > end) throw new Error(`no answer to ${text}`);
  }
};

beforeAll(async () => {
  server = await startIdentityServer({ DMZ_SESSION_IDLE_MS: "8000", DMZ_ENGINE_PRESTART: "unmetered", FAKE_CLAUDE_LAUNCHES: launchesFile, FAKE_CLAUDE_PROBE_LOG: probeLog,
    FAKE_CLAUDE_MCP_RECONNECT: join(dir, "relists.jsonl") });
  server.ownerCookie();
  admin = server.cookieFor(["bots.manage", "bots.create"]);
  ana = server.cookieFor([]);
  bia = server.cookieFor([]);
  const made = await server.answer("POST", "/api/bots", admin, {}, { name: "Shared", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  botId = (made.body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${botId}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);
  bias = await newThread(bia);
  await say(bia, bias, "BIA_1");
  anas = await newThread(ana);
  // The bot's last launch is Ana's.
  await say(ana, anas, "ANA_1");
  await closed();
}, 200_000);
afterAll(async () => { await server?.stop(); rmSync(dir, { recursive: true, force: true }); });

describe("an engine started ahead on a server", () => {
  it("starts when Ana opens her own conversation, and never for Bia's, opened or new", async () => {
    let before = launches().length;
    await open(bia, bias);
    await pause();
    // Bia spoke on the bot too, so what starts for her comes from her own last launch (one here), never from Ana's.
    expect(launches().length, "only Bia's own launch starts in Bia's conversation").toBeLessThanOrEqual(before + 1);
    // Cy never spoke on the bot: nothing of Ana's or Bia's starts in Cy's conversations.
    before = launches().length;
    const cy = server.cookieFor([]);
    await open(cy, await newThread(cy));
    await pause();
    expect(launches(), "nothing of Ana's or Bia's starts in Cy's conversations").toHaveLength(before);
    before = launches().length;
    await open(ana, anas);
    await expect.poll(() => launches().length, { timeout: 15_000 }).toBe(before + 1);
    expect(launches().at(-1)!.argv).toContain("--resume");
    const ahead = launches().at(-1)!;
    await engineReady(probeLog, ahead.pid);
    const up = engineUp(ahead.pid);
    await say(ana, anas, "ANA_2");
    expect(launches(), engineFate(ahead, up, launches())).toHaveLength(before + 1);
  }, 120_000);

  it("is thrown away when Ana loses the bot before her message", async () => {
    // A new conversation of hers starts ahead from her own last launch.
    const before = launches().length;
    const fresh = await newThread(ana);
    await expect.poll(() => launches().length, { timeout: 15_000 }).toBe(before + 1);
    const spare = launches().at(-1)!;
    expect(alive(spare.pid)).toBe(true);
    expect((await server.answer("PUT", `/api/bots/${botId}/access`, admin, {}, { everyone: "view", people: {} })).status).toBe(200);
    await expect.poll(() => alive(spare.pid), { timeout: 5_000, interval: 100 }).toBe(false);
    expect((await server.answer("POST", `/api/bots/${botId}/messages`, ana, {}, { text: "ANA_3", threadId: fresh })).status).toBeGreaterThanOrEqual(400);
  }, 90_000);

  it("starts nothing for a room, whoever opens it", async () => {
    expect((await server.answer("PUT", `/api/bots/${botId}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);
    const made = await server.answer("POST", "/api/groups", server.ownerCookie(), {}, { name: "Hall", memberIds: [botId] });
    const room = made.body.group as { id: string; threadId: string };
    const before = launches().length;
    for (const cookie of [ana, bia]) await server.answer("POST", `/api/groups/${room.id}/tasks/${room.threadId}?messages=0`, cookie);
    await pause();
    expect(launches()).toHaveLength(before);
  }, 60_000);

  it("is thrown away when Ana is deactivated before her message", async () => {
    const before = launches().length;
    await newThread(ana);
    await expect.poll(() => launches().length, { timeout: 15_000 }).toBe(before + 1);
    const spare = launches().at(-1)!;
    expect(alive(spare.pid)).toBe(true);
    const owner = server.ownerCookie();
    const people = (await server.answer("GET", "/api/identity/people", owner)).body.people as { id: string; email: string }[];
    // `ana` is the second person the fixture seeded.
    const id = people.find((one) => one.email === "person2@example.test")!.id;
    expect((await server.answer("PATCH", `/api/identity/people/${id}`, owner, {}, { state: "disabled" })).status).toBe(200);
    expect((await server.answer("GET", "/api/bots", ana)).status).toBe(401);
    await expect.poll(() => alive(spare.pid), { timeout: 5_000, interval: 100 }).toBe(false);
  }, 90_000);
});
