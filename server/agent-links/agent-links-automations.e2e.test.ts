// Two agents that work alone asking each other through a link (2026-12-13-14 L8, the spec's story c), on a real server
// with a fake engine: a run asks another agent only with a link and a mandate that names it; without either it is
// refused, noted on the automation and its responsible told once, and no card is opened for anyone.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { agentLinkStore } from "../identity/agent-links.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { linkRecord } from "./fixtures.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-link-automations-"));
const dump = join(folder, "spawn.json");
let server: IdentityServer;
let owner: string, ownerId: string, purchases: string, stock: string;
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
const call = (turn: Turn, path: string, body: Record<string, unknown>) =>
  server.answer("POST", path, undefined, { authorization: `Bearer ${turn.token}` }, { fromBotId: purchases, fromThreadId: turn.threadId, ...body });
const askStock = (turn: Turn) => call(turn, "/api/internal/coordinate-bots", { botIds: [stock], message: "RESERVE: ten boxes.", consult: true });
const events = async (id: string) => (await server.answer("GET", `/api/automations/${id}/activity`, owner)).body.events as { type: string; reason?: string; source?: string }[];
const notices = async () => JSON.stringify((await server.answer("GET", "/api/inbox", owner)).body).split("could not ask").length - 1;
const give = async (id: string, mayAsk: boolean) => {
  const answer = await server.answer("PUT", `/api/automations/${id}/mandate`, owner, {}, { classes: [], native: "refused", outside: "refuse", ...(mayAsk ? { mayAsk: [{ kind: "bot", id: stock }] } : {}) });
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
};
/** Starts a run of the automation, asks the other agent from its turn, and stops it. */
async function runAsks(start: () => Promise<{ status: number; body: unknown }>, marker: string) {
  rmSync(dump, { force: true });
  const started = await start();
  expect(started.status, JSON.stringify(started.body)).toBeLessThan(300);
  const turn = await launched(marker);
  const first = await askStock(turn);
  const again = await askStock(turn);
  await server.answer("POST", `/api/bots/${purchases}/interrupt`, owner, {}, { threadId: turn.threadId });
  await vi.waitFor(async () => expect((await askStock(turn)).status).toBe(401), { timeout: 30_000, interval: 100 });
  return { first, again };
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  const make = async (name: string, visibility: unknown) =>
    ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, visibility }, "teamwork"))).body.bot as { id: string }).id;
  purchases = await make("Purchases", "everyone");
  stock = await make("Stock", { people: [] });
  ownerId = server.database((db) => createPeopleDirectory(db).everyone()[0]!.id);
}, 180_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

const link = (over: Parameters<typeof linkRecord>[0] = {}) => server.database((db) => {
  const store = agentLinkStore(db);
  const record = linkRecord({ id: "purchases-stock", from: { kind: "bot", id: purchases }, to: { kind: "bot", id: stock }, can: ["ask"], requestedBy: ownerId, grantedBy: ownerId, ...over });
  if (store.get(record.id)) store.save(record);
  else store.insert(record);
});

describe("an automation asking another agent", () => {
  let routine: string, webhook: string;
  beforeAll(async () => {
    const made = await server.answer("POST", "/api/routines", owner, {}, { name: "Orders", prompt: "Work on orders.", botId: purchases, enabled: true, schedule: { type: "once", at: Date.now() + 86_400_000 } });
    routine = (made.body.routine as { id: string }).id;
    const hook = await server.answer("POST", "/api/webhooks", owner, {}, { name: "Events", prompt: "Work on events.", botId: purchases });
    webhook = (hook.body.webhook as { id: string }).id;
    const email = ((await server.answer("GET", "/api/identity/me", owner)).body.person as { email: string }).email;
    const key = ((await server.answer("GET", "/api/team/people", owner)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
    const now = Date.now(), trigger = {
      id: "app-mail", name: "Mail", prompt: "Work on mail.", botId: purchases, runOn: "computer", enabled: true, app: "gmail", appName: "Gmail",
      event: "GMAIL_NEW_GMAIL_MESSAGE", eventName: "New message", delivery: "instant", accountId: "account", config: {}, remote: { state: "error", error: "no event service here" },
      createdBy: key, received: 0, filtered: 0, createdAt: now, updatedAt: now,
    };
    await server.restart((dataDir) => writeFileSync(join(dataDir, "app-triggers.json"), JSON.stringify({ version: 1, pollerId: "poller-0000000001", cursor: 0, triggers: [trigger], attempts: [] })));
  }, 60_000);
  const runs = () => [
    ["routine", () => routine, () => server.answer("POST", `/api/routines/${routine}/run`, owner), "Work on orders."],
    ["webhook", () => webhook, () => server.answer("POST", `/api/webhooks/${webhook}/test`, owner, {}, { note: "an order" }), "Work on events."],
    ["app event", () => "app-mail", () => server.answer("POST", "/api/app-triggers/app-mail/test", owner, {}, {}), "Work on mail."],
  ] as const;

  it("names an agent only while its bot has a link to it", async () => {
    const answer = await server.answer("PUT", `/api/automations/${routine}/mandate`, owner, {}, { classes: [], native: "refused", outside: "refuse", mayAsk: [{ kind: "bot", id: stock }] });
    expect(answer.status).toBe(403);
    link();
    expect((await server.answer("GET", `/api/automations/${routine}/mandate`, owner)).body.able).toMatchObject({ peers: [{ id: stock, name: "Stock" }] });
    for (const [, id] of runs()) await give(id(), true);
  });

  it("is refused once the link ends, though its mandate names the agent, and told once", async () => {
    link({ state: "ended", endedAt: Date.now() });
    for (const [name, id, start, marker] of runs()) {
      const before = await notices();
      const { first, again } = await runAsks(start, marker);
      expect(first.status, name).toBeGreaterThanOrEqual(400);
      expect(again.status, name).toBeGreaterThanOrEqual(400);
      expect(await events(id()), name).toContainEqual(expect.objectContaining({ type: "mandate-refused", reason: "outside-link", source: "Stock" }));
      expect(await notices(), name).toBe(before + 1);
    }
  }, 180_000);

  it("is refused with a link when the mandate does not name the agent", async () => {
    link({ state: "active" });
    for (const [name, id, start, marker] of runs()) {
      await give(id(), false);
      const { first } = await runAsks(start, marker);
      expect(first.status, name).toBeGreaterThanOrEqual(400);
      expect(await events(id()), name).toContainEqual(expect.objectContaining({ type: "mandate-refused", reason: "outside-mandate", source: "Stock" }));
    }
    // The network shows these on the pair's link; the ones from when there was no link have no line to count on.
    const row = ((await server.answer("GET", "/api/agent-links", owner)).body.links as { id: string; refusals?: { count: number; tool?: string } }[]).find((one) => one.id === "purchases-stock")!;
    expect(row.refusals).toMatchObject({ count: 6 });
    expect(row.refusals).not.toHaveProperty("tool");
  }, 180_000);

  // Another person's own agent is a bot the asker is never told about; the link to it still makes the refusal count.
  it("is noted and told when the agent only a link reaches is one the asker can't see", async () => {
    const other = server.cookieFor([]);
    const own = ((await server.answer("GET", "/api/bots", other)).body.bots as { id: string; name: string; defaultBot?: unknown }[]).find((bot) => bot.defaultBot)!;
    const otherId = server.database((db) => createPeopleDirectory(db).everyone().find((one) => one.id !== ownerId)!.id);
    link({ id: "purchases-own", to: { kind: "bot", id: own.id }, grantedBy: otherId });
    await give(routine, false);
    const before = await notices();
    rmSync(dump, { force: true });
    await server.answer("POST", `/api/routines/${routine}/run`, owner);
    const turn = await launched("Work on orders.");
    const asked = await call(turn, "/api/internal/coordinate-bots", { botIds: [own.id], message: "RESERVE: ten boxes.", consult: true });
    expect(asked.status).toBeGreaterThanOrEqual(400);
    await server.answer("POST", `/api/bots/${purchases}/interrupt`, owner, {}, { threadId: turn.threadId });
    expect(await events(routine)).toContainEqual(expect.objectContaining({ type: "mandate-refused", reason: "outside-mandate", source: own.name }));
    expect(await notices()).toBe(before + 1);
  }, 180_000);

  it("goes through with both, and is noted on the automation", async () => {
    for (const [name, id, start, marker] of runs()) {
      await give(id(), true);
      const { first } = await runAsks(start, marker);
      expect(first.status, `${name}: ${JSON.stringify(first.body)}`).toBeLessThan(300);
      expect(await events(id()), name).toContainEqual(expect.objectContaining({ type: "peer-asked", source: "Stock" }));
    }
  }, 180_000);
});
