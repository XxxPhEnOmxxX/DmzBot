// A routine or webhook a person makes on a bot that several people use runs in that person's own private chat, never in
// the chat of whoever owns the bot (2026-12-17-39): what the run reaches is its author's, and nobody else reads it.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-automation-chat-"));
const dump = join(folder, "spawn.json");
const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };
const LATER = () => ({ type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 });
let server: IdentityServer;
let owner: string, bia: string, carla: string;
let bot: string;

type Launched = { raw: string; threadId: string; token: string };
async function launched(marker: string): Promise<Launched> {
  let raw = "";
  for (const until = Date.now() + 30_000; !(raw.includes(marker) && raw.includes("DMZ_COMMS_TOKEN"));) {
    if (Date.now() > until) throw new Error(`no turn carried ${marker}`);
    await new Promise((done) => setTimeout(done, 100));
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
  }
  const seen = JSON.parse(raw) as { cwd: string; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
  return { raw, threadId: seen.cwd.split("/").pop()!, token: seen.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN };
}
const tool = (turn: Launched, path: string, body?: object) => server.answer(body ? "POST" : "GET", path, undefined, { authorization: `Bearer ${turn.token}` },
  body && { botId: bot, threadId: turn.threadId, fromBotId: bot, fromThreadId: turn.threadId, ...body });
const stop = async (who: string, turn: Launched) => { await server.answer("POST", `/api/bots/${bot}/interrupt`, who, {}, { threadId: turn.threadId }); };
const newThread = async (who: string) => ((await server.answer("POST", `/api/bots/${bot}/tasks`, who)).body.task as { threadId: string }).threadId;
async function talk(who: string, text: string) {
  const threadId = await newThread(who);
  rmSync(dump, { force: true });
  expect((await server.answer("POST", `/api/bots/${bot}/messages`, who, {}, { text, threadId })).status).toBeLessThan(300);
  return launched(text);
}
const chats = async (who: string) => JSON.stringify((await server.answer("GET", "/api/bots", who)).body);
const layerNote = (turn: Launched) => turn.raw.match(/\/[^"\\ ]*workspaces\/[^"\\ ]*--member-p_[\w-]{22}\/MEMORY\.md/)![0];

/** Each person's own chat with the bot, with a memory note, a secret and a login saved from its cards. */
async function ownThings(who: string, name: string) {
  const first = await talk(who, `hello from ${name}`);
  const note = layerNote(first);
  mkdirSync(dirname(note), { recursive: true });
  writeFileSync(note, `NOTE-OF-${name}\n`);
  const asked = await tool(first, "/api/internal/request-credential", { label: `SECRET-OF-${name}`, delivery: "ref", reason: "r" });
  await server.answer("POST", `/api/bots/${bot}/secret-cards/${asked.body.messageId as string}/save`, who, {}, { threadId: first.threadId, value: `value-${name}-314159` });
  const signIn = await tool(first, "/api/internal/request-sign-in", { site: `${name}.acme.test`, url: `https://${name}.acme.test/login` });
  expect(signIn.status, JSON.stringify(signIn.body)).toBeLessThan(300);
  const lines = (await server.answer("GET", `/api/threads/${first.threadId}/messages`, who)).body.messages as { id: string; signIn?: object }[];
  const saved = await server.answer("POST", `/api/bots/${bot}/sign-in-cards/${lines.find((line) => line.signIn)!.id}/save-login`, who, {}, { threadId: first.threadId, username: `account-${name}`, password: "pass-314159" });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  await stop(who, first);
  return { threadId: first.threadId, layer: dirname(note) };
}

let owners: { threadId: string; layer: string }, bias: { threadId: string; layer: string };

/** What a run of Bia's reaches: hers, and nothing of the bot owner's. */
async function reachesOnlyBias(run: Launched) {
  expect(run.raw).toContain(bias.layer);
  expect(run.raw).not.toContain(owners.layer);
  expect(run.raw).toContain("NOTE-OF-bia");
  expect(run.raw).not.toContain("NOTE-OF-owner");
  expect(run.raw).toContain("SECRET-OF-bia");
  expect(run.raw).not.toContain("SECRET-OF-owner");
  expect(run.raw).toContain("account-bia");
  expect(run.raw).not.toContain("account-owner");
  const q = `fromBotId=${bot}&fromThreadId=${run.threadId}&botId=${bot}`;
  const found = JSON.stringify((await tool(run, `/api/internal/session-search?${q}&q=hello`)).body);
  expect(found).toContain("hello from bia");
  expect(found).not.toContain("hello from owner");
  const theirs = ((await server.answer("GET", `/api/threads/${owners.threadId}/messages`, owner)).body.messages as { id: string }[])[0]!.id;
  const read = await tool(run, `/api/internal/session-read?${q}&threadId=${owners.threadId}&messageId=${theirs}`);
  expect(JSON.stringify(read.body)).not.toContain("hello from owner");
  const listed = JSON.stringify((await tool(run, `/api/internal/threads?${q}&threadId=${run.threadId}`)).body);
  expect(listed).not.toContain(owners.threadId);
  expect(await chats(bia)).toContain(run.threadId);
  for (const who of [owner, carla]) expect(await chats(who)).not.toContain(run.threadId);
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  bia = server.cookieFor(["routines.create", "bots.manage", "webhooks.create"]);
  carla = server.cookieFor(["routines.create"]);
  bot = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Shared", modelSelection: MODEL }, "browser", "credentials"))).body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${bot}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  owners = await ownThings(owner, "owner");
  bias = await ownThings(bia, "bia");
}, 150_000);
afterAll(async () => { await server?.stop(); });

async function routine(who: string, name: string) {
  const made = await server.answer("POST", "/api/routines", who, {}, { name, prompt: `${name} now`, botId: bot, enabled: true, schedule: LATER() });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return (made.body.routine as { id: string }).id;
}
async function ran(who: string, id: string, marker: string) {
  rmSync(dump, { force: true });
  expect((await server.answer("POST", `/api/routines/${id}/run`, who)).status).toBe(201);
  return launched(marker);
}

describe("an automation a person makes on a bot several people use", () => {
  let id: string;

  it("runs its routine in the author's own chat, with what is the author's", async () => {
    id = await routine(bia, "ROUTINE-BIA");
    const run = await ran(bia, id, "ROUTINE-BIA now");
    await reachesOnlyBias(run);
    await stop(bia, run);
  }, 90_000);

  it("runs its webhook the same way", async () => {
    const made = await server.answer("POST", "/api/webhooks", bia, {}, { name: "HOOK-BIA", prompt: "HOOK-BIA now", botId: bot });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    rmSync(dump, { force: true });
    expect((await fetch((made.body.credential as { url: string }).url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(202);
    const run = await launched("HOOK-BIA now");
    await reachesOnlyBias(run);
    await stop(bia, run);
  }, 90_000);

  it("leaves the list of automations as it was for whoever owns the bot", async () => {
    const list = (await server.answer("GET", "/api/routines", owner)).body as { routines: { id: string; name: string; createdBy?: string }[]; runs: { routineId: string }[] };
    expect(list.routines.find((one) => one.id === id)).toMatchObject({ name: "ROUTINE-BIA" });
    expect(list.runs.filter((one) => one.routineId === id)).toEqual([]);
  });

  it("stays listed, and takeable, for the bot owner after its author answers in the results chat", async () => {
    const listed = (await server.answer("GET", "/api/routines", bia)).body.routines as { id: string; resultsThreadId?: string }[];
    const results = listed.find((one) => one.id === id)!.resultsThreadId!;
    expect(await chats(bia)).toContain(results);
    expect(await chats(owner)).not.toContain(results);
    rmSync(dump, { force: true });
    expect((await server.answer("POST", `/api/bots/${bot}/messages`, bia, {}, { text: "and then?", threadId: results })).status).toBeLessThan(300);
    await stop(bia, await launched("and then?"));
    expect(JSON.stringify((await server.answer("GET", "/api/routines", owner)).body)).toContain(id);
  }, 90_000);

  it("never posts or reports into a chat of someone who is not its author", async () => {
    const chosen = await server.answer("PATCH", `/api/routines/${id}`, bia, {}, { resultsThreadId: owners.threadId });
    expect(chosen.status).toBeGreaterThanOrEqual(400);
    const made = await server.answer("POST", "/api/webhooks", bia, {}, { name: "POST-BIA", prompt: "p", botId: bot, delivery: "post" });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const hook = made.body as { webhook: { id: string }; credential: { url: string } };
    const preferred = await server.answer("PATCH", `/api/webhooks/${hook.webhook.id}`, bia, {}, { preferredThreadId: owners.threadId });
    expect(preferred.status).toBeGreaterThanOrEqual(400);
    expect((await fetch(hook.credential.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "POSTED-BY-HOOK" }) })).status).toBeLessThan(300);
    const lines = async (who: string, threadId: string) => JSON.stringify((await server.answer("GET", `/api/threads/${threadId}/messages`, who)).body);
    expect(await lines(owner, owners.threadId)).not.toContain("POSTED-BY-HOOK");
    let posted: string | undefined;
    await expect.poll(async () => posted = ((await server.answer("GET", "/api/webhooks", bia)).body.webhooks as { id: string; resultsThreadId?: string }[])
      .find((one) => one.id === hook.webhook.id)?.resultsThreadId).toBeTruthy();
    expect(await lines(bia, posted!)).toContain("POSTED-BY-HOOK");
    expect(await chats(bia)).toContain(posted!);
    expect(await chats(owner)).not.toContain(posted!);
  }, 90_000);

  it("takes a chat its author opened as the destination, on creating and on editing, and no one else's", async () => {
    const carlas = await newThread(carla), mine = await newThread(bia);
    const body = (resultsThreadId: string) => ({ name: "CHOSEN", prompt: "CHOSEN now", botId: bot, enabled: true, schedule: LATER(), resultsThreadId });
    for (const theirs of [owners.threadId, carlas]) expect((await server.answer("POST", "/api/routines", bia, {}, body(theirs))).status).toBeGreaterThanOrEqual(400);
    const made = await server.answer("POST", "/api/routines", bia, {}, body(mine));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const chosen = (made.body.routine as { id: string }).id;
    const other = await newThread(bia);
    expect((await server.answer("PATCH", `/api/routines/${chosen}`, bia, {}, { resultsThreadId: other })).status).toBe(200);
    for (const theirs of [owners.threadId, carlas]) expect((await server.answer("PATCH", `/api/routines/${chosen}`, bia, {}, { resultsThreadId: theirs })).status).toBeGreaterThanOrEqual(400);
    expect((await server.answer("POST", "/api/routines", owner, {}, body(owners.threadId))).status).toBe(201);
    expect((await server.answer("POST", "/api/routines", owner, {}, body(mine))).status).toBeGreaterThanOrEqual(400);
  }, 90_000);

  it("lets only the author answer a run's card", async () => {
    const run = await ran(bia, id, "ROUTINE-BIA now");
    const asked = await tool(run, "/api/internal/request-credential", { label: "CARD-OF-RUN", delivery: "ref", reason: "r" });
    expect(asked.status, JSON.stringify(asked.body)).toBeLessThan(300);
    const save = (who: string) => server.answer("POST", `/api/bots/${bot}/secret-cards/${asked.body.messageId as string}/save`, who, {}, { threadId: run.threadId, value: "value-card-314159" });
    const manager = server.cookieFor(["bots.manage"]);
    for (const who of [owner, carla, manager]) expect((await save(who)).status).toBeGreaterThanOrEqual(400);
    expect((await save(bia)).status).toBe(200);
    await stop(bia, run);
  }, 90_000);

  it("shows its runs to its author alone: not to the owner, nor to someone else who uses the bot", async () => {
    const run = await ran(bia, id, "ROUTINE-BIA now");
    await stop(bia, run);
    const runsFor = async (who: string) => ((await server.answer("GET", "/api/routines", who)).body.runs as { routineId: string }[]).filter((one) => one.routineId === id);
    expect((await runsFor(bia)).length).toBeGreaterThan(0);
    for (const who of [owner, carla]) {
      expect(await runsFor(who)).toEqual([]);
      expect(((await server.answer("GET", `/api/routines/runs?routineId=${id}`, who)).body.runs ?? []) as unknown[]).toEqual([]);
    }
  }, 90_000);

  it("stays with its author when the bot changes owner", async () => {
    const changed = await server.answer("PATCH", `/api/bots/${bot}`, owner, {}, { reportsTo: "person2@example.test" });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    const run = await ran(bia, id, "ROUTINE-BIA now");
    expect(run.raw).toContain(bias.layer);
    expect(await chats(carla)).not.toContain(run.threadId);
    await stop(bia, run);
    expect((await server.answer("PATCH", `/api/bots/${bot}`, owner, {}, { reportsTo: "owner@example.test" })).status).toBe(200);
  }, 90_000);

  it("moves to a chat of whoever takes it over, and runs in nobody's once its author is gone", async () => {
    const before = await ran(bia, id, "ROUTINE-BIA now");
    await stop(bia, before);
    expect((await server.answer("POST", `/api/routines/${id}/take`, owner)).status).toBe(200);
    const taken = await server.answer("PATCH", `/api/routines/${id}`, owner, {}, { prompt: "ROUTINE-TAKEN now" });
    expect(taken.status, JSON.stringify(taken.body)).toBe(200);
    const run = await ran(owner, id, "ROUTINE-TAKEN now");
    expect(run.raw).toContain(owners.layer);
    expect(run.raw).not.toContain(bias.layer);
    expect(run.threadId).not.toBe(before.threadId);
    expect(await chats(bia)).not.toContain(run.threadId);
    await stop(owner, run);

    const orphan = await routine(bia, "ROUTINE-GONE");
    const people = (await server.answer("GET", "/api/identity/people", owner)).body.people as { id: string; email: string }[];
    expect((await server.answer("PATCH", `/api/identity/people/${people.find((one) => one.email === "person1@example.test")!.id}`, owner, {}, { state: "disabled" })).status).toBe(200);
    expect((await server.answer("POST", `/api/routines/${orphan}/run`, owner)).status).toBeGreaterThanOrEqual(400);
    const after = ((await server.answer("GET", "/api/routines", owner)).body.routines as { id: string; enabled: boolean; pausedReason?: string }[]).find((one) => one.id === orphan);
    expect(after).toMatchObject({ enabled: false, pausedReason: "author-inactive" });
  }, 120_000);
});
