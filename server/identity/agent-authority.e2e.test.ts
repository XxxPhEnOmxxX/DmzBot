// The acceptance criteria of the agents' authority and the automations' mandate (2026-12-14-28, the spec's
// "Verificação e aceite"), on the real server with the fake engine: a run is started, and what its turn may do is read
// from the server's own answers to it.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-agent-authority-"));
const dump = join(folder, "spawn.json");
const TRUSTED: Permission[] = ["routines.create", "webhooks.create", "bots.manage", "bots.create", "bots.trust"];
const LATER = () => ({ type: "once", at: Date.now() + 86_400_000 });
const NOTHING_ELSE = { native: "refused", outside: "refuse" };
const WRITE = { classes: ["write"], ...NOTHING_ELSE };
let server: IdentityServer;
let owner: string, marta: string, ana: string;
/** A bot everyone may talk to, and Ana's own agent. */
let shared: string, hers: string;

type Body = Record<string, unknown>;
type Turn = { threadId: string; token: string };

async function launched(marker: string): Promise<Turn> {
  let raw = "";
  await vi.waitFor(() => {
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
    expect(raw).toContain(marker);
    expect(raw).toContain("DMZ_COMMS_TOKEN");
  }, { timeout: 30_000, interval: 100 });
  const seen = JSON.parse(raw) as { cwd: string; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
  return { threadId: seen.cwd.split("/").pop()!, token: seen.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN };
}
const call = (turn: Turn, method: string, path: string, body: Body = {}, botId = shared) =>
  server.answer(method, path, undefined, { authorization: `Bearer ${turn.token}` }, { fromBotId: botId, fromThreadId: turn.threadId, ...body });
/** The lasting change these runs try: a line in the bot's memory, a "write". */
const write = (turn: Turn) => call(turn, "POST", "/api/internal/memory/log", { text: "The queue is empty." });
/** Stops the turn and waits until its bearer is gone, so the next run starts on a free bot. */
async function stop(who: string, turn: Turn, botId = shared) {
  await server.answer("POST", `/api/bots/${botId}/interrupt`, who, {}, { threadId: turn.threadId });
  await vi.waitFor(async () => expect((await write(turn)).status).toBe(401), { timeout: 30_000, interval: 100 });
}
/** Starts a run, asks its turn to write, and stops it. */
async function runWrites(who: string, start: () => Promise<{ status: number; body: Body }>, marker: string) {
  rmSync(dump, { force: true });
  const started = await start();
  expect(started.status, JSON.stringify(started.body)).toBeLessThan(300);
  const turn = await launched(marker);
  const answer = await write(turn);
  await stop(who, turn);
  return answer;
}
const mandatePath = (id: string) => `/api/automations/${id}/mandate`;
const give = (who: string, id: string, mandate: Body) => server.answer("PUT", mandatePath(id), who, {}, mandate);
const mandateOf = async (who: string, id: string) => (await server.answer("GET", mandatePath(id), who)).body.mandate;
async function routine(who: string, name: string, botId = shared): Promise<string> {
  const made = await server.answer("POST", "/api/routines", who, {}, { name, prompt: `Work on ${name}.`, botId, enabled: true, schedule: LATER() });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return (made.body.routine as { id: string }).id;
}
const runRoutine = (who: string, id: string) => () => server.answer("POST", `/api/routines/${id}/run`, who);
/** The person's profile holds exactly `permissions` from here on. */
async function holds(cookie: string, permissions: readonly Permission[]) {
  const id = server.profileOf(cookie);
  const listed = (await server.answer("GET", "/api/identity/profiles", owner)).body.profiles as { id: string; name: string; updatedAt: number }[];
  const profile = listed.find((one) => one.id === id)!;
  const saved = await server.answer("PATCH", `/api/identity/profiles/${id}`, owner, {}, { name: profile.name, requiresCode: false, permissions, updatedAt: profile.updatedAt });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
}
const keyOf = async (cookie: string) => {
  const { email } = (await server.answer("GET", "/api/identity/me", cookie)).body.person as { email: string };
  return ((await server.answer("GET", "/api/team/people", owner)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
};

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  marta = server.cookieFor(TRUSTED);
  ana = server.cookieFor(["routines.create", "bots.create"]);
  shared = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "automations"))).body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${shared}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  hers = ((await server.answer("GET", "/api/bots", ana)).body.bots as { id: string; defaultBot?: object }[]).find((one) => one.defaultBot)!.id;
}, 180_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("1. a person without bots.trust", () => {
  it("gives classes in their own agent only, and frees commands nowhere", async () => {
    const own = await routine(ana, "own-queue", hers), group = await routine(ana, "group-queue");
    expect((await give(ana, own, WRITE)).status).toBe(200);
    expect((await give(ana, group, WRITE)).status).toBe(403);
    for (const id of [own, group]) expect((await give(ana, id, { classes: [], native: "free", outside: "refuse" })).status).toBe(403);
    expect(await mandateOf(ana, group)).toBeNull();
  }, 60_000);
});

describe("2. every way an automation starts", () => {
  it("a webhook's run is refused until its mandate allows the class", async () => {
    const made = await server.answer("POST", "/api/webhooks", marta, {}, { name: "Orders", prompt: "Work on orders.", botId: shared });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = (made.body.webhook as { id: string }).id;
    const fire = () => server.answer("POST", `/api/webhooks/${id}/test`, marta, {}, { note: "an order" });
    expect(await runWrites(marta, fire, "Work on orders.")).toMatchObject({ status: 409 });
    expect((await give(marta, id, WRITE)).status).toBe(200);
    expect(await runWrites(marta, fire, "Work on orders.")).toMatchObject({ status: 200 });
  }, 120_000);

  it("an app event's run is refused until its mandate allows the class", async () => {
    const key = await keyOf(marta), now = Date.now();
    const trigger = {
      id: "app-mail", name: "Mail", prompt: "Work on mail.", botId: shared, runOn: "computer", enabled: true, app: "gmail", appName: "Gmail",
      event: "GMAIL_NEW_GMAIL_MESSAGE", eventName: "New message", delivery: "instant", accountId: "account", config: {}, remote: { state: "error", error: "no event service here" },
      createdBy: key, received: 0, filtered: 0, createdAt: now, updatedAt: now,
    };
    await server.restart((dataDir) => writeFileSync(join(dataDir, "app-triggers.json"), JSON.stringify({ version: 1, pollerId: "poller-0000000001", cursor: 0, triggers: [trigger], attempts: [] })));
    const fire = () => server.answer("POST", "/api/app-triggers/app-mail/test", marta, {}, {});
    expect(await runWrites(marta, fire, "Work on mail.")).toMatchObject({ status: 409 });
    expect((await give(marta, "app-mail", WRITE)).status).toBe(200);
    expect(await runWrites(marta, fire, "Work on mail.")).toMatchObject({ status: 200 });
  }, 180_000);
});

describe("3. nothing nobody watches gives itself more", () => {
  it("a run cannot widen its mandate, and the mandate holds over a restart", async () => {
    const id = await routine(marta, "steady");
    expect((await give(marta, id, WRITE)).status).toBe(200);
    rmSync(dump, { force: true });
    expect((await runRoutine(marta, id)()).status).toBe(201);
    const turn = await launched("Work on steady.");
    const wider = await call(turn, "POST", "/api/internal/trigger-requests", { action: "update", triggerId: id, changes: {}, mandate: { classes: ["write", "delete"] } });
    expect(wider, JSON.stringify(wider.body)).toMatchObject({ status: 403, body: { error: expect.stringContaining("responsible person") } });
    await stop(marta, turn);
    expect(await mandateOf(marta, id)).toEqual(WRITE);
    await server.restart();
    expect(await mandateOf(marta, id)).toEqual(WRITE);
    expect(await runWrites(marta, runRoutine(marta, id), "Work on steady.")).toMatchObject({ status: 200 });
  }, 180_000);
});

describe("4. what the responsible loses", () => {
  it("losing bots.trust refuses without pausing, and whoever takes the automation over gives a new mandate", async () => {
    const id = await routine(marta, "handover");
    expect((await give(marta, id, WRITE)).status).toBe(200);
    await holds(marta, TRUSTED.filter((one) => one !== "bots.trust"));
    expect(await runWrites(marta, runRoutine(marta, id), "Work on handover.")).toMatchObject({ status: 409 });
    const listed = (await server.answer("GET", "/api/routines", marta)).body.routines as { id: string; enabled: boolean }[];
    expect(listed.find((one) => one.id === id)).toMatchObject({ enabled: true });
    await holds(marta, TRUSTED);
    expect(await runWrites(marta, runRoutine(marta, id), "Work on handover.")).toMatchObject({ status: 200 });

    // Changing what it does passes the authorship, and the mandate does not go with it. Whoever sees only the
    // summary takes it over first.
    expect((await server.answer("POST", `/api/routines/${id}/take`, owner)).status).toBe(200);
    const taken = await server.answer("PATCH", `/api/routines/${id}`, owner, {}, { prompt: "Work on handover again." });
    expect(taken.body.routine, JSON.stringify(taken.body)).toMatchObject({ createdBy: await keyOf(owner) });
    expect(await mandateOf(owner, id)).toBeNull();
    expect(await runWrites(owner, runRoutine(owner, id), "Work on handover again.")).toMatchObject({ status: 409 });
  }, 180_000);
});

describe("5. a refusal is seen", () => {
  it("on the Automations screen, in the agent's answer and on the Audit page", async () => {
    const id = await routine(marta, "seen");
    expect(await runWrites(marta, runRoutine(marta, id), "Work on seen.")).toMatchObject({ status: 409 });
    const activity = (await server.answer("GET", `/api/automations/${id}/activity`, marta)).body as { events: Body[] };
    expect(activity.events).toEqual(expect.arrayContaining([expect.objectContaining({ type: "mandate-refused", cls: "write" })]));
    const audit = (await server.answer("GET", "/api/identity/audit?type=agents", owner)).body.events as { event: string }[];
    expect(audit.map((line) => line.event)).toContain("agents.mandate-refused");

    // The person then asks their agent, in a conversation of their own.
    const threadId = ((await server.answer("POST", `/api/bots/${shared}/tasks`, marta)).body.task as { threadId: string }).threadId;
    rmSync(dump, { force: true });
    expect((await server.answer("POST", `/api/bots/${shared}/messages`, marta, {}, { text: "what was refused?", threadId })).status).toBeLessThan(300);
    const turn = await launched("what was refused?");
    const told = await server.answer("GET", `/api/internal/triggers?fromBotId=${shared}&fromThreadId=${threadId}&triggerId=${id}`, undefined, { authorization: `Bearer ${turn.token}` });
    expect((told.body.trigger as { followUp?: unknown }).followUp, JSON.stringify(told.body)).toBeDefined();
    expect(JSON.stringify((told.body.trigger as { followUp?: unknown }).followUp)).toContain("write");
    await server.answer("POST", `/api/bots/${shared}/interrupt`, marta, {}, { threadId });
  }, 180_000);
});
