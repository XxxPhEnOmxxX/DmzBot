// "Set up a team" and the MCP servers of an existing bot: turning one on takes managing connections, as on the bot's page.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Seen = Record<string, any>;
const FAKE_MCP = fileURLToPath(new URL("../testing/fake-mcp-server.ts", import.meta.url));
const model = { instanceId: "claude", model: "claude-sonnet-5-5" };

let server: IdentityServer, owner: string, approver: string, lead: string;
let clerk: { id: string; threadId: string };
let room: { id: string; threadId: string };

const ok = async (cookie: string | undefined, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Seen> => {
  const { status, body: answer } = await server.answer(method, path, cookie, headers, body);
  expect(status, `${method} ${path} ${JSON.stringify(answer)}`).toBeLessThan(300);
  return answer;
};
const serversOf = async (id: string) => ((await ok(owner, "GET", "/api/bots")).bots as Seen[]).find((bot) => bot.id === id)!.mcpServers as string[] | undefined;
const dumped = () => JSON.parse(readFileSync(server.dumpPath, "utf8")) as Seen;

/** A turn of the lead in the room, asked by `who`, and the capability it was handed. */
async function leadTurn(who: string): Promise<string> {
  const before = (() => { try { return dumped().pid as number; } catch { return 0; } })();
  await ok(who, "POST", `/api/groups/${room.id}/messages`, { text: "ajuste a equipe", threadId: room.threadId, sendId: randomUUID() });
  let bearer = "";
  await vi.waitFor(() => {
    const dump = dumped();
    expect(dump.pid).not.toBe(before);
    bearer = dump.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN as string;
  }, { timeout: 30_000, interval: 100 });
  return bearer;
}
const plan = (bearer: string, mcpServers: string[]) => ok(undefined, "POST", "/api/internal/team-setup-requests",
  { fromBotId: lead, fromThreadId: room.threadId, plan: { reason: "Ligar o estoque", operations: [{ action: "update", botId: clerk.id, fields: { mcpServers } }] } },
  { authorization: `Bearer ${bearer}` });
/** The MCP servers a real turn of the clerk starts. */
async function clerkStarts(): Promise<string[]> {
  // The lead goes on after a setup, so the clerk's turn is told apart by its own words.
  const marker = `estoque-${randomUUID()}`;
  await ok(owner, "POST", `/api/bots/${clerk.id}/messages`, { text: marker, threadId: clerk.threadId, sendId: randomUUID() });
  let names: string[] = [];
  await vi.waitFor(() => {
    const dump = dumped();
    expect(JSON.stringify(dump.prompt)).toContain(marker);
    names = Object.keys(dump.mcpConfig.mcpServers as object);
  }, { timeout: 30_000, interval: 100 });
  await ok(owner, "POST", `/api/bots/${clerk.id}/interrupt`, { threadId: clerk.threadId });
  return names;
}

async function start(leadLevel: "ask" | "full", leadShownTo: "everyone" | "approver" = "everyone") {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  approver = server.cookieFor(["bots.manage", "bots.trust"]);
  server.database((db) => db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now()));
  for (const name of ["liberado", "nao-liberado"]) {
    await ok(owner, "POST", "/api/mcp/servers", { name, command: process.execPath, args: ["--experimental-strip-types", "--no-warnings", FAKE_MCP] });
    await ok(owner, "PATCH", `/api/mcp/servers/${name}`, { enabled: true });
  }
  const make = async (name: string) => (await ok(owner, "POST", "/api/bots", withOnly({ name, visibility: "everyone", modelSelection: model }, "setup", "web"))).bot as { id: string; threadId: string };
  lead = (await make("Comprador")).id;
  clerk = await make("Cotador");
  const unit = (await ok(owner, "POST", "/api/org/units", { name: "Compras" })).unit.id as string;
  const person = (await ok(server.cookieFor([]), "GET", "/api/identity/me")).person as { id: string };
  await ok(owner, "PUT", `/api/org/units/${unit}/people/${person.id}`, { role: "responsible" });
  for (const id of [lead, clerk.id]) await ok(owner, "PUT", `/api/bots/${id}/unit`, { unitId: unit });
  await ok(owner, "PUT", `/api/org/units/${unit}/coordinator`, { botId: lead });
  await ok(owner, "PUT", "/api/resource-grants/mcp/liberado", { scope: "bots", bots: [clerk.id] });
  await ok(owner, "PATCH", `/api/bots/${clerk.id}`, { mcpServers: [] });
  if (leadLevel === "full") await ok(owner, "PATCH", `/api/bots/${lead}`, { approvalMode: "full" });
  // A coordinator changes a bot shown to other people than its own on the card alone (peer-roster.ts setupChangeCovered).
  if (leadShownTo === "approver") {
    const email = ((await ok(approver, "GET", "/api/identity/me")).person as { email: string }).email;
    const key = ((await ok(owner, "GET", "/api/team/people")).people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
    await ok(owner, "PUT", `/api/bots/${lead}/access`, { everyone: "none", people: { [key]: "edit" } });
  }
  room = (await ok(owner, "POST", "/api/groups", { name: "Cotações", memberIds: [lead] })).group;
}

describe("a team setup that applies with no card", () => {
  beforeAll(() => start("ask"), 180_000);
  afterAll(async () => { await server?.stop(); });

  it("turns no server on for who asked and may not manage connections, at Ask", async () => {
    const page = await server.answer("PATCH", `/api/bots/${clerk.id}`, approver, {}, { mcpServers: ["liberado"] });
    expect(page.status, JSON.stringify(page.body)).toBe(403);
    const card = await plan(await leadTurn(approver), ["liberado", "nao-liberado"]);
    console.info(JSON.stringify({ case: "ask", state: card.state, mcpServers: await serversOf(clerk.id) }));
    expect(await serversOf(clerk.id)).toEqual([]);
  }, 120_000);

  it("never starts a server that was not released to the bot, whatever its list says", async () => {
    const listed = await serversOf(clerk.id);
    const started = await clerkStarts();
    console.info(JSON.stringify({ case: "gate", listed, started }));
    expect(listed).toEqual(["liberado", "nao-liberado"]);
    expect(started).toContain("liberado");
    expect(started).not.toContain("nao-liberado");
  }, 60_000);
});

describe("approving the card of a team setup", () => {
  beforeAll(() => start("ask", "approver"), 180_000);
  afterAll(async () => { await server?.stop(); });

  it("turns no server on for who asked, approves and may not manage connections", async () => {
    const card = await plan(await leadTurn(approver), ["liberado"]);
    expect(card.state).toBe("pending");
    const answer = await server.answer("POST", `/api/threads/${room.threadId}/respond`, approver, {}, { requestId: card.requestId, behavior: "allow" });
    // The approval has to be taken, or an empty list would say nothing about what it writes.
    console.info(JSON.stringify({ case: "card", status: answer.status, outcome: answer.body.outcome, mcpServers: await serversOf(clerk.id) }));
    expect(answer.status).toBe(200);
    expect(await serversOf(clerk.id)).toEqual([]);
  }, 120_000);
});

describe("a team setup from a conversation at full access", () => {
  beforeAll(() => start("full"), 180_000);
  afterAll(async () => { await server?.stop(); });

  it("turns no server on for who asked and may not manage connections", async () => {
    const card = await plan(await leadTurn(approver), ["liberado"]);
    console.info(JSON.stringify({ case: "full", state: card.state, mcpServers: await serversOf(clerk.id) }));
    expect(await serversOf(clerk.id)).toEqual([]);
  }, 120_000);
});
