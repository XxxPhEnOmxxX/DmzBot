// A group's coordinator may use the team tools on the bots of its group and of those below, and on no other; a bot that
// coordinates nothing may not use them at all (ADR 0033, 2026-12-13-11). The real server, the turn's own capability.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-coordinator-tools-"));
const dump = join(folder, "spawn.json");
type Made = { id: string; threadId: string };
let server: IdentityServer;
let owner: string;
let lead: Made, clerk: Made, outsider: Made;

const ok = (answered: { status: number; body: unknown }) => expect(answered.status, JSON.stringify(answered.body)).toBeLessThan(300);

/** A live turn of `bot`, and the capability its tools run with. */
async function turnOf(bot: Made, text: string) {
  ok(await server.answer("POST", `/api/bots/${bot.id}/messages`, owner, {}, { text, threadId: bot.threadId }));
  let token = "";
  await vi.waitFor(() => {
    const raw = readdirSync(folder).filter((name) => name.startsWith("spawn.json.")).map((name) => readFileSync(join(folder, name), "utf8")).find((one) => one.includes(text) && one.includes("DMZ_COMMS_TOKEN"));
    expect(raw).toBeDefined();
    token = (JSON.parse(raw!) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } }).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
  }, { timeout: 150_000, interval: 300 });
  const headers = { authorization: `Bearer ${token}` };
  return Object.assign((path: string, body: object) => server.answer("POST", path, undefined, headers, { fromBotId: bot.id, fromThreadId: bot.threadId, ...body }),
    { get: (path: string) => server.answer("GET", path, undefined, headers), bare: (path: string, body: object) => server.answer("POST", path, undefined, headers, body) });
}

beforeAll(async () => {
  const wrapper = join(folder, "claude-scripted.mjs");
  writeFileSync(wrapper, [
    "#!/usr/bin/env node",
    `Object.assign(process.env, { FAKE_CLAUDE_DUMP: ${JSON.stringify(dump)} + "." + process.pid, FAKE_CLAUDE_MODE: "hang" });`,
    `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
  ].join("\n"), { mode: 0o700 });
  server = await startIdentityServer();
  owner = server.ownerCookie();
  ok(await server.answer("PATCH", "/api/instances/claude", owner, {}, { cli: wrapper }));
  const make = async (name: string) => (await server.answer("POST", "/api/bots", owner, {}, { name, modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } })).body.bot as Made;
  const group = async (name: string) => ((await server.answer("POST", "/api/org/units", owner, {}, { name })).body.unit as { id: string }).id;
  [lead, clerk, outsider] = [await make("Lead"), await make("Clerk"), await make("Outsider")];
  const sales = await group("Sales"), ops = await group("Ops");
  // A group holds bots only once somebody answers for it.
  const gina = ((await server.answer("GET", "/api/identity/me", server.cookieFor([]))).body.person as { id: string }).id;
  for (const unit of [sales, ops]) ok(await server.answer("PUT", `/api/org/units/${unit}/people/${gina}`, owner, {}, { role: "responsible" }));
  for (const [bot, unitId] of [[lead, sales], [clerk, sales], [outsider, ops]] as const) ok(await server.answer("PUT", `/api/bots/${bot.id}/unit`, owner, {}, { unitId }));
  ok(await server.answer("PUT", `/api/org/units/${sales}/coordinator`, owner, {}, { botId: lead.id }));
}, 150_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

describe("retrying a teammate's thread", () => {
  const retry = (to: Made) => ({ toBotId: to.id, toThreadId: to.threadId });

  it("is the coordinator's over its own group, and not over another's", async () => {
    const asLead = await turnOf(lead, "LEAD-ASK status");
    ok(await asLead("/api/internal/retry-thread", retry(clerk)));
    const sibling = await asLead("/api/internal/retry-thread", retry(outsider));
    expect(sibling.status, JSON.stringify(sibling.body)).toBe(403);
    // The retry started the teammate's turn: stopped, so the next test's message opens one of its own.
    for (const bot of [clerk, lead]) ok(await server.answer("POST", `/api/bots/${bot.id}/interrupt`, owner, {}, { threadId: bot.threadId }));
  }, 180_000);

  it("is nobody's who coordinates nothing", async () => {
    const asClerk = await turnOf(clerk, "CLERK-ASK status");
    const refused = await asClerk("/api/internal/retry-thread", retry(lead));
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    ok(await server.answer("POST", `/api/bots/${clerk.id}/interrupt`, owner, {}, { threadId: clerk.threadId }));
  }, 180_000);
});

describe("creating bots and rooms", () => {
  type Listed = { id: string; name: string; unitId?: string };
  const listed = async () => (await server.answer("GET", "/api/bots", owner)).body.bots as Listed[];
  const stop = async (bot: Made) => ok(await server.answer("POST", `/api/bots/${bot.id}/interrupt`, owner, {}, { threadId: bot.threadId }));
  const spec = (name: string) => ({ name, role: "Helper", instructions: "Help with the sales ledger." });

  it("is the coordinator's inside its own group only", async () => {
    const asLead = await turnOf(lead, "LEAD-MAKES a helper");
    const sales = (await listed()).find((one) => one.id === lead.id)!.unitId!;
    const made = await asLead("/api/internal/create-bot", spec("Helper"));
    ok(made);
    expect((await listed()).find((one) => one.name === "Helper")?.unitId).toBe(sales);
    const elsewhere = await asLead("/api/internal/create-bot", { ...spec("Stray"), group: "Ops" });
    expect(elsewhere.status, JSON.stringify(elsewhere.body)).toBe(403);
    const room = await asLead("/api/internal/create-room", { name: "Sales hall", memberIds: [clerk.id] });
    ok(room);
    const section = ((await server.answer("GET", "/api/bots", owner)).body.bots as Array<{ id: string; section?: string }>).find((one) => one.id === lead.id)!.section ?? "";
    ok(await asLead("/api/internal/team-setup-requests", { plan: { reason: "A second pair of hands", newTeams: [], operations: [{ action: "create", key: "scribe",
      fields: { name: "Scribe", title: "Clerk", soul: "Write the ledger.", section, modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } } }] } }));
    await vi.waitFor(async () => expect((await listed()).find((one) => one.name === "Scribe")?.unitId).toBe(sales), { timeout: 30_000, interval: 500 });
    const wide = await asLead("/api/internal/create-room", { name: "Both", memberIds: [outsider.id] });
    expect(wide.status, JSON.stringify(wide.body)).toBe(403);
    await stop(lead);
  }, 180_000);

  it("is nobody's who coordinates nothing", async () => {
    const asClerk = await turnOf(clerk, "CLERK-MAKES a helper");
    for (const [path, body] of [["/api/internal/create-bot", spec("Sly")], ["/api/internal/create-room", { name: "Mine", memberIds: [lead.id] }]] as const) {
      const refused = await asClerk(path, body);
      expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    }
    await stop(clerk);
  }, 180_000);
});

// One case per route the coordinator was let into (ADR 0033): in its branch, and refused outside it.
describe("looking after another bot", () => {
  const stop = async (bot: Made) => ok(await server.answer("POST", `/api/bots/${bot.id}/interrupt`, owner, {}, { threadId: bot.threadId }));
  const answered = (reply: { status: number; body: unknown }) => `${reply.status} ${JSON.stringify(reply.body)}`;
  const OUTSIDE = "not in your group or in one below it";

  it("changes the profile and the default model of a bot in its branch, and of no other", async () => {
    const asLead = await turnOf(lead, "LEAD-CARES for the team");
    const profile = (to: Made) => ({ forBotId: to.id, changes: { title: "Ledger clerk" }, reason: "Say what it does." });
    const model = (to: Made) => ({ forBotId: to.id, modelSelection: { instanceId: "claude", model: "claude-opus-5-5" }, reason: "Harder work." });
    for (const [path, body] of [["/api/internal/profile-requests", profile], ["/api/internal/model-requests", model]] as const) {
      ok(await asLead(path, body(clerk)));
      const refused = await asLead(path, body(outsider));
      expect(answered(refused)).toContain(OUTSIDE);
      expect(refused.status).toBeGreaterThanOrEqual(400);
    }
    await stop(lead);
  }, 180_000);

  it("asks to reset the cloud computer of a bot in its branch, and of no other", async () => {
    const asLead = await turnOf(lead, "LEAD-RESETS a computer");
    const reset = (to: Made) => asLead.bare("/api/internal/cloud-computer/reset", { targetBotId: to.id, why: "The desktop froze." });
    const refused = await reset(outsider);
    expect(answered(refused)).toMatch(/^403 .*You can ask to reset only/);
    // Past the rule: what answers is that the clerk has no cloud computer to reset.
    expect(answered(await reset(clerk))).not.toMatch(/You can ask to reset only/);
    await stop(lead);
  }, 180_000);

  it("reads the catalog of its branch only, with no team to add to", async () => {
    const asLead = await turnOf(lead, "LEAD-LISTS the team");
    const catalog = await asLead.get("/api/internal/team-setup-catalog");
    ok(catalog);
    expect(catalog.body, JSON.stringify(catalog.body).slice(0, 300)).toHaveProperty("bots");
    expect((catalog.body.bots as Array<{ id: string }>).map((one) => one.id).sort()).toEqual(expect.arrayContaining([lead.id, clerk.id].sort()));
    expect((catalog.body.bots as Array<{ id: string }>).some((one) => one.id === outsider.id)).toBe(false);
    expect(catalog.body.teams).toEqual([]);
    await stop(lead);
    const asClerk = await turnOf(clerk, "CLERK-LISTS the team");
    // The person manages groups, so any of their bots reads those; the team's bots and models stay with who looks after it.
    expect((await asClerk.get("/api/internal/team-setup-catalog")).body).not.toHaveProperty("bots");
    await stop(clerk);
  }, 180_000);

  it("gets the address of a webhook of a bot in its branch, and of no other", async () => {
    const hook = async (bot: Made, turn: Awaited<ReturnType<typeof turnOf>>) => {
      const made = await turn("/api/internal/trigger-requests", { action: "create", kind: "webhook", webhook: { name: `${bot.id} leads`, instructions: "Note the lead." } });
      ok(made);
      await stop(bot);
      return made.body.resultId as string;
    };
    const mine = await hook(clerk, await turnOf(clerk, "CLERK-HOOKS a form"));
    const theirs = await hook(outsider, await turnOf(outsider, "OUTSIDER-HOOKS a form"));
    const asLead = await turnOf(lead, "LEAD-WANTS the addresses");
    const read = (bot: Made, triggerId: string) => asLead.get(`/api/internal/triggers?forBotId=${bot.id}&triggerId=${triggerId}&includeAddress=1`);
    const reached = await read(clerk, mine);
    expect(reached.body.trigger, answered(reached)).toHaveProperty("address");
    const refused = await read(outsider, theirs);
    expect(refused.status, answered(refused)).toBe(403);
    await stop(lead);
  }, 240_000);
});
