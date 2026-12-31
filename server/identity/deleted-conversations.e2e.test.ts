// What belonged to a deleted conversation or room stays its people's and nobody else's in server mode (2026-12-16-08),
// and deleting many conversations at once works (2026-12-16-13).
// Two people and the owner, on the real server.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

let server: IdentityServer;
let owner: string, ana: string, bia: string;
let nova: { id: string };
let folder: string, release: string;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-deleted-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  ana = server.cookieFor(["routines.create", "bots.trust"]);
  bia = server.cookieFor(["routines.create", "bots.trust"]);
  nova = await newBot("Nova");
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

async function newBot(name: string): Promise<{ id: string }> {
  const bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, visibility: "everyone" }, "automations"))).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  return bot;
}

async function newTask(cookie: string, botId = nova.id): Promise<string> {
  const made = await server.answer("POST", `/api/bots/${botId}/tasks`, cookie, {}, { title: `Chat ${randomUUID().slice(0, 6)}` });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return (made.body.task as { threadId: string }).threadId;
}

/** A routine made the way a person makes one in a chat: by the bot's tool, in a turn of that conversation. */
async function routineMadeInChat(cookie: string, threadId: string): Promise<string> {
  const text = `brief me weekly ${randomUUID()}`;
  expect((await server.answer("POST", `/api/bots/${nova.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() })).status).toBe(202);
  let env: Record<string, string> = {};
  await vi.waitFor(() => {
    const dump = JSON.parse(readFileSync(server.dumpPath, "utf8")) as { prompt: unknown; systemPrompt?: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } };
    expect(JSON.stringify([dump.prompt, dump.systemPrompt])).toContain(text);
    env = dump.mcpConfig.mcpServers.agents.env;
  }, { timeout: 30_000, interval: 50 });
  const res = await fetch(`${env.DMZ_HARNESS_URL}/api/internal/trigger-requests`, {
    method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ fromBotId: nova.id, fromThreadId: threadId, action: "create", kind: "schedule", routine: { name: "From a chat", instructions: "Say what changed", schedule: { type: "weekly", time: "09:00", weekdays: ["monday"] }, runOn: "computer" } }),
  });
  const body = await res.json() as { result?: { resultId?: string } };
  expect(res.status, JSON.stringify(body)).toBe(201);
  writeFileSync(release, "");
  await vi.waitFor(async () => expect((await server.answer("GET", "/api/bots", cookie)).body.bots).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: nova.id, busy: true })])), { timeout: 30_000 });
  rmSync(release, { force: true });
  return body.result!.resultId!;
}

const deleteTask = (cookie: string, threadId: string) => server.answer("DELETE", `/api/bots/${nova.id}/tasks/${threadId}`, cookie);
const routineIds = async (cookie: string) => ((await server.answer("GET", "/api/routines", cookie)).body.routines as { id: string }[]).map((one) => one.id);
const daily = { enabled: false, schedule: { type: "daily", time: "10:00", weekdays: [1] }, runOn: "computer", prompt: "Say what changed" };

describe("a conversation that was deleted", () => {
  it("gives back the computer taken through it, to its person alone (D1)", async () => {
    const threadId = await newTask(ana);
    const lease = "viewer-lease-0123456789";
    const control = `/api/bots/${nova.id}/computer/control?threadId=${threadId}`;
    expect((await server.answer("POST", control, ana, {}, { action: "take", controlLeaseId: lease })).body).toMatchObject({ held: true });
    expect((await deleteTask(ana, threadId)).status).toBe(200);

    expect((await server.answer("POST", control, bia, {}, { action: "release", controlLeaseId: lease })).status).toBe(404);
    const released = await server.answer("POST", control, ana, {}, { action: "release", controlLeaseId: lease });
    expect(released, JSON.stringify(released.body)).toMatchObject({ status: 200, body: { held: false } });
  });

  it("leaves the routine made in it with its person (D10)", async () => {
    const threadId = await newTask(ana);
    const id = await routineMadeInChat(ana, threadId);
    expect(await routineIds(bia)).not.toContain(id);
    expect((await deleteTask(ana, threadId)).status).toBe(200);

    expect(await routineIds(bia)).not.toContain(id);
    expect((await server.answer("POST", `/api/routines/${id}/run`, bia)).status).toBe(404);
    expect(await routineIds(ana)).toContain(id);
    expect((await server.answer("DELETE", `/api/routines/${id}`, ana)).status).toBe(200);
  });

  it("is told to the other windows of its person and to nobody else (C7)", async () => {
    const threadId = await newTask(ana);
    const hers = server.stream(ana, "?threads=page"), other = server.stream(bia, "?threads=page");
    await hers.waitFor((event) => event.event === "hello");
    await other.waitFor((event) => event.event === "hello");
    expect((await deleteTask(ana, threadId)).status).toBe(200);

    const gone = await hers.waitFor((event) => event.event === "thread.deleted", 10_000);
    expect(gone.data).toMatchObject({ botId: nova.id, threadIds: [threadId] });
    // A later frame both get: what was going to reach the other person has reached them by now.
    await server.answer("PATCH", `/api/bots/${nova.id}`, owner, {}, { title: "Fence" });
    await other.waitFor((event) => event.event === "bot" && JSON.stringify(event.data).includes("Fence"));
    expect(JSON.stringify(other.events)).not.toContain(threadId);
  });
});

describe("what is kept of a deletion", () => {
  const kept = (name: string): Record<string, unknown> => {
    try { return JSON.parse(readFileSync(join(dirname(server.dumpPath), name), "utf8")) as Record<string, unknown>; } catch { return {}; }
  };

  it("is ids alone, survives a restart, and never brings the conversation back", async () => {
    const threadId = await newTask(ana);
    const word = `lighthouse ${randomUUID()}`;
    const id = await routineMadeInChat(ana, threadId);
    expect((await server.answer("POST", `/api/bots/${nova.id}/messages`, ana, {}, { text: word, threadId, sendId: randomUUID() })).status).toBeLessThan(300);
    writeFileSync(release, "");
    await vi.waitFor(async () => expect((await deleteTask(ana, threadId)).status).toBe(200), { timeout: 30_000, interval: 200 });
    rmSync(release, { force: true });

    await vi.waitFor(() => expect(kept("deleted-conversations.json")[threadId]).toMatch(/^p_[\w-]+$/));
    await server.restart();
    expect(kept("thread-starters.json")[threadId]).toBeUndefined();
    expect(await routineIds(ana)).toContain(id);
    expect(await routineIds(bia)).not.toContain(id);
    expect((await server.answer("GET", `/api/threads/${threadId}/messages`, ana)).status).toBe(404);
    const found = await server.answer("GET", `/api/search?q=${encodeURIComponent(word)}`, ana);
    expect(found.status, JSON.stringify(found.body)).toBe(200);
    expect(JSON.stringify(found.body)).not.toContain(threadId);
    expect(JSON.stringify((await server.answer("GET", "/api/bots", ana)).body)).not.toContain(threadId);
    expect((await server.answer("DELETE", `/api/routines/${id}`, ana)).status).toBe(200);
  });
});

describe("a room that was deleted", () => {
  const roomsKept = (): Record<string, string[] | undefined> => {
    try { return JSON.parse(readFileSync(join(dirname(server.dumpPath), "deleted-rooms.json"), "utf8")) as Record<string, string[]>; } catch { return {}; }
  };

  it("leaves its routine with those who saw the room, and with nobody else (D2)", async () => {
    const closed = await newBot("Cora");
    const { email } = (await server.answer("GET", "/api/identity/me", ana)).body.person as { email: string };
    const anaKey = ((await server.answer("GET", "/api/team/people", ana)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
    const shut = await server.answer("PUT", `/api/bots/${closed.id}/access`, owner, {}, { everyone: "none", people: { [anaKey]: "chat" } });
    expect(shut.status, JSON.stringify(shut.body)).toBe(200);
    const room = (await server.answer("POST", "/api/groups", owner, {}, { name: "Shut", memberIds: [closed.id] })).body.group as { id: string };
    const made = await server.answer("POST", "/api/routines", owner, {}, { ...daily, name: "Room goal", target: "room-goal", groupId: room.id, botId: closed.id });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = (made.body.routine as { id: string }).id;
    expect(await routineIds(ana)).toContain(id);
    expect(await routineIds(bia)).not.toContain(id);
    expect((await server.answer("DELETE", `/api/groups/${room.id}`, owner)).status).toBe(200);

    expect(await routineIds(bia)).not.toContain(id);
    expect((await server.answer("DELETE", `/api/routines/${id}`, bia)).status).toBe(404);
    expect(await routineIds(ana)).toContain(id);
    expect(roomsKept()[room.id]?.every((one) => /^p_[\w-]+$/.test(one))).toBe(true);
    expect((await server.answer("DELETE", `/api/routines/${id}`, owner)).status).toBe(200);
    // The last routine of the room is gone, and so is what was kept of it.
    await vi.waitFor(() => expect(roomsKept()[room.id]).toBeUndefined());
  });

  it("gives nothing to who had lost the room before it went, nor to who was deactivated", async () => {
    const closed = await newBot("Dora");
    const person = async (cookie: string) => {
      const { email } = (await server.answer("GET", "/api/identity/me", cookie)).body.person as { email: string };
      return { email, key: ((await server.answer("GET", "/api/team/people", cookie)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key };
    };
    const carla = server.cookieFor(["routines.create"]);
    const [hers, theirs] = [await person(ana), await person(carla)];
    const access = (people: Record<string, string>) => server.answer("PUT", `/api/bots/${closed.id}/access`, owner, {}, { everyone: "none", people });
    expect((await access({ [hers.key]: "chat", [theirs.key]: "chat" })).status).toBe(200);
    const room = (await server.answer("POST", "/api/groups", owner, {}, { name: "Shutting", memberIds: [closed.id] })).body.group as { id: string };
    const id = ((await server.answer("POST", "/api/routines", owner, {}, { ...daily, name: "Room goal", target: "room-goal", groupId: room.id, botId: closed.id })).body.routine as { id: string }).id;
    expect((await access({ [theirs.key]: "chat" })).status).toBe(200);
    expect(await routineIds(ana)).not.toContain(id);
    expect((await server.answer("DELETE", `/api/groups/${room.id}`, owner)).status).toBe(200);

    expect(await routineIds(ana)).not.toContain(id);
    expect((await server.answer("DELETE", `/api/routines/${id}`, ana)).status).toBe(404);
    expect(await routineIds(carla)).toContain(id);
    server.database((db) => db.prepare("UPDATE people SET state = 'disabled' WHERE email = ?").run(theirs.email));
    expect((await server.answer("GET", "/api/routines", carla)).status).toBe(401);
    expect((await server.answer("DELETE", `/api/routines/${id}`, owner)).status).toBe(200);
  });
});

describe("deleting many conversations at once (2026-12-16-13)", () => {
  const bulk = (cookie: string, path: string, threadIds: string[]) => server.answer("POST", `${path}/tasks/delete`, cookie, {}, { threadIds });

  it("deletes one's own, and says nothing about another person's", async () => {
    const [one, two, hers] = [await newTask(ana), await newTask(ana), await newTask(ana)];
    const refused = await bulk(bia, `/api/bots/${nova.id}`, [hers]);
    const unknown = await bulk(bia, `/api/bots/${nova.id}`, [randomUUID()]);
    expect(refused).toMatchObject({ status: 404, body: { error: "no such conversation" } });
    expect(refused.body).toEqual(unknown.body);

    const done = await bulk(ana, `/api/bots/${nova.id}`, [one, two]);
    expect(done, JSON.stringify(done.body)).toMatchObject({ status: 200, body: { deleted: [one, two], refused: [] } });
    // Asked again, as a second window would: its own deleted ones are only not found.
    // One id that is not hers refuses the whole lot: nothing of it is deleted.
    const [mine, notMine] = [await newTask(ana), await newTask(bia)];
    expect(await bulk(ana, `/api/bots/${nova.id}`, [mine, notMine])).toMatchObject({ status: 404, body: { error: "no such conversation" } });
    for (const [cookie, threadId] of [[ana, mine], [bia, notMine]] as const) expect((await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).status).toBe(200);
    expect(await bulk(ana, `/api/bots/${nova.id}`, [one])).toMatchObject({ status: 200, body: { deleted: [], refused: [{ threadId: one, reason: "not-found" }] } });
  });

  it("works in a room", async () => {
    const room = (await server.answer("POST", "/api/groups", owner, {}, { name: "Open", memberIds: [nova.id] })).body.group as { id: string };
    const made = await server.answer("POST", `/api/groups/${room.id}/tasks`, ana, {}, { title: "Aside" });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const threadId = (made.body.task as { threadId: string }).threadId;
    const done = await bulk(ana, `/api/groups/${room.id}`, [threadId]);
    expect(done, JSON.stringify(done.body)).toMatchObject({ status: 200, body: { deleted: [threadId] } });
  });
});
