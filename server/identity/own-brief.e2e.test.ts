// Server mode: the day's brief is one per person, in their own DmzBot's chat, made only of what they may read when it is
// made (2026-12-17-16). Two people, an admin and the owner, on the real server with no connected app.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Bot = { id: string; threadId: string; defaultBot?: { person?: string } };
type Routine = { id: string; name: string; botId: string; createdBy?: string; enabled: boolean; checks?: string[]; deliver?: string };
type Row = { id: string; serverCard?: boolean; widget?: { root?: unknown } };

const LATER = () => ({ type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 });

let server: IdentityServer;
/** Turns finish while this file is there; taken away, one stays open long enough to use its bot tools. */
let folder: string, release: string;
let owner: string, ana: string, bia: string, manager: string;
let shared: { id: string };

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-own-brief-"));
  release = join(folder, "release");
  writeFileSync(release, "");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  ana = server.cookieFor(["routines.create"]);
  bia = server.cookieFor(["routines.create"]);
  manager = server.cookieFor(["routines.create", "bots.manage", "providers.manage"]);
  shared = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "automations"))).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${shared.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

const keyOf = async (cookie: string) => {
  const { email } = (await server.answer("GET", "/api/identity/me", cookie)).body.person as { email: string };
  return ((await server.answer("GET", "/api/team/people", cookie)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
};
const botsOf = async (cookie: string) => (await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[];
const ownBot = async (cookie: string) => (await botsOf(cookie)).find((bot) => bot.defaultBot?.person)!;
const routines = async (cookie: string) => (await server.answer("GET", "/api/routines", cookie)).body.routines as Routine[];
const briefRoutine = async (cookie: string) => {
  const mine = await ownBot(cookie);
  return (await routines(cookie)).find((one) => one.botId === mine.id && one.deliver === "brief");
};
/** The person opens the app; then what their brief's chat holds. */
async function arrive(cookie: string): Promise<string> {
  const answer = await server.answer("POST", "/api/presence/active", cookie, {}, { source: "desktop", timeZone: "UTC", language: "en" });
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return card(cookie);
}
async function card(cookie: string): Promise<string> {
  const { threadId } = await ownBot(cookie);
  const messages = (await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).body.messages as Row[];
  return JSON.stringify(messages.filter((row) => row.serverCard).map((row) => row.widget?.root));
}
/** A routine run once to its end: one on the person's own DmzBot is theirs alone, one on a shared bot is its place's. */
async function ran(cookie: string, name: string, botId?: string): Promise<void> {
  const target = botId ?? (await ownBot(cookie)).id;
  const made = await server.answer("POST", "/api/routines", cookie, {}, { name, prompt: `Work on ${name}.`, botId: target, enabled: true, schedule: LATER() });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const id = (made.body.routine as Routine).id;
  expect((await server.answer("POST", `/api/routines/${id}/run`, cookie)).status).toBe(201);
  await vi.waitFor(async () => {
    const { runs } = (await server.answer("GET", "/api/routines", cookie)).body as { runs: { routineId: string; status: string }[] };
    expect(runs.find((run) => run.routineId === id)?.status).toBe("completed");
  }, { timeout: 30_000, interval: 100 });
}

/** A routine made in a chat of theirs with the shared bot: private to them there. It runs once. */
async function ranInChat(cookie: string, name: string): Promise<void> {
  const task = await server.answer("POST", `/api/bots/${shared.id}/tasks`, cookie, {}, { title: `${name} chat` });
  expect(task.status, JSON.stringify(task.body)).toBe(201);
  const threadId = (task.body.task as { threadId: string }).threadId;
  const text = `please ${randomUUID()}`;
  rmSync(release, { force: true });
  expect((await server.answer("POST", `/api/bots/${shared.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() })).status).toBe(202);
  let env: Record<string, string> = {};
  await vi.waitFor(() => {
    const dump = JSON.parse(readFileSync(server.dumpPath, "utf8")) as { prompt: unknown; systemPrompt?: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } };
    expect(JSON.stringify([dump.prompt, dump.systemPrompt])).toContain(text);
    env = dump.mcpConfig.mcpServers.agents.env;
  }, { timeout: 30_000, interval: 50 });
  const res = await fetch(`${env.DMZ_HARNESS_URL}/api/internal/trigger-requests`, {
    method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ fromBotId: shared.id, fromThreadId: threadId, action: "create", kind: "schedule", routine: { name, instructions: `Say what changed for ${name}`, schedule: { type: "weekly", time: "09:00", weekdays: ["monday"] }, runOn: "computer" } }),
  });
  const body = await res.json() as { result?: { resultId?: string } };
  expect(res.status, JSON.stringify(body)).toBe(201);
  writeFileSync(release, "");
  const id = body.result!.resultId!;
  await vi.waitFor(async () => expect((await server.answer("POST", `/api/routines/${id}/run`, cookie)).status).toBe(201), { timeout: 30_000, interval: 500 });
  await vi.waitFor(async () => {
    const { runs } = (await server.answer("GET", "/api/routines", cookie)).body as { runs: { routineId: string; status: string }[] };
    expect(runs.find((run) => run.routineId === id)?.status).toBe("completed");
  }, { timeout: 30_000, interval: 100 });
}

/** What the routine's own check does every few minutes, asked for now. */
async function checked(cookie: string): Promise<void> {
  const mine = (await briefRoutine(cookie))!;
  expect((await server.answer("POST", `/api/routines/${mine.id}/run`, cookie)).status).toBe(201);
}

describe("a brief of one's own", () => {
  it("is each person's, made of what they may read, and nobody else's", async () => {
    await ran(owner, "Shared compass", shared.id);
    await ran(ana, "Ana orchids");
    await ran(bia, "Bia anchors");
    await ranInChat(ana, "Ana secret ivy");

    const hers = await arrive(ana);
    expect(hers).toContain("Ana orchids");
    expect(hers).toContain("Ana secret ivy");
    expect(hers).not.toContain("Bia anchors");
    const theirs = await arrive(bia);
    expect(theirs).toContain("Bia anchors");
    expect(theirs).not.toContain("Ana orchids");
    expect(theirs).not.toContain("Ana secret ivy");

    for (const other of [manager, owner]) {
      const seen = await arrive(other);
      expect(seen).not.toContain("Ana orchids");
      expect(seen).not.toContain("Ana secret ivy");
      expect(seen).not.toContain("Bia anchors");
    }
    // A shared routine's result is in a chat of whoever owns the bot: she is told no more of it than she may read.
    const { runs } = (await server.answer("GET", "/api/routines", owner)).body as { runs: { routineName: string; threadId?: string }[] };
    const compass = runs.find((run) => run.routineName === "Shared compass")!;
    expect((await server.answer("GET", `/api/threads/${compass.threadId}/messages`, ana)).status).toBe(404);
    expect(hers).not.toContain("Shared compass");

    const { threadId } = await ownBot(ana);
    for (const other of [bia, manager, owner]) expect((await server.answer("GET", `/api/threads/${threadId}/messages`, other)).status).toBe(404);
  });

  it("is a routine of their own, reading their own apps and nobody else's, that no one else sees", async () => {
    await arrive(ana);
    const mine = (await briefRoutine(ana))!;
    expect(mine).toMatchObject({ createdBy: await keyOf(ana), checks: ["calendar", "mail", "runs"], enabled: true });
    for (const other of [bia, manager, owner]) expect((await routines(other)).map((one) => one.id)).not.toContain(mine.id);
  });

  it("never says that email or a calendar were consulted", async () => {
    await ran(ana, "Ana tulips");
    await checked(ana);
    await vi.waitFor(async () => expect(await card(ana)).toContain("Ana tulips"), { timeout: 10_000, interval: 200 });
    const hers = await card(ana);
    expect(hers).not.toMatch(/keep an eye on your calendar|Important emails|Your day/i);
  });

  it("is off for who paused theirs, and for them alone", async () => {
    const carla = server.cookieFor(["routines.create"]), dora = server.cookieFor(["routines.create"]);
    await ran(carla, "Carla ferns");
    await ran(dora, "Dora mosses");
    expect(await arrive(carla)).toContain("Carla ferns");
    expect(await arrive(dora)).toContain("Dora mosses");
    expect((await server.answer("PATCH", `/api/routines/${(await briefRoutine(carla))!.id}`, carla, {}, { enabled: false })).status).toBe(200);
    await ran(carla, "Carla cacti");
    await ran(dora, "Dora reeds");
    await checked(dora);
    await vi.waitFor(async () => expect(await card(dora)).toContain("Dora reeds"), { timeout: 10_000, interval: 200 });
    expect(await card(carla)).not.toContain("Carla cacti");
  });

  it("drops a bot's work once they may no longer use it", async () => {
    const eva = server.cookieFor(["routines.create"]);
    await ranInChat(eva, "Eva lichens");
    await ran(eva, "Eva pebbles");
    expect(await arrive(eva)).toContain("Eva lichens");
    expect((await server.answer("PUT", `/api/bots/${shared.id}/access`, owner, {}, { everyone: "none", people: {} })).status).toBe(200);
    await vi.waitFor(async () => expect(await card(eva)).not.toContain("Eva lichens"), { timeout: 10_000, interval: 200 });
    expect(await card(eva)).toContain("Eva pebbles");
  });
});
