// A run of someone else's routine that fails before it has a conversation is its author's alone (2026-12-17-39): the
// bot's owner hears nothing of it, by a push, by their Chief or in their lists, and the author still hears.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Entry = { kind: string; title: string; body: string };

let server: IdentityServer;
let owner: string, bia: string, bot: string;
beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  bia = server.cookieFor(["routines.create"]);
  bot = ((await server.answer("POST", "/api/bots", owner, {}, { name: "Shared" })).body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${bot}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  // The owner has used the bot: its main chat is theirs.
  const main = ((await server.answer("GET", "/api/bots", owner)).body.bots as { id: string; threadId: string }[]).find((one) => one.id === bot)!.threadId;
  expect((await server.answer("POST", `/api/bots/${bot}/messages`, owner, {}, { text: "hello", threadId: main })).status).toBeLessThan(300);
  await vi.waitFor(async () => expect((await notices(owner)).some((entry) => entry.kind === "done")).toBe(true), { timeout: 40_000 });
}, 150_000);
afterAll(async () => { await server?.stop(); });

const notices = async (cookie: string) => (await server.answer("GET", "/api/notifications", cookie)).body.notifications as Entry[];
const ownersView = async () => {
  const seen = [await notices(owner), (await server.answer("GET", "/api/today?since=0", owner)).body, (await server.answer("GET", "/api/needs-you", owner)).body,
    (await server.answer("GET", "/api/routines", owner)).body.runs];
  const bots = (await server.answer("GET", "/api/bots", owner)).body.bots as { id: string; tasks?: { threadId: string }[]; threadId: string }[];
  for (const one of bots) for (const threadId of new Set([one.threadId, ...(one.tasks ?? []).map((task) => task.threadId)])) {
    seen.push((await server.answer("GET", `/api/threads/${threadId}/messages`, owner)).body);
  }
  return JSON.stringify(seen);
};

async function failsBeforeItsConversation(name: string) {
  const made = await server.answer("POST", "/api/routines", bia, {}, {
    name, prompt: "Read the ledger.", botId: bot, enabled: true, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const id = (made.body.routine as { id: string }).id;
  expect((await server.answer("POST", "/api/paused", owner, {}, { kind: "bot", id: bot, paused: true })).status).toBe(200);
  const run = await server.answer("POST", `/api/routines/${id}/run`, bia);
  expect(run.status, JSON.stringify(run.body)).toBe(201);
  await vi.waitFor(async () => {
    const runs = (await server.answer("GET", "/api/routines", bia)).body.runs as { routineId: string; status: string; threadId?: string }[];
    expect(runs.find((one) => one.routineId === id)).toMatchObject({ status: "failed" });
    expect(runs.find((one) => one.routineId === id)!.threadId).toBeUndefined();
  }, { timeout: 40_000 });
  await vi.waitFor(async () => expect((await notices(bia)).filter((entry) => `${entry.title} ${entry.body}`.includes(name))).toHaveLength(1), { timeout: 20_000 });
  await server.answer("POST", "/api/paused", owner, {}, { kind: "bot", id: bot, paused: false });
}

describe("someone else's routine that fails before it has a conversation", () => {
  it("reaches its author and never the owner who has no Chief of Staff", async () => {
    await failsBeforeItsConversation("ALIEN-ONE");
    expect(await ownersView()).not.toContain("ALIEN-ONE");
  }, 120_000);

  it("reaches neither the owner nor the owner's coordinator of the bot's group", async () => {
    const chief = (await server.answer("POST", "/api/bots", owner, {}, { name: "Boss" })).body.bot as { id: string };
    const unit = ((await server.answer("POST", "/api/org/units", owner, {}, { name: "Ledger" })).body as { unit: { id: string } }).unit.id;
    const me = ((await server.answer("GET", "/api/identity/me", owner)).body as { person: { id: string } }).person.id;
    expect((await server.answer("PUT", `/api/org/units/${unit}/people/${me}`, owner, {}, { role: "responsible" })).status).toBe(200);
    for (const id of [bot, chief.id]) expect((await server.answer("PUT", `/api/bots/${id}/unit`, owner, {}, { unitId: unit })).status).toBe(200);
    expect((await server.answer("PUT", `/api/org/units/${unit}/coordinator`, owner, {}, { botId: chief.id })).status).toBe(200);
    await failsBeforeItsConversation("ALIEN-TWO");
    await new Promise((done) => setTimeout(done, 1_000));
    expect(await ownersView()).not.toContain("ALIEN-TWO");
  }, 120_000);
});
