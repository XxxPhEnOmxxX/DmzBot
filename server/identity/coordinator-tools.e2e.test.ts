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
  return (path: string, body: object) => server.answer("POST", path, undefined, { authorization: `Bearer ${token}` }, { fromBotId: bot.id, fromThreadId: bot.threadId, ...body });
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
